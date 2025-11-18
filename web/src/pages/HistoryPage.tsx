import React, { useEffect, useState } from 'react'
import { listVerifications } from '../services/api'

type Verification = { id: string; created_at: string; file_sha256: string; ok: boolean; result_summary: any }

export default function HistoryPage({ onOpen }: { onOpen: (id: string) => void }) {
  const [items, setItems] = useState<Verification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    setLoading(true)
    setError(null)
    listVerifications()
      .then((rows) => { if (mounted) setItems(rows) })
      .catch((e) => { if (mounted) setError(e?.message || 'Error') })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  if (loading) return <div className="card"><span className="loading-row"><span className="spinner" />Cargando…</span></div>
  if (error) return <div className="card"><p className="error-text">{error}</p></div>

  return (
    <div className="card stack-md">
      <h2>Historial de documentos</h2>
      {items.length === 0 ? (
        <p className="muted">Aún no hay documentos verificados.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>ID</th>
                <th>SHA-256</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <tr key={v.id}>
                  <td>{new Date(v.created_at).toLocaleString()}</td>
                  <td className="mono">{v.id}</td>
                  <td className="mono">{v.file_sha256}</td>
                  <td>
                    <span className={`badge ${v.ok ? 'success' : 'danger'}`}>{v.ok ? 'Válido' : 'Inválido'}</span>
                  </td>
                  <td>
                    <button className="btn btn-ghost" onClick={() => onOpen(v.id)}>Ver detalle</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
