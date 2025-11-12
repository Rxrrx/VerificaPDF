# Verifica PDF — Plataforma mínima

Plataforma minimal para verificación de firmas digitales en PDF conforme a Ley 19.799. Monorepo con servicios: reverse-proxy (nginx), api (Node/TS), verifier (FastAPI), reports (Node/TS), db (Postgres 16) y web (React/Vite).

## Requisitos
- Docker y Docker Compose

## Variables de entorno (defaults)
- API (`verifica-pdf/api/.env.example`)
  - `PORT=3000`
  - `DATABASE_URL=postgresql://app:app@db:5432/appdb`
  - `VERIFIER_URL=http://verifier:8000`
  - `REPORTS_URL=http://reports:4000`
  - `MAX_UPLOAD_MB=10`
  - `REQUIRE_TRUST=false`  (MVP: `ok`=true si hay firma íntegra; pon `true` para exigir cadena confiable)
- Reports (`verifica-pdf/reports/.env.example`)
  - `PORT=4000`

## Iniciar
1) Dentro de `verifica-pdf/` ejecutar:
```
docker compose up -d
```
2) Abrir: http://localhost:8080

## Rutas (a través del reverse proxy)
- Web (Vite dev): `/` → `web:5173`
- API: `/api/*` → `api:3000`
  - `GET /api/health` → `{status:"ok"}`
  - `POST /api/verify` (multipart/form-data, campo `file`)
    - Valida tamaño máx 10MB (configurable `MAX_UPLOAD_MB`).
    - Reenvía el archivo a `verifier` (`POST http://verifier:8000/verify`).
    - Guarda registro en Postgres: `(id, created_at, file_sha256, result_summary, ok)`.
    - Devuelve: `{ verificationId, ok, summary }`.
  - `GET /api/verifications/:id` → registro persistido.
- Verifier: `/verifier/*` → `verifier:8000`
  - `GET /verifier/health` → `{status:"ok"}`
  - `POST /verifier/verify` (archivo `file`) → JSON stub con firmas simuladas.
- Reports: `/reports/*` → `reports:4000`
  - `GET /reports/health` → `{status:"ok"}`
  - `POST /reports/report` recibe `{ verificationId, data }` y retorna `{ verificationId, export:"json", generatedAt:"ISO", summary:{...} }`.

## Esquema de base de datos
```
CREATE TABLE verifications(
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  file_sha256 TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  result_summary JSONB NOT NULL
);
```

La API crea la tabla si no existe al iniciar. El SQL inicial está en `api/src/db/migrations/001_init.sql`.

## Verificación real (pyHanko)
- El servicio `verifier` realiza validación criptográfica real de firmas PDF usando pyHanko.
- Trust store opcional por volumen (coloca tus certificados en PEM/DER):
  - `verifica-pdf/trust/roots` → raíces de confianza
  - `verifica-pdf/trust/intermediates` → intermedios
- Variables de entorno (en `docker-compose.yml`):
  - `VERIFIER_TRUST_ROOTS=/app/trust/roots`
  - `VERIFIER_INTERMEDIATES=/app/trust/intermediates`
  - `VERIFIER_ENABLE_OCSP=false`
  - `VERIFIER_ENABLE_CRL=false`
- Sin trust store, se valida integridad de firma, pero no habrá “trusted chain”.
- Con OCSP/CRL activados, se intentará revocación (requiere salida a Internet/proxy si aplica).

## Notas de privacidad
- Los PDFs se procesan en memoria y no se persisten en disco por la API.
- Se almacena el hash SHA-256 del archivo y un resumen del resultado en la base de datos.
- Ajusta retención y políticas según tu necesidad.
