import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LANGUAGES } from '../lib/languages'
import type { Health } from '../lib/types'
import { Icon } from './Icon'

export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="scrim" onClick={onClose}>
      <div className={`sheet${wide ? ' sheet-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function LanguageSheet({ value, onPick, onClose, title }: { value: string; onPick: (code: string) => void; onClose: () => void; title?: string }) {
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
  }, [])
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? LANGUAGES.filter((l) => l.name.toLowerCase().includes(t) || l.native.toLowerCase().includes(t) || l.code === t) : LANGUAGES
  }, [q])
  return (
    <Sheet title={title ?? "Respondent's language"} onClose={onClose}>
      <label className="search">
        <Icon name="search" size={18} />
        <span className="sr-only">Search languages</span>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${LANGUAGES.length} languages`} />
      </label>
      <ul className="lang-list" role="listbox" aria-label="Languages">
        {list.map((l) => (
          <li key={l.code}>
            <button role="option" aria-selected={l.code === value} onClick={() => onPick(l.code)}>
              <span>{l.name}</span>
              {l.native !== l.name && <span className="native">{l.native}</span>}
              {l.code === value && <Icon name="check" size={18} />}
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="mic-hint" style={{ padding: 16 }}>No language matches “{q}”.</li>}
      </ul>
    </Sheet>
  )
}

const LABEL: Record<string, string> = {
  sarvam: 'Sarvam', elevenlabs: 'ElevenLabs', 'groq-whisper': 'Groq Whisper', gemini: 'Gemini', 'local-gpu': 'Team GPU Whisper',
  claude: 'Claude Haiku', groq: 'Groq', 'team-llm': 'Team GPU (Qwen)', rules: 'Built-in rules',
}

export function SettingsSheet({ health, onClose }: { health: Health | null; onClose: () => void }) {
  const groups: [keyof Health['providers'], string][] = [
    ['stt', 'Speech to text'],
    ['llm', 'Understanding answers'],
    ['tts', 'Spoken prompts'],
  ]
  return (
    <Sheet title="Settings" onClose={onClose}>
      <div style={{ overflowY: 'auto' }}>
        {!health && <p className="mic-hint" style={{ padding: 16 }}>Can’t reach the server.</p>}
        {health && (
          <ul className="prov">
            {groups.map(([k, title]) => (
              <li key={k} style={{ display: 'block', border: 0, padding: 0 }}>
                <h3>{title}</h3>
                <ul className="prov" style={{ padding: 0 }}>
                  {health.providers[k].map((p) => (
                    <li key={p.name}>
                      <span>{LABEL[p.name] ?? p.name}</span>
                      <span className="state" data-ready={p.ready}>{p.ready ? 'Ready' : p.reason === 'unreachable' ? 'Not reachable' : 'Key not set'}</span>
                    </li>
                  ))}
                  {k === 'stt' && (
                    <li>
                      <span>Browser speech (Chrome)</span>
                      <span className="state" data-ready="true">Fallback</span>
                    </li>
                  )}
                  {k === 'tts' && (
                    <li>
                      <span>Browser voice</span>
                      <span className="state" data-ready="true">Fallback</span>
                    </li>
                  )}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <p className="mic-hint" style={{ padding: '8px 16px', textAlign: 'left' }}>
          Add keys in <code>.env</code> on the server. Missing providers fall back automatically.
        </p>
      </div>
    </Sheet>
  )
}
