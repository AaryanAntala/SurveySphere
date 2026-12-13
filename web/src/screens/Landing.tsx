import { AnimatePresence, MotionConfig, motion, useInView, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import '../styles/landing.css'

// The story under the login card: a looping mockup of an interview, then five short sections.
// Loaded lazily by Login.tsx, so `motion` stays out of the login bundle.

const EASE = [0.16, 1, 0.3, 1] as const

// A short ration check, taken from the real demo (survey/demo_script.json).
const TURNS = [
  { who: 'q', lang: 'hi', text: 'राशन कार्ड किसके नाम पर है?', en: 'Whose name is the ration card in?' },
  { who: 'a', lang: 'hi', text: 'सुनीता देवी', en: 'Sunita Devi' },
  { who: 'q', lang: 'hi', text: 'कौन सा कार्ड है आपके पास?', en: 'Which card do you have?' },
  { who: 'a', lang: 'hi-Latn', text: 'Pink card hai ji.', en: 'It’s the pink card.' },
  { who: 'q', lang: 'hi', text: 'इस महीने पूरा राशन मिला?', en: 'Did you get your full ration this month?' },
  { who: 'a', lang: 'hi', text: 'हाँ जी, मिल गया।', en: 'Yes, I got it.' },
  { who: 'q', lang: 'hi', text: 'हक़ से कितना कम मिला?', en: 'How much less than your share?' },
  { who: 'a', lang: 'hi', text: 'पाँच किलो कम मिला।', en: 'Five kilos short.' },
] as const

// Field j fills with answer turn 2j+1, which appears at step 2j+2.
const FIELDS = [
  { label: 'Card holder', value: 'सुनीता देवी', lang: 'hi', clip: '0:02' },
  { label: 'Card type', value: 'Priority (PHH)', clip: '0:03' },
  { label: 'Full ration this month', value: 'Yes', clip: '0:02' },
  { label: 'Short by', value: '5 kg', clip: '0:03' },
  { label: 'Price paid', value: '' },
]
const FLAG = 9 // "yes, full ration" contradicts "5 kg short"
const CHECK = 10 // a faked interview slides in
const LAST = 11 // ...and gets stamped Back-check
const DUR = [700, 1300, 1700, 1300, 1700, 1300, 1700, 1300, 1900, 2000, 1000, 3200] // ms per step
const BARS = [5, 9, 14, 8, 12, 18, 11, 7, 15, 10, 6, 13, 9, 16, 8, 12, 5, 10]

export default function Landing() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="land-story">
        <Mockup />
        <Problem />
        <Steps />
        <Tools />
        <Why />
        <Audit />
      </div>
    </MotionConfig>
  )
}

