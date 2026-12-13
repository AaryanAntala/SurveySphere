import { useRef, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { Icon } from '../components/Icon'
import { LanguageSheet } from '../components/Sheets'
import { LANGUAGES, langName } from '../lib/languages'
import { speak, stopSpeaking } from '../lib/speak'
import { tr, type Form, type Health } from '../lib/types'

const CONSENT = {
  en: 'This conversation is recorded. The audio and text go to speech and AI services like Sarvam, ElevenLabs, Groq, Gemini or Claude to fill the form. You can stop anytime, and we will delete the recording and answers. Do you agree?',
  hi: 'यह बातचीत रिकॉर्ड होगी। फ़ॉर्म भरने के लिए इसकी आवाज़ और टेक्स्ट सर्वम, इलेवनलैब्स, ग्रॉक, जेमिनी या क्लॉड जैसी स्पीच और एआई सेवाओं को भेजे जाते हैं। आप कभी भी रोक सकते हैं, तब हम रिकॉर्डिंग और जवाब मिटा देंगे। क्या आप सहमत हैं?',
}

export type StartInput = { language: string; interviewer?: string; respondent?: string; ask: 'me' | 'app'; fill: 'live' | 'after' }

/** `selfServe`: the share link, where the respondent answers alone and the app asks the questions. */
export function Start({ form, health, onStart, selfServe = false }: { form: Form; health: Health | null; onStart: (i: StartInput) => Promise<void>; selfServe?: boolean }) {
  const title = tr(form.title, form.language)
  useTitle(title)
  const [language, setLanguage] = useState(() => localStorage.getItem('sb.lang') ?? form.language ?? 'hi')
  // The interviewer is whoever is logged in, unless they type another name.
  const auth = useAuth()
  const account = auth.status === 'in' && auth.user.id !== 'guest' ? auth.user.username : ''
  const [interviewer, setInterviewer] = useState(() => account || localStorage.getItem('sb.interviewer') || '')
  // On a share link the respondent's name is required: it is how the form's owner knows whose answers these are.
  const [respondent, setRespondent] = useState(() => (selfServe ? account : ''))
  const needsName = selfServe && !respondent.trim()
  const [consent, setConsent] = useState(false)
  const [ask, setAsk] = useState<'me' | 'app'>(() => (localStorage.getItem('sb.ask') as 'app') ?? 'me')
  const [fill, setFill] = useState<'live' | 'after'>(() => (localStorage.getItem('sb.fill') as 'after') ?? 'live')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const lang = LANGUAGES.find((l) => l.code === language)
  const serverStt = health?.providers.stt.some((p) => p.ready)
  const survey = form
  const visible = form.questions.length

  const langRef = useRef(language)
  langRef.current = language
  // The consent in the respondent's own language (translated once, cached on the server).
  const readConsent = async () => {
    if (language === 'hi' || language === 'en') return speak(CONSENT[language], language)
    const lang = language
    const t = await api.translateText(CONSENT.en, lang).catch(() => null)
    if (langRef.current === lang) speak(t?.text ?? CONSENT.en, t ? lang : 'en') // not if the language changed meanwhile
  }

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
    <Header backTo={selfServe ? undefined : '/'} title={selfServe ? title : 'New interview'} />
    <main className="start start-v2">
        <div className="start-title start-head">
          <h1>{title}</h1>
          <p className="start-meta">{visible} questions · {selfServe ? 'the app reads each question aloud; just answer by speaking' : 'answers fill in as you talk'}</p>
        </div>
      <section className="start-left side-panel" aria-label="Interview details">
        <h2 className="side-title">Interview</h2>

        <div className="panel">
          {!selfServe && <label className="panel-row">
            <span className="grow">
              <span className="k">Interviewer</span>
              <input className="input input-bare" placeholder="Your name" value={interviewer} onChange={(e) => setInterviewer(e.target.value)} autoComplete="name" />
            </span>
            <Icon name="pencil" size={16} />
          </label>}
          <label className="panel-row">
            <span className="grow">
              <span className="k">{selfServe ? 'Your name' : 'Respondent’s name'}</span>
              <input className="input input-bare" placeholder={selfServe ? 'Your full name (required)' : 'Type it, or it’s taken from the interview'} value={respondent} onChange={(e) => setRespondent(e.target.value)} autoComplete={selfServe ? 'name' : 'off'} required={selfServe} aria-required={selfServe} />
            </span>
          </label>
          <button className="panel-row" onClick={() => setPicking(true)}>
            <span className="grow">
              <span className="k">{selfServe ? 'You speak' : 'Respondent speaks'}</span>
              <br />
              <span className="v">
                {lang?.name} {lang && lang.native !== lang.name && <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>· {lang.native}</span>}
              </span>
            </span>
            <Icon name="chevron" />
          </button>
        </div>
        <label className="consent">
          <input type="checkbox" className="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            {selfServe ? 'I agree to be recorded' : 'Respondent agrees to be recorded'}
            <button
              type="button"
              className="link"
              onClick={(e) => {
                e.preventDefault()
                readConsent()
              }}
            >
              Read consent aloud
            </button>
          </span>
        </label>
      </section>

      <section className="start-mid" aria-label="Start">
        <div className="mic-wrap">
          <button className="mic" disabled={needsName || !consent || !survey || busy} onClick={start} aria-describedby="mic-hint">
            <Icon name="mic" size={40} />
            <span className="sr-only">Start interview</span>
          </button>
          <span className="mic-label" aria-hidden>
            Start interview
          </span>
          <span className="mic-hint" id="mic-hint">
            {needsName ? 'Type your name first' : !consent ? 'Tick consent first' : serverStt ? 'The mic stays on until you pause or finish' : 'No speech key set: using Chrome’s built-in speech recognition'}
          </span>
        </div>
      </section>

      {!selfServe && <section className="start-right side-panel" aria-label="How the interview runs">
        <h2 className="side-title">How it runs</h2>
        <fieldset className="choice-group">
          <legend>Who asks the questions?</legend>
          <div className="seg seg-stack" role="radiogroup">
            <button type="button" role="radio" aria-checked={ask === 'me'} onClick={() => setAsk('me')}>
              <b>I ask</b>
              <span>You ask in {langName(form.language)}; the app listens to both of you</span>
            </button>
            <button type="button" role="radio" aria-checked={ask === 'app'} onClick={() => setAsk('app')}>
              <b>The app asks</b>
              <span>Reads each question aloud in {lang?.name ?? 'their language'} and waits for the answer. You can switch any time.</span>
            </button>
          </div>
        </fieldset>
        <fieldset className="choice-group">
          <legend>When does the form fill?</legend>
          <div className="seg seg-stack" role="radiogroup">
            <button type="button" role="radio" aria-checked={fill === 'live'} onClick={() => setFill('live')}>
              <b>Live</b>
              <span>Answers appear as they’re spoken</span>
            </button>
            <button type="button" role="radio" aria-checked={fill === 'after'} onClick={() => setFill('after')}>
              <b>After the interview</b>
              <span>Just record; the whole conversation fills the form when you finish</span>
            </button>
          </div>
        </fieldset>
      </section>}

      {picking && (
        <LanguageSheet
          value={language}
          onClose={() => setPicking(false)}
          onPick={(c) => {
            stopSpeaking() // the consent in the old language stops
            setLanguage(c)
            setPicking(false)
          }}
        />
      )}
    </main>
    </>
  )
}
