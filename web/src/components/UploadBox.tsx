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
    <form onSubmit={onSubmit}>
      <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      <div style={{ marginTop: 8 }}>
        <button type="submit" disabled={!file || loading}>{loading ? 'Verificando…' : 'Verificar'}</button>
      </div>
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
    </form>
  )
}

