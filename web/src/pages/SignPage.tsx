import React, { useState } from 'react'
import { adminSign } from '../services/admin'

const profiles = [
  { id: 'trusted_basic', label: 'Conocida: Básica (PAdES)' },
  { id: 'trusted_certify', label: 'Conocida: Certificación (DocMDP)' },
  { id: 'trusted_cosign', label: 'Conocida: Cofirma (agrega segunda firma)' },
  { id: 'trusted_adbe', label: 'Conocida: adbe.pkcs7.detached (si disponible)' },
  { id: 'untrusted_basic', label: 'No en BD: Básica (cadena no confiable)' },
]

export default function SignPage() {
  const [file, setFile] = useState<File | null>(null)
  const [profile, setProfile] = useState<string>('trusted_basic')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!file) { setError('Selecciona un PDF'); return }
    setLoading(true)
    try {
      const blob = await adminSign(file, profile)
      const base = file.name.replace(/\.pdf$/i, '')
      const outName = `${base}-signed-${profile}.pdf`
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = outName
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      setError(e?.message || 'Error al firmar')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="page-grid">
      <div className="hero">
        <div className="kicker">Modo demo</div>
        <h1>Firmar PDF (Superadmin)</h1>
        <p>Genera PDFs firmados para tu presentación con distintos perfiles y confianza.</p>
      </div>
      <div className="card stack-md">
        <form onSubmit={onSubmit} className="stack-sm">
          <div className="field">
            <label htmlFor="file">Archivo PDF</label>
            <input id="file" className="file-input" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
          <div className="field">
            <label htmlFor="profile">Perfil de firma</label>
            <select id="profile" className="input" value={profile} onChange={(e) => setProfile(e.target.value)}>
              {profiles.map(p => (<option key={p.id} value={p.id}>{p.label}</option>))}
            </select>
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={!file || loading}>
              {loading ? (<span className="row"><span className="spinner"></span>Firmando…</span>) : 'Firmar y descargar'}
            </button>
          </div>
          {error && <p className="error-text">{error}</p>}
        </form>
        <p className="muted" style={{ fontSize: 12 }}>
          Notas: “No en BD” significa que la cadena del certificado no está en el trust store, por lo que el verificador marcará trusted=false.
        </p>
      </div>
    </section>
  )
}

