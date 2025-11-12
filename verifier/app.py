from fastapi import FastAPI, Body
from fastapi.responses import JSONResponse
import hashlib
import os
import io
from typing import List, Tuple

from pyhanko.pdf_utils.reader import PdfFileReader
try:
    from pyhanko.sign.validation import validate_pdf_signature as ph_validate  # type: ignore
except Exception:
    from pyhanko.sign.validation import PdfSignatureValidator  # type: ignore

    def ph_validate(sig, validation_context=None, **kwargs):  # type: ignore
        v = PdfSignatureValidator(sig)
        try:
            return v.validate_pdf_signature(validation_context)
        except Exception:
            return v.validate(validation_context)

# Timestamp validation (if available)
try:
    from pyhanko.sign.validation import (
        validate_pdf_timestamp as ph_validate_ts,  # type: ignore
    )
except Exception:
    ph_validate_ts = None  # type: ignore

try:  # pyHanko >= 0.20 usa pyhanko_certvalidator
    from pyhanko_certvalidator import ValidationContext
except Exception:  # fallback para entornos antiguos
    from certvalidator import ValidationContext  # type: ignore

from asn1crypto import pem, x509
import anyio


app = FastAPI()


def _read_cert_file(path: str) -> List[x509.Certificate]:
    try:
        with open(path, "rb") as f:
            data = f.read()
        certs: List[x509.Certificate] = []
        if pem.detect(data):
            # Tomamos el primer bloque PEM del archivo
            _t, _h, der_bytes = pem.unarmor(data)
            certs.append(x509.Certificate.load(der_bytes))
        else:
            certs.append(x509.Certificate.load(data))
        return certs
    except Exception:
        return []


def _load_certificates_from_dir(dir_path: str) -> List[x509.Certificate]:
    certs: List[x509.Certificate] = []
    if not dir_path or not os.path.isdir(dir_path):
        return certs
    for name in os.listdir(dir_path):
        if not any(name.lower().endswith(ext) for ext in (".pem", ".crt", ".cer", ".der")):
            continue
        certs.extend(_read_cert_file(os.path.join(dir_path, name)))
    return certs


def _build_validation_context() -> Tuple[ValidationContext, bool, bool]:
    roots_dir = os.getenv("VERIFIER_TRUST_ROOTS", "/app/trust/roots")
    inter_dir = os.getenv("VERIFIER_INTERMEDIATES", "/app/trust/intermediates")
    enable_ocsp = os.getenv("VERIFIER_ENABLE_OCSP", "false").lower() == "true"
    enable_crl = os.getenv("VERIFIER_ENABLE_CRL", "false").lower() == "true"

    roots = _load_certificates_from_dir(roots_dir)
    inters = _load_certificates_from_dir(inter_dir)

    # allow_fetching actúa para OCSP/CRL por AIA; en dev lo dejamos apagado por defecto
    vc = ValidationContext(
        trust_roots=roots if roots else None,
        other_certs=inters if inters else None,
        allow_fetching=(enable_ocsp or enable_crl),
    )
    return vc, enable_ocsp, enable_crl


@app.get("/health")
def health():
    return {"status": "ok"}


def _validate_pdf_sync(data: bytes) -> dict:
    sha256 = hashlib.sha256(data).hexdigest()

    vc, enable_ocsp, enable_crl = _build_validation_context()

    signatures_summary = []
    timestamps_summary = []
    overall_ok = False
    chain_validated_any = False

    reader = PdfFileReader(io.BytesIO(data))
    embedded = list(getattr(reader, "embedded_signatures", []) or [])
    ts_list = list(getattr(reader, "embedded_timestamps", []) or [])

    if not embedded and ts_list:
        if ph_validate_ts is not None:
            for ts in ts_list:
                try:
                    try:
                        ph_validate_ts(ts, vc)  # type: ignore
                    except TypeError:
                        ph_validate_ts(ts, validation_context=vc)  # type: ignore
                    timestamps_summary.append({"trusted": True})
                except Exception as e:
                    timestamps_summary.append({"trusted": False, "error": str(e)})
        return {
            "ok": False,
            "signatures": [],
            "timestamps": timestamps_summary,
            "chainValidated": False,
            "ocspChecked": enable_ocsp or enable_crl,
            "hash": sha256,
            "note": "Se encontraron sellos de tiempo (DocTimeStamp) pero no firmas",
            "debug": {"sigCount": len(embedded), "tsCount": len(ts_list)},
        }

    if not embedded:
        return {
            "ok": False,
            "signatures": [],
            "timestamps": [],
            "chainValidated": False,
            "ocspChecked": enable_ocsp or enable_crl,
            "hash": sha256,
            "note": "PDF sin firmas embebidas",
            "debug": {"sigCount": len(embedded), "tsCount": len(ts_list)},
        }

    for sig in embedded:
        subject = "desconocido"
        try:
            cert = getattr(sig, "signer_cert", None)
            if cert is not None:
                subject = cert.subject.human_friendly
        except Exception:
            pass

        try:
            try:
                status = ph_validate(sig, vc)
            except TypeError:
                status = ph_validate(sig, validation_context=vc)  # type: ignore

            intact = bool(
                getattr(status, "intact", False)
                or getattr(status, "signature_ok", False)
                or getattr(getattr(status, "summary", None), "intact", False)
            )
            trusted = bool(
                getattr(status, "trust_ok", False)
                or getattr(status, "trusted", False)
                or (isinstance(getattr(status, "summary", None), dict) and getattr(status, "summary", {}).get("trusted"))
            )

            signatures_summary.append({
                "subject": subject,
                "valid": bool(intact and trusted),
                "intact": bool(intact),
                "trusted": bool(trusted),
            })
            overall_ok = overall_ok or (intact and trusted)
            chain_validated_any = chain_validated_any or trusted
        except Exception as e:
            signatures_summary.append({"subject": subject, "valid": False, "error": str(e)})

    return {
        "ok": bool(overall_ok),
        "signatures": signatures_summary,
        "timestamps": timestamps_summary,
        "chainValidated": bool(chain_validated_any),
        "ocspChecked": bool(enable_ocsp or enable_crl),
        "hash": sha256,
        "debug": {"sigCount": len(embedded), "tsCount": len(ts_list)},
    }


@app.post("/verify")
async def verify(data: bytes = Body(...)):
    try:
        result = await anyio.to_thread.run_sync(_validate_pdf_sync, data)
        return JSONResponse(content=result)
    except Exception as e:
        sha256 = hashlib.sha256(data).hexdigest()
        vc, enable_ocsp, enable_crl = _build_validation_context()
        return JSONResponse(
            content={
                "ok": False,
                "error": "invalid_pdf",
                "message": str(e),
                "chainValidated": False,
                "ocspChecked": bool(enable_ocsp or enable_crl),
                "hash": sha256,
                "debug": {"exception": type(e).__name__},
            }
        )
