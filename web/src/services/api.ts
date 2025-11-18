export async function verify(file: File): Promise<{ verificationId: string; ok: boolean; summary: any; degraded?: boolean }> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch('/api/verify', { method: 'POST', body: fd, credentials: 'include' })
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
  const res = await fetch(`/api/verifications/${id}`, { credentials: 'include' })
  if (!res.ok) throw new Error('No encontrado')
  return res.json()
}

export async function generateReportPdf(payload: { verificationId: string; data: any }): Promise<Blob> {
  // Try reports service directly via reverse proxy; fallback to API proxy
  const tryOnce = async (url: string) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: url.startsWith('/api/') ? 'include' : 'omit',
    })
    if (!res.ok) {
      let msg = 'Error al generar reporte'
      try { const j = await res.json(); msg = (j?.message || j?.error) || msg } catch {}
      throw new Error(msg)
    }
    const ct = res.headers.get('content-type') || ''
    if (!ct.toLowerCase().startsWith('application/pdf')) {
      // Intenta leer JSON de error o texto
      try {
        const j = await res.json()
        const msg = (j?.message || j?.error) || 'El servicio de reportes no devolvió un PDF'
        throw new Error(msg)
      } catch {
        const t = await res.text()
        throw new Error(t || 'El servicio de reportes no devolvió un PDF')
      }
    }
    return res.blob()
  }
  try {
    return await tryOnce('/reports/report')
  } catch {
    return await tryOnce('/api/report')
  }
}

export async function listVerifications(): Promise<any[]> {
  const res = await fetch('/api/verifications', { credentials: 'include' })
  if (!res.ok) throw new Error('Error al cargar historial')
  return res.json()
}
