import React from 'react'
import UploadBox from '../components/UploadBox'

export default function UploadPage({ onDone }: { onDone: (id: string) => void }) {
  return (
    <section className="page-grid">
      <div className="hero">
        <div className="kicker">Subir documento</div>
        <h1>Verifica tu PDF en segundos</h1>
        <p>Comprueba firmas y sellos de tiempo con un análisis claro y exportable.</p>
      </div>
      <div className="card stack-md">
        <div>
          <h2>Verificar documento PDF</h2>
          <p className="muted">Selecciona un archivo PDF (máx. 10 MB) para verificar firmas digitales.</p>
        </div>
        <UploadBox onVerified={(id) => onDone(id)} />
      </div>
    </section>
  )
}
