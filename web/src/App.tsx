import React, { useEffect, useState } from 'react'
import UploadPage from './pages/UploadPage'
import ResultPage from './pages/ResultPage'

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

  if (path.startsWith('/result/')) {
    const id = path.replace('/result/', '')
    return <ResultPage id={id} onBack={() => navigate('/')} />
  }

  return <UploadPage onDone={(id) => navigate(`/result/${id}`)} />
}

