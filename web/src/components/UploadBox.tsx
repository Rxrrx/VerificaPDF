import React, { useState } from 'react'
import { verify } from '../services/api'

export default function UploadBox({ onVerified }: { onVerified: (id: string) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!file) {
      setError('Selecciona un archivo PDF')
      return
    }
    setLoading(true)
    try {
      const res = await verify(file)
      onVerified(res.verificationId)
    } catch (err: any) {
      setError(err?.message || 'Error al verificar')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="stack-sm">
      <input
        className="file-input"
        type="file"
        accept="application/pdf"
        onChange={(e) => setFile(e.target.files?.[0] || null)}
      />
      {file && <div className="file-meta">Archivo seleccionado: <span className="mono">{file.name}</span></div>}
      <div className="form-actions">
        <button className="btn btn-primary" type="submit" disabled={!file || loading}>
          {loading ? (<span className="row"><span className="spinner"></span>Verificando…</span>) : 'Verificar PDF'}
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
    </form>
  )
}

