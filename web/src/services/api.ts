export async function verify(file: File): Promise<{ verificationId: string; ok: boolean; summary: any; degraded?: boolean }> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch('/api/verify', { method: 'POST', body: fd })
  if (!res.ok) {
    let message = 'Error de verificación'
    try {
      const j = await res.json()
      message = j?.message || j?.error || message
    } catch {}
    throw new Error(message)
  }
  return res.json()
}

export async function getVerification(id: string): Promise<any> {
  const res = await fetch(`/api/verifications/${id}`)
  if (!res.ok) throw new Error('No encontrado')
  return res.json()
}

export async function generateReport(payload: { verificationId: string; data: any }): Promise<any> {
  const res = await fetch('/reports/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error('Error al generar reporte')
  return res.json()
}
