import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { langName } from '../lib/languages'
import { tr, type Form, type Session } from '../lib/types'
import { Icon } from './Icon'
import { PlayButton } from './PlayButton'

/**
 * The interview as a conversation, made after it ended from the whole recording: who said what (voices
 * separated), in the language spoken, with a translation, the question each answer filled, and ▶ for
 * that moment of the recording. When the app asked a question aloud it isn't in the recording, so the
 * question is shown from the form.
 */
export function Transcript({ form, session }: { form: Form; session: Session }) {
  const recs = session.recordings ?? []
  if (!recs.length) return null
  const lang = form.language
  const label = (id: string) => tr(form.questions.find((q) => q.id === id)?.label, lang)
  return (
    <div className="transcript">
      {recs.map((rec) =>
        rec.status === 'processing' ? (
          <p key={rec.clipId} className="transcript-wait" role="status">
            <span className="spinner" aria-hidden />
            Preparing the transcript from the recording…
          </p>
        ) : rec.status === 'failed' || !rec.turns?.length ? (
          <p key={rec.clipId} className="muted small">
            The transcript couldn’t be made for this part{rec.error ? ` (${rec.error})` : ''}. The answers above are unaffected.
          </p>
        ) : (
          <ol key={rec.clipId} className="transcript-list">
            {rec.turns.map((t, i) => {
              const prev = rec.turns![i - 1]
              const askedByApp = t.speaker === 'respondent' && t.questionIds.length > 0 && prev?.speaker !== 'interviewer'
              return (
                <li key={i} className="t-turn" data-speaker={t.speaker}>
                  {askedByApp && <p className="t-asked">Asked: {t.questionIds.map(label).join(' · ')}</p>}
                  <div className="t-bubble">
                    <div className="t-head">
                      <b>{t.speaker === 'interviewer' ? session.interviewer || 'Interviewer' : t.speaker === 'respondent' ? session.respondent || 'Respondent' : 'Someone else'}</b>
                      {t.language && t.language !== lang && <span>{langName(t.language)}</span>}
                      <PlayButton id={`rec-${rec.clipId}-${i}`} url={api.clipUrl(rec.clipId)} start={t.start} end={t.end} label="Play this moment" />
                    </div>
                    <p lang={t.language}>{t.text}</p>
                    {t.translation && <p className="t-tr">{t.translation}</p>}
                    {t.questionIds.length > 0 && (
                      <div className="t-chips">
                        {t.questionIds.map((id) => (
                          <span key={id} className="chip">
                            <Icon name="check" size={12} />
                            {label(id)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        ),
      )}
    </div>
  )
}

/** Re-fetches the session every 2 s while a transcript is being made. */
export function useTranscriptPolling(session: Session | null, onUpdate: (s: Session) => void) {
  const waiting = !!session?.recordings?.some((r) => r.status === 'processing')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!session || session.id.startsWith('local-') || (!waiting && tick > 3)) return
    // Also poll a few times right after an interview: the upload may still be on its way.
    const t = setTimeout(() => {
      api.session(session.id).then(onUpdate, () => {})
      setTick((n) => n + 1)
    }, 2000)
    return () => clearTimeout(t)
  }, [session, waiting, tick, onUpdate])
}
