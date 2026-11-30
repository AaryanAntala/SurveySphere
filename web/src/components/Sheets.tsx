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

/** A setting kept in this browser; the interview start screen and the form builder read the same keys. */
function usePref<T extends string>(key: string, fallback: T) {
  const [v, setV] = useState<T>(() => (localStorage.getItem(key) as T) ?? fallback)
  return [v, (x: T) => (localStorage.setItem(key, x), setV(x))] as const
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="set-seg" role="radiogroup">
      {options.map(([k, label]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  )
}

export function SettingsSheet({ health, onClose }: { health: Health | null; onClose: () => void }) {
  const [lang, setLang] = usePref<string>('sb.lang', 'hi')
  const [ask, setAsk] = usePref<'me' | 'app'>('sb.ask', 'me')
  const [fill, setFill] = usePref<'live' | 'after'>('sb.fill', 'live')
  const [formLang, setFormLang] = usePref<string>('sb.formLang', 'en')
  // Keys are the server's business: say only whether the AI services are on.
  const cloud = health && (['stt', 'llm', 'tts'] as const).some((k) => health.providers[k].some((p) => p.ready && p.name !== 'rules'))
  const sorted = useMemo(() => [...LANGUAGES].sort((x, y) => x.name.localeCompare(y.name)), [])
  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="settings">
        <section>
          <h3>AI services</h3>
          <p className="set-status" data-on={!!cloud}>
            <Icon name={cloud ? 'check' : 'info'} size={16} />
            {!health
              ? 'Can’t reach the server.'
              : cloud
                ? 'Configured for this demo: speech, understanding answers and spoken questions are ready.'
                : 'Not configured: the app uses its built-in rules and the browser’s speech.'}
          </p>
        </section>

        <section>
          <h3>Interview defaults</h3>
          <label className="set-row">
            <span>
              <b>Respondent’s language</b>
              <small>Preselected when you start an interview</small>
            </span>
            <select value={lang} onChange={(e) => setLang(e.target.value)}>
              {sorted.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <div className="set-row">
            <span>
              <b>Who asks the questions</b>
              <small>The app can read each question aloud in the respondent’s language</small>
            </span>
            <Seg value={ask} onChange={setAsk} options={[['me', 'I ask'], ['app', 'The app asks']]} />
          </div>
          <div className="set-row">
            <span>
              <b>When the form fills</b>
              <small>Live as people talk, or from the whole recording at the end</small>
            </span>
            <Seg value={fill} onChange={setFill} options={[['live', 'Live'], ['after', 'After']]} />
          </div>
        </section>

        <section>
          <h3>Forms</h3>
          <label className="set-row">
            <span>
              <b>Language for new forms</b>
              <small>Answers are saved in the form’s language</small>
            </span>
            <select value={formLang} onChange={(e) => setFormLang(e.target.value)}>
              {sorted.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </section>
      </div>
    </Sheet>
  )
}
