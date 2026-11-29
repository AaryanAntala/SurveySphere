import { useState } from 'react'
import { Icon } from '../components/Icon'
import { LanguageSheet } from '../components/Sheets'
import { LANGUAGES } from '../lib/languages'
import { speak } from '../lib/speak'
import type { Health, Survey } from '../lib/types'

const CONSENT = {
  en: 'We are doing a household health survey. This conversation will be recorded so your answers are written down correctly. You can skip any question or stop at any time. Do you agree?',
  hi: 'हम घर के स्वास्थ्य के बारे में एक सर्वे कर रहे हैं। आपके जवाब सही लिखे जाएँ, इसलिए यह बातचीत रिकॉर्ड होगी। आप कोई भी सवाल छोड़ सकते हैं या कभी भी रोक सकते हैं। क्या आप सहमत हैं?',
}

export function Start({
  survey,
  health,
  language,
  onLanguage,
  onStart,
  onDemo,
}: {
  survey: Survey | null
  health: Health | null
  language: string
  onLanguage: (code: string) => void
  onStart: () => void
  onDemo: () => void
}) {
  const [consent, setConsent] = useState(false)
  const [picking, setPicking] = useState(false)
  const lang = LANGUAGES.find((l) => l.code === language)
  const serverStt = health?.providers.stt.some((p) => p.ready)
  const visible = survey?.questions.length ?? 0

  return (
    <main className="start">
      <div className="start-title">
        <h1>{survey?.title.en ?? 'Loading survey…'}</h1>
        {survey && <p className="alt" lang="hi">{survey.title.hi}</p>}
        {survey && <p className="start-meta">{visible} questions · about 10 minutes · answers fill in as you talk</p>}
      </div>

      <div className="panel">
        <button className="panel-row" onClick={() => setPicking(true)}>
          <span className="grow">
            <span className="k">Respondent speaks</span>
            <br />
            <span className="v">
              {lang?.name} {lang && lang.native !== lang.name && <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>· {lang.native}</span>}
            </span>
          </span>
          <Icon name="chevron" />
        </button>
        <label className="panel-row" style={{ cursor: 'pointer' }}>
          <input type="checkbox" className="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span className="grow">
            <span className="v">Respondent agrees to be recorded</span>
            <br />
            <button
              type="button"
              className="link"
              style={{ minHeight: 32, fontSize: 'var(--fs-small)' }}
              onClick={(e) => {
                e.preventDefault()
                speak(language === 'hi' ? CONSENT.hi : CONSENT.en, language === 'hi' ? 'hi' : 'en')
              }}
            >
              Read the consent aloud
            </button>
          </span>
        </label>
      </div>

      <div className="mic-wrap">
        <button className="mic" disabled={!consent || !survey} onClick={onStart} aria-describedby="mic-hint">
          <Icon name="mic" size={40} />
          <span className="sr-only">Start interview</span>
        </button>
        <span className="mic-label" aria-hidden>Start interview</span>
        <span className="mic-hint" id="mic-hint">
          {!consent
            ? 'Tick consent first'
            : serverStt
              ? 'The mic stays on until you pause or finish'
              : 'No speech key set: using Chrome’s built-in speech recognition'}
        </span>
      </div>

      <div style={{ textAlign: 'center' }}>
        <button className="link" onClick={onDemo} disabled={!survey}>
          Watch a demo interview
        </button>
      </div>

      {picking && (
        <LanguageSheet
          value={language}
          onClose={() => setPicking(false)}
          onPick={(c) => {
            onLanguage(c)
            setPicking(false)
          }}
        />
      )}
    </main>
  )
}
