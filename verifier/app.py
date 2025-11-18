from fastapi import FastAPI, Body, Query
from fastapi.responses import JSONResponse, Response
import hashlib
import os
import io
from typing import List, Tuple, Optional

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

    # Optionally include trusted demo root (in-memory). Disabled by default so
    # only roots present in the trust store are trusted.
    try:
        include_demo = os.getenv("VERIFIER_INCLUDE_TRUSTED_DEMO", "false").lower() == "true"
        if include_demo and '_TRUSTED_DEMO_ROOT_PEM' in globals() and _TRUSTED_DEMO_ROOT_PEM:
            try:
                _t, _h, der = pem.unarmor(_TRUSTED_DEMO_ROOT_PEM)
                roots = roots + [x509.Certificate.load(der)]
            except Exception:
                pass
    except Exception:
        pass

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
        fp_hex: Optional[str] = None
        try:
            cert = getattr(sig, "signer_cert", None)
            if cert is not None:
                subject = cert.subject.human_friendly
                try:
                    # asn1crypto Certificate
                    der = cert.dump()  # type: ignore[attr-defined]
                except Exception:
                    try:
                        # cryptography Certificate
                        from cryptography.hazmat.primitives.serialization import Encoding
                        der = cert.public_bytes(Encoding.DER)  # type: ignore[attr-defined]
                    except Exception:
                        der = None  # type: ignore[assignment]
                if der:
                    try:
                        fp_hex = hashlib.sha256(der).hexdigest()
                    except Exception:
                        fp_hex = None
        except Exception:
            pass

        # Try to extract SubFilter/type
        sig_type = "pdf/pades"
        subfilter: Optional[str] = None
        try:
            sig_obj = getattr(sig, "sig_object", None)
            if sig_obj is not None:
                # dictionary-like with PDF name objects
                sf = sig_obj.get("/SubFilter", None)
                if sf is not None:
                    subfilter = str(sf)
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
                "format": sig_type,
                "subFilter": subfilter,
                "recognizedButUntrusted": bool(intact and not trusted),
                "fingerprintSha256": fp_hex,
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


# ------------------ SIGNING SUPPORT (PAdES) ------------------
from datetime import datetime, timedelta

_TRUSTED_SIGNER: Optional[object] = None
_UNTRUSTED_SIGNER: Optional[object] = None
_TRUSTED_DEMO_ROOT_PEM: Optional[bytes] = None
_UNTRUSTED_DEMO_ROOT_PEM: Optional[bytes] = None


def _persist_root_pem(root_pem: Optional[bytes], dest_path: str) -> None:
    try:
        if not root_pem:
            return
        os.makedirs(os.path.dirname(dest_path), exist_ok=True)
        # Write only if file missing or content differs
        current = None
        if os.path.isfile(dest_path):
            try:
                with open(dest_path, 'rb') as f:
                    current = f.read()
            except Exception:
                current = None
        if current != root_pem:
            with open(dest_path, 'wb') as f:
                f.write(root_pem)
    except Exception:
        # Best-effort only; do not break signing
        pass


def _load_pkcs12_signer(pfx_path: str, passphrase: str):
    from pyhanko.sign import signers as ph_signers  # lazy import
    try:
        # Pass the file path to pyHanko to avoid treating raw bytes as a path
        signer = ph_signers.SimpleSigner.load_pkcs12(pfx_path, passphrase=passphrase.encode("utf-8"))
        # Best-effort: persist root PEM alongside trust store if missing
        try:
            from cryptography.hazmat.primitives.serialization import pkcs12, Encoding
            with open(pfx_path, 'rb') as f:
                pfx_data = f.read()
            _key, cert, addl = pkcs12.load_key_and_certificates(pfx_data, passphrase.encode('utf-8'))
            chain = [c for c in ([cert] + list(addl or [])) if c is not None]
            root = None
            for c in chain:
                if c.issuer == c.subject:  # self-signed
                    root = c
                    break
            if not root and chain:
                root = chain[-1]
            if root is not None:
                _persist_root_pem(root.public_bytes(Encoding.PEM), "/app/trust/roots/trusted-demo-root.crt")
        except Exception:
            pass
        return signer
    except Exception as e:
        raise RuntimeError(f"No se pudo cargar PKCS#12 en {pfx_path}: {e}")


