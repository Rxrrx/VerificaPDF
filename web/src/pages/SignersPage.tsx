import React, { useEffect, useState } from 'react'
import { addTrustedSigner, listTrustedSigners, removeTrustedSigner, TrustedSigner } from '../services/admin'

export default function SignersPage() {
  const [items, setItems] = useState<TrustedSigner[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fp, setFp] = useState('')
  const [subject, setSubject] = useState('')
  const [saving, setSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const rows = await listTrustedSigners()
      setItems(rows)
    } catch (e: any) {
      setError(e?.message || 'Error al cargar firmantes')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const onAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSaving(true)
    try {
      await addTrustedSigner(fp.trim(), subject.trim() || undefined)
      setFp(''); setSubject('')
      await load()
    } catch (e: any) {
      setError(e?.message || 'No se pudo agregar el firmante')
    } finally {
      setSaving(false)
    }
  }

  const onRemove = async (fingerprint: string) => {
    if (!confirm('¿Eliminar firmante de la lista de confianza?')) return
    setError(null)
    try { await removeTrustedSigner(fingerprint); await load() } catch (e: any) {
      setError(e?.message || 'No se pudo eliminar')
    }
  }

  return (
    <section className="page-grid">
      <div className="hero">
        <div className="kicker">Administración</div>
        <h1>Firmantes confiables</h1>
        <p>Gestiona la lista de certificados de firmantes reconocidos por la plataforma.</p>
      </div>

      <div className="card stack-md">
        <h3>Agregar firmante</h3>
        <form className="stack-sm" onSubmit={onAdd}>
          <div className="field">
            <label htmlFor="fp">Fingerprint SHA-256 del certificado</label>
            <input id="fp" className="input mono" value={fp} onChange={(e) => setFp(e.target.value)} placeholder="64 hex chars" required minLength={64} maxLength={64} />
          </div>
          <div className="field">
            <label htmlFor="subject">Asunto (opcional)</label>
            <input id="subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="CN=..., O=..." />
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? (<span className="row"><span className="spinner" />Guardando…</span>) : 'Agregar'}
            </button>
          </div>
        </form>
        {error && <p className="error-text">{error}</p>}
      </div>

      <div className="card stack-md">
        <h3>Lista de confianza</h3>
        {loading ? (
          <span className="loading-row"><span className="spinner" />Cargando…</span>
        ) : items.length === 0 ? (
          <p className="muted">Aún no hay firmantes registrados.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Fingerprint</th>
                  <th>Asunto</th>
                  <th>Añadido por</th>
                  <th>Fecha</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.fingerprint_sha256}>
                    <td className="mono">{it.fingerprint_sha256}</td>
                    <td>{it.subject || '—'}</td>
                    <td>{it.added_by_email || it.added_by || '—'}</td>
                    <td>{new Date(it.created_at).toLocaleString()}</td>
                    <td>
                      <button className="btn btn-ghost" onClick={() => onRemove(it.fingerprint_sha256)}>Eliminar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

