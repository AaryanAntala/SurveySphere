import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LANGUAGES } from '../lib/languages'
import { speak } from '../lib/speak'
import { Icon } from './Icon'

/** A modal panel: a native <dialog> opened with showModal(), so Tab stays inside it and the page behind is inert. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  // Layout effect: its cleanup runs while the dialog is still in the page, so focus can go back to the button that opened it.
  useLayoutEffect(() => {
    const d = dialog.current!
    const opener = document.activeElement as HTMLElement | null
    d.showModal()
    return () => {
      d.close()
      opener?.focus()
    }
  }, [])
  return (
    // The <dialog> fills the screen as the scrim; a click on it (not on the sheet) closes. Escape fires `cancel`.
    <dialog
      ref={dialog}
      className="scrim"
      aria-label={title}
      onClick={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className={`sheet${wide ? ' sheet-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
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
      <ul className="lang-list" aria-label="Languages">
        {list.map((l) => (
          <li key={l.code}>
            <button aria-current={l.code === value || undefined} onClick={() => onPick(l.code)}>
              <span>{l.name}</span>
              {l.native !== l.name && (
                // lang picks the screen reader's voice; "jw" is Whisper's retired code for Javanese.
                <span className="native" lang={l.code === 'jw' ? 'jv' : l.code}>
                  {l.native}
                </span>
              )}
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

// Sarvam voices the app can ask questions in (Indian languages; others use the default voice).
const VOICE_CHOICES: [string, string][] = [
  ['', 'Default'],
  ['ritu', 'Ritu'],
  ['priya', 'Priya'],
  ['kavya', 'Kavya'],
  ['aditya', 'Aditya'],
  ['rahul', 'Rahul'],
  ['rohan', 'Rohan'],
]
const VOICE_SAMPLE: Record<string, string> = {
  hi: 'नमस्ते, यह सर्वे बस कुछ ही मिनट का है।',
  en: 'Hello, this survey takes only a few minutes.',
}

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const [lang, setLang] = usePref<string>('sb.lang', 'hi')
  const [ask, setAsk] = usePref<'me' | 'app'>('sb.ask', 'me')
  const [fill, setFill] = usePref<'live' | 'after'>('sb.fill', 'live')
  const [formLang, setFormLang] = usePref<string>('sb.formLang', 'en')
  const [voice, setVoice] = usePref<string>('sb.voice', '')
  const [theme, setTheme] = usePref<'system' | 'light' | 'dark'>('sb.theme', 'system')
  const [previewing, setPreviewing] = useState(false)
  const sorted = useMemo(() => [...LANGUAGES].sort((x, y) => x.name.localeCompare(y.name)), [])
  const preview = async () => {
    setPreviewing(true)
    const l = VOICE_SAMPLE[lang] ? lang : 'hi'
    await speak(VOICE_SAMPLE[l], l)
    setPreviewing(false)
  }
  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="settings">
        <p className="set-status">
          <Icon name="info" size={16} />
          For demo purposes, this site is configured with the required API keys for speech-to-text and text-to-speech.
        </p>

        <section>
          <h3>Voice</h3>
          <div className="set-row">
            <span>
              <b>Interviewer voice</b>
              <small>The voice that reads questions aloud in Indian languages</small>
            </span>
            <span className="set-pair">
              <select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Interviewer voice">
                {VOICE_CHOICES.map(([v, name]) => (
                  <option key={v} value={v}>
                    {name}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-quiet btn-sm" onClick={preview} disabled={previewing}>
                <Icon name="speaker" size={16} />
                {previewing ? 'Playing…' : 'Preview'}
              </button>
            </span>
          </div>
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

        <section>
          <h3>Appearance</h3>
          <div className="set-row">
            <span>
              <b>Theme</b>
              <small>System follows this device’s light or dark setting</small>
            </span>
            {/* index.html applies it: listens for 'sb-theme' and sets data-theme on <html> */}
            <Seg value={theme} onChange={(t) => (setTheme(t), dispatchEvent(new Event('sb-theme')))} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} />
          </div>
        </section>
      </div>
    </Sheet>
  )
}
