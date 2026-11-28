import { useEffect, useState } from 'react'

type Provider = { name: string; ready: boolean }
type Health = { ok: boolean; providers: Record<'stt' | 'llm' | 'tts', Provider[]> }

// Scaffold placeholder: real screens come in A3, styled per docs/DESIGN.md (A2).
export default function App() {
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => {
    fetch('/api/health').then((r) => r.json()).then(setHealth).catch(() => setHealth(null))
  }, [])
  return (
    <main style={{ maxWidth: 640, margin: '64px auto', padding: 24 }}>
      <h1>Survey Bol</h1>
      <p>The conversation fills the form.</p>
      <ul>
        {health &&
          (Object.keys(health.providers) as (keyof Health['providers'])[]).flatMap((kind) =>
            health.providers[kind].map((p) => (
              <li key={kind + p.name}>
                {kind.toUpperCase()} · {p.name}: {p.ready ? 'ready' : 'key not set'}
              </li>
            )),
          )}
      </ul>
    </main>
  )
}
