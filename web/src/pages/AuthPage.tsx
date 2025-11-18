import React, { useState } from 'react'
import { login, register, User } from '../services/auth'

export default function AuthPage({ onLoggedIn }: { onLoggedIn: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const fn = mode === 'login' ? login : register
      const user = await fn(email, password)
      onLoggedIn(user)
    } catch (err: any) {
      setError(err?.message || 'Error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="page-grid">
      <div className="hero">
        <div className="kicker">Verificación digital</div>
        <h1>Verifica PDFs con confianza</h1>
        <p>Sube documentos y valida firmas electrónicas, sellos de tiempo y hash con resultados claros y exportables.</p>
      </div>
      <div className="card stack-md" style={{ maxWidth: 520 }}>
        <h2>{mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}</h2>
        <form onSubmit={onSubmit} className="stack-sm">
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="password">Contraseña</label>
            <input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit" disabled={loading}>
              {loading ? (<span className="row"><span className="spinner"/>Procesando…</span>) : (mode === 'login' ? 'Entrar' : 'Registrarme')}
            </button>
          </div>
        </form>
        {error && <p className="error-text">{error}</p>}
        <p className="muted" style={{ marginTop: 4 }}>
          {mode === 'login' ? (
            <>
              ¿No tienes cuenta?{' '}
              <a href="#" onClick={(e) => { e.preventDefault(); setMode('register') }}>Regístrate</a>
            </>
          ) : (
            <>
              ¿Ya tienes cuenta?{' '}
              <a href="#" onClick={(e) => { e.preventDefault(); setMode('login') }}>Inicia sesión</a>
            </>
          )}
        </p>
      </div>
    </section>
  )
}