def _generate_demo_signer(common_name: str = "Demo Signer", persist_path: Optional[str] = None):
    # Fallback: genera un PFX en memoria para demo
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.x509.oid import NameOID
    from cryptography import x509 as cx509
    from cryptography.hazmat.primitives.serialization.pkcs12 import serialize_key_and_certificates
    from pyhanko.sign import signers as ph_signers

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = cx509.Name([
        cx509.NameAttribute(NameOID.COMMON_NAME, common_name),
        cx509.NameAttribute(NameOID.ORGANIZATION_NAME, "VerificaPDF Demo"),
    ])
    root_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    root_name = cx509.Name([
        cx509.NameAttribute(NameOID.COMMON_NAME, f"{common_name} Root"),
        cx509.NameAttribute(NameOID.ORGANIZATION_NAME, "VerificaPDF Demo"),
    ])
    now = datetime.utcnow()
    root_cert = (
        cx509.CertificateBuilder()
        .subject_name(root_name)
        .issuer_name(root_name)
        .public_key(root_key.public_key())
        .serial_number(cx509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=3650))
        .add_extension(cx509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(root_key, hashes.SHA256())
    )
    cert = (
        cx509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(root_name)
        .public_key(key.public_key())
        .serial_number(cx509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=365))
        .sign(root_key, hashes.SHA256())
    )
    from cryptography.hazmat.primitives import serialization as ser
    passphrase = (os.getenv("SIGNER_DEMO_PASSPHRASE", "changeme")).encode("utf-8")
    pfx_bytes = serialize_key_and_certificates(
        name=None,
        key=key,
        cert=cert,
        cas=[root_cert],
        encryption_algorithm=ser.BestAvailableEncryption(passphrase),
    )
    # Some pyHanko versions expect a file path, not raw bytes; use a temp file
    import tempfile
    # Save PFX persistently if a path is provided (for stable demo roots)
    if persist_path:
        try:
            with open(persist_path, 'wb') as f:
                f.write(pfx_bytes)
        except Exception:
            pass
        signer = ph_signers.SimpleSigner.load_pkcs12(persist_path, passphrase=passphrase)
    else:
        tmp = tempfile.NamedTemporaryFile(prefix="demo-", suffix=".p12", delete=False)
        try:
            tmp.write(pfx_bytes)
            tmp.flush(); tmp.close()
            signer = ph_signers.SimpleSigner.load_pkcs12(tmp.name, passphrase=passphrase)
        finally:
            try:
                os.unlink(tmp.name)
            except Exception:
                pass
    root_pem = root_cert.public_bytes(ser.Encoding.PEM)
    return signer, root_pem


def _get_signer(which: str = "trusted"):
    global _TRUSTED_SIGNER, _UNTRUSTED_SIGNER
    if which == "trusted":
        if _TRUSTED_SIGNER is not None:
            return _TRUSTED_SIGNER
        pfx = os.getenv("SIGNER_TRUSTED_PFX", "/app/keys/trusted1.p12")
        pwd = os.getenv("SIGNER_TRUSTED_PFX_PASSPHRASE", "changeme")
        if os.path.isfile(pfx):
            _TRUSTED_SIGNER = _load_pkcs12_signer(pfx, pwd)
        else:
            signer, root_pem = _generate_demo_signer("Trusted Demo Signer", persist_path=pfx)
            _TRUSTED_SIGNER = signer
            global _TRUSTED_DEMO_ROOT_PEM
            _TRUSTED_DEMO_ROOT_PEM = root_pem
            # Try to persist root into trust store for convenience
            _persist_root_pem(_TRUSTED_DEMO_ROOT_PEM, "/app/trust/roots/trusted-demo-root.crt")
        return _TRUSTED_SIGNER
    else:
        if _UNTRUSTED_SIGNER is not None:
            return _UNTRUSTED_SIGNER
        pfx = os.getenv("SIGNER_UNKNOWN_PFX", "/app/keys/untrusted1.p12")
        pwd = os.getenv("SIGNER_UNKNOWN_PFX_PASSPHRASE", "changeme")
        if os.path.isfile(pfx):
            _UNTRUSTED_SIGNER = _load_pkcs12_signer(pfx, pwd)
        else:
            signer, root_pem = _generate_demo_signer("Untrusted Demo Signer", persist_path=pfx)
            _UNTRUSTED_SIGNER = signer
            global _UNTRUSTED_DEMO_ROOT_PEM
            _UNTRUSTED_DEMO_ROOT_PEM = root_pem
            # Do NOT trust the untrusted root by default; persist under intermediates as reference only
            _persist_root_pem(_UNTRUSTED_DEMO_ROOT_PEM, "/app/trust/intermediates/untrusted-demo-root.crt")
        return _UNTRUSTED_SIGNER


