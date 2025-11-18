Place PKCS#12 files here if you want to use your own signing credentials.

Expected default filenames (configurable via env vars):
- trusted1.p12  (env SIGNER_TRUSTED_PFX, pass SIGNER_TRUSTED_PFX_PASSPHRASE)
- untrusted1.p12 (env SIGNER_UNKNOWN_PFX, pass SIGNER_UNKNOWN_PFX_PASSPHRASE)

If these files are missing, the verifier service will generate in-memory demo keys
so you can sign PDFs for testing. The demo "trusted" signer will only be trusted
if you add its root certificate to the trust store.
