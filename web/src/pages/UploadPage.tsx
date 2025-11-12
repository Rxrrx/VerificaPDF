import React from 'react'
import UploadBox from '../components/UploadBox'

export default function UploadPage({ onDone }: { onDone: (id: string) => void }) {
  return (
    <div className="card">
      <h2>Subir PDF para verificación</h2>
      <p>Selecciona un archivo PDF (máx 10MB) para verificar firmas.</p>
      <UploadBox onVerified={(id) => onDone(id)} />
    </div>
  )
}

