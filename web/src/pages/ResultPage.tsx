import React, { useEffect, useState } from 'react'
import { getVerification, generateReport } from '../services/api'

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
  const [reportInfo, setReportInfo] = useState<any>(null)

  useEffect(() => {
    let mounted = true
    setLoading(true)
    getVerification(id).then((d) => { if (mounted) setData(d) }).finally(() => setLoading(false))
    return () => { mounted = false }
  }, [id])

  const onReport = async () => {
    if (!data) return
    const r = await generateReport({ verificationId: data.id, data: data.result_summary })
    setReportInfo(r)
  }

  if (loading) return <div className="card">Cargando…</div>
  if (!data) return <div className="card">No encontrado</div>

  return (
    <div className="card">
      <button onClick={onBack}>← Volver</button>
      <h2>Resultado</h2>
      <p><strong>ID:</strong> {data.id}</p>
      <p><strong>Fecha:</strong> {new Date(data.created_at).toLocaleString()}</p>
      <p><strong>SHA-256:</strong> {data.file_sha256}</p>
      <p><strong>OK:</strong> {String(data.ok)}{(data as any).degraded ? ' (servicio de verificación fuera de línea)' : ''}</p>
      <pre style={{ background: '#f3f4f6', padding: 8, borderRadius: 6, overflowX: 'auto' }}>{JSON.stringify(data.result_summary, null, 2)}</pre>
      {Array.isArray((data as any).result_summary?.timestamps) && (data as any).result_summary.timestamps.length > 0 && (
        <p style={{color:'#6b7280'}}>Se detectaron sellos de tiempo (DocTimeStamp).</p>
      )}
      { (data as any).result_summary?.debug && (
        <p style={{color:'#94a3b8', fontSize: 12}}>Debug: firmas={String((data as any).result_summary.debug.sigCount)}; timestamps={String((data as any).result_summary.debug.tsCount)}</p>
      )}
      {data.result_summary?.note && (
        <p style={{color:'#6b7280'}}>Nota: {data.result_summary.note}</p>
      )}
      <div style={{ marginTop: 12 }}>
        <button onClick={onReport}>Generar reporte</button>
      </div>
      {reportInfo && (
        <div style={{ marginTop: 12 }}>
          <h3>Reporte</h3>
          <pre style={{ background: '#f3f4f6', padding: 8, borderRadius: 6, overflowX: 'auto' }}>{JSON.stringify(reportInfo, null, 2)}</pre>
        </div>
      )}
    </div>
  )
}
