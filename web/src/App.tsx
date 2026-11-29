import { useEffect, useState } from 'react'
import { Icon } from './components/Icon'
import { SettingsSheet } from './components/Sheets'
import { api, localSession } from './lib/api'
import type { Health, Session, Survey } from './lib/types'
import { Done } from './screens/Done'
import { Interview } from './screens/Interview'
import { Start } from './screens/Start'
import './styles/app.css'

export const PRODUCT_NAME = 'Survey Bol' // placeholder; the name isn't final

type Screen = { name: 'start' } | { name: 'interview'; session: Session; demo: boolean } | { name: 'done'; session: Session }

export default function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [survey, setSurvey] = useState<Survey | null>(null)
  const [offline, setOffline] = useState(false)
  const [language, setLanguage] = useState(() => localStorage.getItem('sb.lang') ?? 'hi')
  const [screen, setScreen] = useState<Screen>({ name: 'start' })
  const [settings, setSettings] = useState(false)

  useEffect(() => {
    api.health().then(setHealth).catch(() => setOffline(true))
    api
      .surveys()
      .then((list) => api.survey(list[0].id))
      .then(setSurvey)
      .catch(() => setOffline(true))
  }, [])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [screen.name])

  const pickLanguage = (c: string) => {
    setLanguage(c)
    localStorage.setItem('sb.lang', c)
  }

  const start = async (demo: boolean) => {
    if (!survey) return
    const lang = demo ? 'hi' : language // the demo script is in Hindi
    const session = await api.createSession(survey.id, lang).catch(() => localSession(survey.id, lang))
    setScreen({ name: 'interview', session, demo })
  }

  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" onClick={() => screen.name !== 'interview' && setScreen({ name: 'start' })} aria-label={`${PRODUCT_NAME} home`}>
          <span className="brand-mark" aria-hidden>
            <span />
          </span>
          {PRODUCT_NAME}
        </button>
        {screen.name !== 'interview' && (
          <button className="icon-btn" onClick={() => setSettings(true)} aria-label="Settings">
            <Icon name="gear" />
          </button>
        )}
      </header>

      {offline && (
        <p className="banner" role="alert" style={{ marginTop: 16 }}>
          <Icon name="alert" size={18} />
          Can’t reach the server. Check the connection, then reload.
        </p>
      )}

      {screen.name === 'start' && (
        <Start survey={survey} health={health} language={language} onLanguage={pickLanguage} onStart={() => start(false)} onDemo={() => start(true)} />
      )}
      {screen.name === 'interview' && survey && (
        <Interview
          key={screen.session.id}
          survey={survey}
          initial={screen.session}
          health={health}
          demo={screen.demo}
          onDone={(session) => setScreen({ name: 'done', session })}
        />
      )}
      {screen.name === 'done' && survey && <Done survey={survey} session={screen.session} onNew={() => setScreen({ name: 'start' })} />}

      {settings && <SettingsSheet health={health} onClose={() => setSettings(false)} />}
    </div>
  )
}
