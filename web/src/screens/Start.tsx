import { useRef, useState } from 'react'
import { Header, useTitle } from '../components/Header'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { Choice } from '../components/Choice'
import { Icon } from '../components/Icon'
import { LanguageSheet } from '../components/Sheets'
import { LANGUAGES, langName } from '../lib/languages'
import { useOnline } from '../lib/offline'
import { speak, stopSpeaking } from '../lib/speak'
import { tr, type Form, type Health } from '../lib/types'

const CONSENT = {
  en: 'This conversation is recorded. The audio and text go to speech and AI services like Sarvam, ElevenLabs, Groq, Gemini or Claude to fill the form. You can stop anytime, and we will delete the recording and answers. Do you agree?',
  hi: 'यह बातचीत रिकॉर्ड होगी। फ़ॉर्म भरने के लिए इसकी आवाज़ और टेक्स्ट सर्वम, इलेवनलैब्स, ग्रॉक, जेमिनी या क्लॉड जैसी स्पीच और एआई सेवाओं को भेजे जाते हैं। आप कभी भी रोक सकते हैं, तब हम रिकॉर्डिंग और जवाब मिटा देंगे। क्या आप सहमत हैं?',
}

export type StartInput = { language: string; interviewer?: string; respondent?: string; ask: 'me' | 'app'; fill: 'live' | 'after' }

/**
 * `selfServe`: the share link, where the respondent answers alone and the app asks the questions.
 * `onOffline`: no network: the whole interview is recorded on this phone and uploads later (not on the share link: it needs an account).
 */
export function Start({
  form,
  health,
  onStart,
  onOffline,
  selfServe = false,
}: {
  form: Form
  health: Health | null
  onStart: (i: StartInput) => Promise<void>
  onOffline?: (i: StartInput) => Promise<void>
  selfServe?: boolean
}) {
  const title = tr(form.title, form.language)
  useTitle(title)
  // Defaults saved on the profile come first (they follow the account to any device), then this browser's last choice.
  const auth = useAuth()
  const user = auth.status === 'in' && auth.user.id !== 'guest' ? auth.user : null
  const prefs = user?.prefs ?? {}
  const account = user?.username ?? ''
  const [language, setLanguage] = useState(() => prefs.language ?? localStorage.getItem('sb.lang') ?? form.language ?? 'hi')
  // The interviewer is whoever is logged in (by their display name), unless they type another name.
  const [interviewer, setInterviewer] = useState(() => prefs.displayName || user?.username || localStorage.getItem('sb.interviewer') || '')
  // On a share link the respondent's name is required: it is how the form's owner knows whose answers these are.
  const [respondent, setRespondent] = useState(() => (selfServe ? prefs.displayName || user?.username || '' : ''))
  const needsName = selfServe && !respondent.trim()
  const [consent, setConsent] = useState(false)
  const [ask, setAsk] = useState<'me' | 'app'>(() => prefs.ask ?? (localStorage.getItem('sb.ask') as 'app') ?? 'me')
  const [fill, setFill] = useState<'live' | 'after'>(() => prefs.fill ?? (localStorage.getItem('sb.fill') as 'after') ?? 'live')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const online = useOnline()
  const [unreachable, setUnreachable] = useState(false) // the phone says online, but the session couldn't be made
  const offline = !!onOffline && (!online || unreachable)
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
    const input = { language, interviewer: interviewer.trim() || undefined, respondent: respondent.trim() || undefined, ask, fill }
    await (offline ? onOffline : onStart)(input).catch((e) => {
      setBusy(false)
      // fetch fails with a TypeError (no HTTP status) when there's no network: offer recording offline.
      if (onOffline && !offline && e instanceof TypeError && (e as { status?: number }).status === undefined) setUnreachable(true)
      else alert(e.message)
    })
  }

  return (
    <>
    <Header backTo={selfServe ? undefined : '/'} title={selfServe ? title : 'New interview'} />
    <main className="start start-v2">
        <div className="start-title start-head">
          <h1>{title}</h1>
          <p className="start-meta">
            {visible} questions · {selfServe ? 'the app reads each question aloud; just answer by speaking' : offline ? 'recorded on this phone, filled after it uploads' : 'answers fill in as you talk'}
          </p>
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
                {lang?.name}{' '}
                {lang && lang.native !== lang.name && (
                  <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>
                    · <span lang={lang.code}>{lang.native}</span>
                  </span>
                )}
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
        {offline && (
          <p className="banner start-offline" role="status">
            {online ? 'Can’t reach the server.' : 'No network.'} Record the whole interview on this phone; it uploads when the network is back and the form fills from the recording.
          </p>
        )}
        <div className="mic-wrap">
          <button className="mic" disabled={needsName || !consent || !survey || busy} onClick={start} aria-describedby="mic-hint">
            <Icon name="mic" size={40} />
            <span className="sr-only">{offline ? 'Record offline' : 'Start interview'}</span>
          </button>
          <span className="mic-label" aria-hidden>
            {offline ? 'Record offline' : 'Start interview'}
          </span>
          <span className="mic-hint" id="mic-hint">
            {needsName ? 'Type your name first' : !consent ? 'Tick consent first' : offline ? 'Saved on this phone · will sync' : serverStt ? 'The mic stays on until you pause or finish' : 'No speech key set: using Chrome’s built-in speech recognition'}
          </span>
        </div>
      </section>

      {!selfServe && <section className="start-right side-panel" aria-label="How the interview runs" hidden={offline}>
        <h2 className="side-title">How it runs</h2>
        <Choice
          legend="Who asks the questions?"
          name="ask"
          value={ask}
          onChange={setAsk}
          stack
          options={[
            ['me', 'I ask', `You ask in ${langName(form.language)}; the app listens to both of you`],
            ['app', 'The app asks', `Reads each question aloud in ${lang?.name ?? 'their language'} and waits for the answer. You can switch any time.`],
          ]}
        />
        <Choice
          legend="When does the form fill?"
          name="fill"
          value={fill}
          onChange={setFill}
          stack
          options={[
            ['live', 'Live', 'Answers appear as they’re spoken'],
            ['after', 'After the interview', 'Just record; the whole conversation fills the form when you finish'],
          ]}
        />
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
