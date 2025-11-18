import React, { useEffect, useState } from 'react'
import UploadPage from './pages/UploadPage'
import ResultPage from './pages/ResultPage'
import HistoryPage from './pages/HistoryPage'
import AuthPage from './pages/AuthPage'
import SignPage from './pages/SignPage'
import SignersPage from './pages/SignersPage'
import { me, logout as apiLogout, User } from './services/auth'

function usePathname() {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const handler = () => setPath(window.location.pathname)
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  }, [])
  return [path, (p: string) => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')) }] as const
}

export default function App() {
  const [path, navigate] = usePathname()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    me().then(u => { if (mounted) setUser(u) }).catch(() => {}).finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  const doLogout = async () => {
    try { await apiLogout() } catch {}
    setUser(null)
    navigate('/')
  }

  const Header = () => (
    <header className="app-header">
      <div className="header-inner">
        <div className="row">
          <div className="brand" onClick={() => navigate('/')} role="button" aria-label="Ir al inicio">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z"/>
              <path d="M9 12l2 2 4-4"/>
            </svg>
            <span>Verifica PDF</span>
          </div>
          {user && (
            <nav className="nav">
              <a href="#" className={path === '/' ? 'active' : ''} onClick={(e) => { e.preventDefault(); navigate('/') }}>Inicio</a>
              <a href="#" className={path === '/historial' ? 'active' : ''} onClick={(e) => { e.preventDefault(); navigate('/historial') }}>Historial</a>
              {user.role === 'admin' && (
                <>
                  <a href="#" className={path === '/admin/sign' ? 'active' : ''} onClick={(e) => { e.preventDefault(); navigate('/admin/sign') }}>Firmar PDF</a>
                  <a href="#" className={path === '/admin/signers' ? 'active' : ''} onClick={(e) => { e.preventDefault(); navigate('/admin/signers') }}>Firmantes</a>
                </>
              )}
              <a href="#" onClick={(e) => { e.preventDefault(); doLogout() }}>Cerrar sesión</a>
            </nav>
          )}
        </div>
        {user && <span className="user-email">{user.email}</span>}
      </div>
    </header>
  )

  if (loading) return (
    <div className="container">
      <div className="card"><span className="loading-row"><span className="spinner"></span>Cargando…</span></div>
    </div>
  )
  if (!user) return (
    <>
      <Header />
      <div className="container">
        <AuthPage onLoggedIn={(u) => { setUser(u); navigate('/') }} />
      </div>
    </>
  )

  if (path.startsWith('/result/')) {
    const id = path.replace('/result/', '')
    return (
      <>
        <Header />
        <div className="container">
          <ResultPage id={id} onBack={() => navigate('/')} />
        </div>
      </>
    )
  }
  if (path === '/historial') {
    return (
      <>
        <Header />
        <div className="container">
          <HistoryPage onOpen={(id) => navigate(`/result/${id}`)} />
        </div>
      </>
    )
  }
  if (path === '/admin/sign') {
    return (
      <>
        <Header />
        <div className="container">
          <SignPage />
        </div>
      </>
    )
  }
  if (path === '/admin/signers') {
    return (
      <>
        <Header />
        <div className="container">
          <SignersPage />
        </div>
      </>
    )
  }

  return (
    <>
      <Header />
      <div className="container">
        <UploadPage onDone={(id) => navigate(`/result/${id}`)} />
      </div>
    </>
  )
}