def _sign_pdf_sync(data: bytes, profile: str) -> bytes:
    from pyhanko.sign import signers as ph_signers
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    try:
        from pyhanko.sign.fields import SigFieldSpec
    except Exception:
        SigFieldSpec = None  # type: ignore

    reader = PdfFileReader(io.BytesIO(data))
    existing_count = len(list(getattr(reader, "embedded_signatures", []) or []))
    field_name = f"Sig{existing_count + 1}" if profile == "trusted_cosign" else "Sig1"

    # choose signer
    signer = _get_signer("trusted" if profile.startswith("trusted_") else "untrusted")

    writer = IncrementalPdfFileWriter(io.BytesIO(data))
    # Build metadata
    meta_kwargs = {"field_name": field_name, "md_algorithm": "sha256"}
    if profile == "trusted_certify":
        # try to enable certification (DocMDP), fallback to regular sign
        try:
            from pyhanko.sign.general import DocMDPPerms  # type: ignore
            meta = ph_signers.PdfSignatureMetadata(
                certify=True,
                docmdp_permissions=DocMDPPerms.NO_CHANGES,  # allow no changes after signing
                **meta_kwargs,
            )
        except Exception:
            meta = ph_signers.PdfSignatureMetadata(certify=True, **meta_kwargs)
    elif profile == "trusted_adbe":
        # attempt to force adbe.pkcs7.detached subfilter; fallback to default
        try:
            from pyhanko.sign.general import SigByteRangeSubfilter  # type: ignore
            meta = ph_signers.PdfSignatureMetadata(subfilter=SigByteRangeSubfilter.ADBE_PKCS7_DETACHED, **meta_kwargs)
        except Exception:
            meta = ph_signers.PdfSignatureMetadata(**meta_kwargs)
    else:
        meta = ph_signers.PdfSignatureMetadata(**meta_kwargs)

    pdf_signer = ph_signers.PdfSigner(meta, signer=signer)
    out = io.BytesIO()
    try:
        if SigFieldSpec is not None:
            pdf_signer.sign_pdf(writer, output=out, field_spec=SigFieldSpec(field_name))
        else:
            pdf_signer.sign_pdf(writer, output=out)  # hope field exists or is created automatically
    except TypeError:
        # older API variants
        try:
            pdf_signer.sign_pdf(writer, output=out)
        except Exception as e:
            raise RuntimeError(f"No se pudo firmar el PDF: {e}")
    return out.getvalue()


@app.post("/sign")
async def sign(profile: str = Query("trusted_basic"), data: bytes = Body(...)):
    try:
        pdf = await anyio.to_thread.run_sync(_sign_pdf_sync, data, profile)
        headers = {
            "Content-Disposition": f"attachment; filename=output-signed-{profile}.pdf",
            "Content-Type": "application/pdf",
        }
        return Response(content=pdf, media_type="application/pdf", headers=headers)
    except Exception as e:
        return JSONResponse(status_code=400, content={"error": "sign_failed", "message": str(e)})


@app.get("/sign-info")
def sign_info():
    # Returns info to help set up trust store in demo mode
    info: dict = {"trusted": {}, "untrusted": {}}
    try:
        s_tr = _get_signer("trusted")
        s_un = _get_signer("untrusted")
        info["trusted"]["available"] = s_tr is not None
        info["untrusted"]["available"] = s_un is not None
    except Exception:
        pass
    if _TRUSTED_DEMO_ROOT_PEM:
        info["trusted"]["demoRootPEM"] = _TRUSTED_DEMO_ROOT_PEM.decode("utf-8")
    if _UNTRUSTED_DEMO_ROOT_PEM:
        info["untrusted"]["demoRootPEM"] = _UNTRUSTED_DEMO_ROOT_PEM.decode("utf-8")
    return info