function Mockup() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { amount: 0.25 })
  const still = useReducedMotion() // reduced motion: one static frame, the last one
  const [step, setStep] = useState(0)
  const at = still ? LAST : step

  useEffect(() => {
    if (still || !inView) return // the loop only runs while it can be seen
    const t = setTimeout(() => setStep((s) => (s === LAST ? 0 : s + 1)), DUR[step])
    return () => clearTimeout(t)
  }, [step, inView, still])

  const turns = TURNS.map((t, i) => ({ ...t, i }))
    .slice(0, at)
    .slice(-4)
  const filled = FIELDS.filter((f, j) => f.value && at >= 2 * j + 2).length

  return (
    <div
      ref={ref}
      className={'mock' + (still ? ' is-still' : '')}
      role="img"
      aria-label="Animated example: a Hindi conversation fills a ration form field by field, each answer keeps a voice clip, a contradiction is flagged, and a faked interview is stamped Back-check."
    >
      <div className="mock-talk">
        <ol className="mock-bubbles">
          <AnimatePresence initial={false} mode="popLayout">
            {turns.map((t) => (
              <motion.li
                key={t.i}
                layout
                className={'bubble bubble-' + t.who}
                initial={{ opacity: 0, y: 16, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, transition: { duration: 0.2 } }}
                transition={{ duration: 0.5, ease: EASE }}
              >
                <span className="bubble-who">{t.who === 'q' ? 'Interviewer' : 'Respondent'}</span>
                <span className="bubble-text" lang={t.lang}>
                  {t.text}
                </span>
                <span className="bubble-en">{t.en}</span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
        <div className="mock-listen">
          <span className="mock-dot" />
          Listening · <span lang="hi">हिन्दी</span>
          <span className="wave">
            {BARS.map((h, i) => (
              <i key={i} style={{ height: h, animationDelay: `${(i % 6) * -0.13}s` }} />
            ))}
          </span>
        </div>
      </div>

      <div className="mock-phone">
        <div className="mock-screen">
          <div className="mock-head">
            <b>Ration check</b>
            <span>{filled} of 13</span>
          </div>
          <div className="mock-progress">
            <motion.span initial={false} animate={{ scaleX: filled / 13 }} transition={{ duration: 0.6, ease: EASE }} />
          </div>
          <ul className="mock-fields">
            {FIELDS.map((f, j) => {
              const on = !!f.value && at >= 2 * j + 2
              const flagged = j === 2 && at >= FLAG
              return (
                <li key={f.label} className={'mock-field' + (flagged ? ' is-flagged' : '')}>
                  <span className="mock-label">
                    {f.label}
                    <AnimatePresence>
                      {flagged && (
                        <motion.span className="mock-flag" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                          <Icon name="alert" size={11} />
                          Contradiction
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </span>
                  <span className="mock-value">
                    {on ? (
                      <>
                        <motion.span
                          key="v"
                          lang={f.lang}
                          initial={{ opacity: 0, y: 6, filter: 'blur(4px)' }}
                          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                          transition={{ duration: 0.45, delay: 0.5, ease: EASE }}
                        >
                          {f.value}
                        </motion.span>
                        <motion.span
                          className="clip"
                          initial={{ opacity: 0, scale: 0.6 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: 0.8, type: 'spring', stiffness: 500, damping: 26 }}
                        >
                          <Icon name="play" size={9} />
                          {f.clip}
                        </motion.span>
                      </>
                    ) : (
                      <span className="mock-empty">—</span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      <div className="mock-check-slot">
        <AnimatePresence>
          {at >= CHECK && (
            <motion.div
              className="mock-check"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.25 } }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              <b>Interview 14</b>
              <span className="mock-why">Respondent barely spoke</span>
              <span className="mock-why">13 answers in 2 min</span>
              {at >= LAST && (
                <motion.span
                  className="stamp"
                  initial={{ opacity: 0, scale: 2.2, rotate: -18 }}
                  animate={{ opacity: 1, scale: 1, rotate: -7 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 19 }}
                >
                  Back-check
                </motion.span>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

// Each section rises once as it scrolls in; a list inside staggers its rows.
const rise = {
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '0px 0px -10% 0px' },
  transition: { duration: 0.6, ease: EASE },
} as const
const row = (i: number) => ({ ...rise, transition: { duration: 0.5, ease: EASE, delay: 0.08 * i } })

function Problem() {
  const facts = [
    ['80 minutes', 'per household interview when answers are typed by hand (World Bank field trial, 1,840 households).'],
    ['121 languages', 'in India (Census 2011), but a form is written in one, so interviewers translate on the spot.'],
    ['1 in 10', 'interviewers faked interviews in South Africa’s national panel survey (World Bank, 2014).'],
    ['About 20%', 'of the ration value owed to Jharkhand families never reached them (India Policy Forum, 2021).'],
  ]
  return (
    <section className="land-sec" aria-labelledby="sec-problem">
      <motion.h2 id="sec-problem" {...rise}>
        Field surveys still run on typing, translating and trust.
      </motion.h2>
      <motion.p className="land-sub" {...rise}>
        For interviewers at survey agencies, NGOs, research projects and government programmes: ration checks, ASHA and anganwadi visits, the census.
      </motion.p>
      <ul className="facts">
        {facts.map(([n, text], i) => (
          <motion.li key={n} {...row(i)}>
            <b>{n}</b> {text}
          </motion.li>
        ))}
      </ul>
    </section>
  )
}

function Steps() {
  const steps = [
    ['Talk', 'Speak with the respondent in any Indian language or Hinglish. The app can read each question aloud.'],
    ['It fills live', 'Answers land in the form as you talk. Unsure ones (“pata nahi, shayad”) stay blank and get asked again.'],
    ['Voice is the proof', 'Every answer keeps the respondent’s voice clip and exact words. A value that quotes nothing said is dropped.'],
    ['Back-check', 'Interviews that look faked get flagged: the respondent barely spoke, answers came from the interviewer, too fast, typed with no clip.'],
  ]
  return (
    <section className="land-sec" aria-labelledby="sec-how">
      <motion.h2 id="sec-how" {...rise}>
        One conversation, four things happen.
      </motion.h2>
      <ol className="steps">
        {steps.map(([title, text], i) => (
          <motion.li key={title} {...row(i + 1)}>
            <span className="steps-n" aria-hidden>
              {i + 1}
            </span>
            <h3>{title}</h3>
            <p>{text}</p>
          </motion.li>
        ))}
      </ol>
    </section>
  )
}

function Tools() {
  const out = ['CSV for Excel and Google Sheets, Indian scripts intact', 'JSON', 'ZIP with one audio clip per answer', 'Share links, sent on WhatsApp']
  const ai = ['Sarvam', 'ElevenLabs', 'Gemini', 'Groq', 'Claude']
  return (
    <section className="land-sec" aria-labelledby="sec-tools">
      <motion.h2 id="sec-tools" {...rise}>
        Works with the tools you already use.
      </motion.h2>
      <motion.p className="land-sub" {...rise}>
        Exports open in Excel, Google Sheets, Power BI or any survey system. Speech and form filling run on the providers below, each with a backup.
      </motion.p>
      <div className="tools">
        <h3>Data out</h3>
        <ul className="chips">
          {out.map((t, i) => (
            <motion.li key={t} {...row(i)}>
              {t}
            </motion.li>
          ))}
        </ul>
        <h3>Speech and AI</h3>
        <ul className="chips">
          {ai.map((t, i) => (
            <motion.li key={t} {...row(i)}>
              {t}
            </motion.li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function Why() {
  const why = [
    ['19 of 22', 'sentences with numbers came back with every number right, on real human voices (Sarvam on Google FLEURS clips).'],
    ['15 Indian languages + Hinglish', 'Interview in the respondent’s language; the app can read each question aloud in it.'],
    ['Any Android phone', 'It’s a website: Chrome and a mic. An earphone mic helps in noisy places.'],
    ['₹1.60 a minute', 'About ₹16 for a 10-minute interview.'],
    ['Offline recording', 'Coming: record with no signal, sync later.'],
  ]
  return (
    <section className="land-sec" aria-labelledby="sec-why">
      <motion.h2 id="sec-why" {...rise}>
        Why it will work in the field.
      </motion.h2>
      <dl className="why">
        {why.map(([term, text], i) => (
          <motion.div key={term} {...row(i)}>
            <dt>{term}</dt>
            <dd>{text}</dd>
          </motion.div>
        ))}
      </dl>
    </section>
  )
}

function Audit() {
  const items = [
    ['shield', 'API keys never leave the server'],
    ['swap', 'Every AI chain falls back to a path with no AI'],
    ['chat', 'An answer must quote words actually said'],
    ['hash', 'Rate limits per user and IP'],
  ] as const
  return (
    <motion.section className="land-audit" aria-labelledby="sec-audit" {...rise}>
      <h2 id="sec-audit">Built to be audited</h2>
      <ul>
        {items.map(([icon, text]) => (
          <li key={text}>
            <Icon name={icon} size={18} />
            {text}
          </li>
        ))}
      </ul>
    </motion.section>
  )
}
