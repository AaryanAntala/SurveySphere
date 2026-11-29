import { useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { Icon } from '../components/Icon'
import { LanguageSheet } from '../components/Sheets'
import { LANGUAGES } from '../lib/languages'
import { speak } from '../lib/speak'
import { tr, type Form, type Health } from '../lib/types'

const CONSENT = {
  en: 'This conversation will be recorded so your answers are written down correctly. You can skip any question or stop at any time. Do you agree?',
  hi: 'आपके जवाब सही लिखे जाएँ, इसलिए यह बातचीत रिकॉर्ड होगी। आप कोई भी सवाल छोड़ सकते हैं या कभी भी रोक सकते हैं। क्या आप सहमत हैं?',
}

export type StartInput = { language: string; interviewer?: string; respondent?: string; ask: 'me' | 'app'; fill: 'live' | 'after' }

export function Start({ form, health, onStart }: { form: Form; health: Health | null; onStart: (i: StartInput) => Promise<void> }) {
  const title = tr(form.title, form.language)
  useTitle(title)
  const [language, setLanguage] = useState(() => localStorage.getItem('sb.lang') ?? form.language ?? 'hi')
  const [interviewer, setInterviewer] = useState(() => localStorage.getItem('sb.interviewer') ?? '')
  const [respondent, setRespondent] = useState('')
  const [consent, setConsent] = useState(false)
  const [ask, setAsk] = useState<'me' | 'app'>(() => (localStorage.getItem('sb.ask') as 'app') ?? 'me')
  const [fill, setFill] = useState<'live' | 'after'>(() => (localStorage.getItem('sb.fill') as 'after') ?? 'live')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const lang = LANGUAGES.find((l) => l.code === language)
  const serverStt = health?.providers.stt.some((p) => p.ready)
  const survey = form
  const visible = form.questions.length

  const start = async () => {
    setBusy(true)
    localStorage.setItem('sb.lang', language)
    localStorage.setItem('sb.interviewer', interviewer.trim())
    localStorage.setItem('sb.ask', ask)
    localStorage.setItem('sb.fill', fill)
    await onStart({ language, interviewer: interviewer.trim() || undefined, respondent: respondent.trim() || undefined, ask, fill }).catch((e) => {
      alert(e.message)
      setBusy(false)
    })
  }

  return (
    <>
    <Header backTo="/" title="New interview" />
    <main className="start">
      <div className="start-title">
        <h1>{title}</h1>
        <p className="start-meta">{visible} questions · answers fill in as you talk</p>
      </div>

      <div className="panel">
        <label className="panel-row">
          <span className="grow">
            <span className="k">Interviewer</span>
            <input className="input input-bare" placeholder="Your name" value={interviewer} onChange={(e) => setInterviewer(e.target.value)} autoComplete="name" />
          </span>
        </label>
        <label className="panel-row">
          <span className="grow">
            <span className="k">Respondent (optional)</span>
            <input className="input input-bare" placeholder="Name or household ID" value={respondent} onChange={(e) => setRespondent(e.target.value)} />
          </span>
        </label>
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

      <fieldset className="choice-group">
        <legend>Who asks the questions?</legend>
        <div className="seg" role="radiogroup">
          <button type="button" role="radio" aria-checked={ask === 'me'} onClick={() => setAsk('me')}>
            <b>I ask</b>
            <span>You talk with the respondent; the app listens</span>
          </button>
          <button type="button" role="radio" aria-checked={ask === 'app'} onClick={() => setAsk('app')}>
            <b>The app asks</b>
            <span>Reads each question aloud in {lang?.name ?? 'their language'} and waits for the answer</span>
          </button>
        </div>
      </fieldset>
      <fieldset className="choice-group">
        <legend>When does the form fill?</legend>
        <div className="seg" role="radiogroup">
          <button type="button" role="radio" aria-checked={fill === 'live'} onClick={() => setFill('live')}>
            <b>Live</b>
            <span>Answers appear as they’re spoken</span>
          </button>
          <button type="button" role="radio" aria-checked={fill === 'after'} onClick={() => setFill('after')}>
            <b>After the interview</b>
            <span>Just record; the form fills when you finish</span>
          </button>
        </div>
      </fieldset>

      <div className="mic-wrap">
        <button className="mic" disabled={!consent || !survey || busy} onClick={start} aria-describedby="mic-hint">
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

      {picking && (
        <LanguageSheet
          value={language}
          onClose={() => setPicking(false)}
          onPick={(c) => {
            setLanguage(c)
            setPicking(false)
          }}
        />
      )}
    </main>
    </>
  )
}
