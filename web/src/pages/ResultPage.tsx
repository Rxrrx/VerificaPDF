import React, { useEffect, useMemo, useState } from 'react'
import { getVerification, generateReportPdf } from '../services/api'

type VerificationRecord = {
  id: string
  created_at: string
  file_sha256: string
  ok: boolean
  result_summary: any
}

export default function ResultPage({ id, onBack }: { id: string, onBack: () => void }) {
  const [data, setData] = useState<VerificationRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [showReport, setShowReport] = useState<boolean>(true)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    setLoading(true)
    getVerification(id).then((d) => { if (mounted) setData(d) }).finally(() => setLoading(false))
    return () => { mounted = false }
  }, [id])

  function buildInlineReport(d: VerificationRecord): string {
    const now = new Date()
    const sigs: any[] = Array.isArray((d as any).result_summary?.signatures) ? (d as any).result_summary.signatures : []
    const hash: string | undefined = (d as any).result_summary?.hash || d.file_sha256
    const tsCount: number = (Array.isArray((d as any).result_summary?.timestamps) ? (d as any).result_summary.timestamps.length : 0) || ((d as any).result_summary?.debug?.tsCount || 0)
    const globalOk = sigs.some((s) => (s?.valid === true) || (s?.validByDb === true))
    const lines: string[] = []
    lines.push(`Generado: ${now.toLocaleString()}`)
    lines.push(`ID de verificación: ${d.id}`)
    if (hash) lines.push(`SHA-256: ${hash}`)
    lines.push(`Resultado global: ${globalOk ? 'VÁLIDO' : 'INVÁLIDO'}`)
    lines.push(`Firmas encontradas: ${sigs.length}`)
    lines.push(`Sellos de tiempo: ${tsCount}`)
    lines.push('')
    lines.push('Criterio: la firma debe ser íntegra y emitida por un firmante registrado en nuestra base de confianza.')
    lines.push('')
    sigs.forEach((s: any, idx: number) => {
      const sOk = (s?.valid === true) || (s?.validByDb === true)
      const subject = String(s?.subject || 'Desconocido')
      const subFilter = String(s?.subFilter || 'N/D')
      const sIntact = s?.intact ? 'OK' : 'NO'
      const sTrustedDb = s?.dbTrusted ? 'Sí' : 'No'
      const sTrustedCombined = s?.trusted ? 'Sí' : 'No'
      const fp = s?.fingerprintSha256 ? ` (${String(s.fingerprintSha256)})` : ''
      const noteRU = (s?.dbTrusted ? '' : (s?.intact ? ' (íntegra pero no registrada en BD)' : ''))
      lines.push(`Firma ${idx + 1}: ${sOk ? 'VÁLIDA' : 'NO VÁLIDA'}`)
      lines.push(`  Firmante: ${subject}${fp}`)
      lines.push(`  Tipo: PAdES (${subFilter})`)
      lines.push(`  Integridad: ${sIntact}`)
      lines.push(`  Confianza (BD): ${sTrustedDb}${noteRU}`)
      lines.push(`  Confianza (combinada): ${sTrustedCombined}`)
      lines.push('')
    })
    return lines.join('\n')
  }

  const inlineReport = useMemo(() => (data ? buildInlineReport(data) : ''), [data])

  async function onGenerateReport() {
    if (!data) return
    setDownloadError(null)
    setDownloading(true)
    try {
      const blob = await generateReportPdf({ verificationId: data.id, data: (data as any).result_summary })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `verificacion-${data.id}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      setDownloadError(e?.message || 'No se pudo generar el reporte')
    } finally {
      setDownloading(false)
    }
  }

  if (loading) return <div className="card"><span className="loading-row"><span className="spinner"></span>Cargando…</span></div>
  if (!data) return <div className="card">No encontrado</div>

  return (
    <section className="page-grid">
      <div className="card stack-md">
        <div className="form-actions">
          <button className="btn btn-ghost" onClick={onBack}>← Volver</button>
        </div>
        <div className="result-header">
          <h2>Resultado de verificación</h2>
          <span className={`badge ${data.ok ? 'success' : 'danger'}`}>{data.ok ? 'Válido' : 'Inválido'}</span>
        </div>
        <div className="stack-sm">
          <p><strong>ID:</strong> <span className="mono">{data.id}</span></p>
          <p><strong>Fecha:</strong> {new Date(data.created_at).toLocaleString()}</p>
          <p><strong>SHA-256:</strong> <span className="mono">{data.file_sha256}</span></p>
          <p className="muted">
            {data.ok ? 'El documento contiene firmas válidas.' : 'El documento no es válido.'}
            {(data as any).degraded ? ' (servicio de verificación fuera de línea)' : ''}
          </p>
        </div>
      </div>
      <div className="card stack-md">
        <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <h3>Resumen</h3>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-secondary" onClick={onGenerateReport} disabled={!data || downloading}>
              {downloading ? (<span className="row"><span className="spinner"></span>Generando…</span>) : 'Generar reporte'}
            </button>
            <button className="btn btn-ghost" onClick={() => setShowReport((v) => !v)}>{showReport ? 'Ocultar informe' : 'Ver informe'}</button>
          </div>
        </div>
        {downloadError && (
          <p className="error-text">{downloadError}</p>
        )}
        <pre className="mono">{JSON.stringify(data.result_summary, null, 2)}</pre>
        {Array.isArray((data as any).result_summary?.timestamps) && (data as any).result_summary.timestamps.length > 0 && (
          <p className="muted">Se detectaron sellos de tiempo (DocTimeStamp).</p>
        )}
        {(data as any).result_summary?.debug && (
          <p className="muted" style={{ fontSize: 12 }}>Debug: firmas={String((data as any).result_summary.debug.sigCount)}; timestamps={String((data as any).result_summary.debug.tsCount)}</p>
        )}
        {data.result_summary?.note && (
          <p className="muted">Nota: {data.result_summary.note}</p>
        )}
        {showReport && (
          <div className="card" style={{ padding: 12 }}>
            <h4 style={{ marginTop: 0 }}>Informe de Verificación</h4>
            <pre className="mono" style={{ whiteSpace: 'pre-wrap' }}>{inlineReport}</pre>
          </div>
        )}
      </div>
    </section>
  )
}
