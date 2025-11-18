export async function adminSign(file: File, profile: string): Promise<Blob> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch(`/api/admin/sign?profile=${encodeURIComponent(profile)}`, {
    method: 'POST',
    body: fd,
    credentials: 'include',
  })
  if (!res.ok) {
    let msg = 'Error al firmar'
    try { const j = await res.json(); msg = (j?.message || j?.error) || msg } catch {}
    throw new Error(msg)
  }
  return res.blob()
}

export type TrustedSigner = {
  fingerprint_sha256: string
  subject?: string
  issuer?: string
  serial?: string
  added_by?: string
  added_by_email?: string
  created_at: string
}

export async function listTrustedSigners(): Promise<TrustedSigner[]> {
  const res = await fetch('/api/admin/trusted-signers', { credentials: 'include' })
  if (!res.ok) throw new Error('No se pudo cargar firmantes')
  return res.json()
}

export async function addTrustedSigner(fingerprint: string, subject?: string): Promise<void> {
  const res = await fetch('/api/admin/trusted-signers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ fingerprint, subject }),
  })
  if (!res.ok) {
    let msg = 'No se pudo agregar firmante'
    try { const j = await res.json(); msg = (j?.message || j?.error) || msg } catch {}
    throw new Error(msg)
  }
}

export async function removeTrustedSigner(fingerprint: string): Promise<void> {
  const res = await fetch(`/api/admin/trusted-signers/${encodeURIComponent(fingerprint)}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) {
    let msg = 'No se pudo eliminar firmante'
    try { const j = await res.json(); msg = (j?.message || j?.error) || msg } catch {}
    throw new Error(msg)
  }
}
