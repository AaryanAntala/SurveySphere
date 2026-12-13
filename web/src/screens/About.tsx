import { Header, useTitle } from '../components/Header'
import { Icon, type IconName } from '../components/Icon'
import { useAuth } from '../lib/auth'
import { Link } from '../lib/router'

// About & Help, built to be narrated: the idea in one picture, why today's tools stop short, what the
// voice features do (each shown, not described), how it compares, who it's for, and short answers.

// Measured on 30 Nov 2026 (eval/voice and the app-asks runs): Sarvam speech-to-text took 0.2–0.45 s per
// answer, the next question started ~2 s after an answer ended, and one Claude call filled a whole form in ~2 s.
const PROOF = [
  { n: '0.3 s', l: 'to turn a spoken answer into text, in Indian languages' },
  { n: '2 s', l: 'after an answer ends, the next question is already being asked' },
  { n: '2 s', l: 'to fill the whole form from a finished interview, in one pass' },
  { n: '24/24', l: 'spoken answers filled right, in 11 languages and Hinglish' },
]

const TODAY: { kind: string; who: string; good: string; stops: string }[] = [
  {
    kind: 'Typed field-survey apps',
    who: 'KoboToolbox · ODK · SurveyCTO · CommCare · Survey Solutions',
    good: 'Proven at scale: KoboToolbox alone has 700,000+ users in 32,000+ organisations and collected 291 million surveys in 2025.',
    stops: 'The interviewer types every answer while talking, and translates in their head.',
  },
  {
    kind: 'AI interview platforms',
    who: 'Outset · Listen Labs',
    good: 'An AI moderator runs voice interviews and summarises them, for online consumer research.',
    stops: 'They replace the interviewer, online, on the respondent’s own device. Not a doorstep visit in Tamil.',
  },
  {
    kind: 'Transcription tools',
    who: 'Any speech-to-text app',
    good: 'Turn a recording into text.',
    stops: 'Text is not data: someone still reads it, translates it and copies answers into the form.',
  },
]

const COMPARE: { row: string; us: string; typed: string; ai: string }[] = [
  { row: 'Interviewer keeps eye contact', us: 'Nothing to type', typed: 'Types during the talk', ai: 'No interviewer' },
  { row: 'In person, at the doorstep', us: 'Yes', typed: 'Yes', ai: 'Online only' },
  { row: 'Any language in, your form’s language out', us: 'Translated and coded', typed: 'Interviewer translates', ai: 'Many languages, online' },
  { row: 'App can ask in the respondent’s language', us: 'Spoken aloud', typed: 'No', ai: 'Yes, remotely' },
  { row: 'Proof for each answer', us: 'Words + audio clip', typed: 'Whole-interview audio, if enabled', ai: 'Recording + summary' },
  { row: 'Build a form by speaking', us: 'Yes', typed: 'No', ai: 'AI drafts the study' },
]

const STEPS = [
  { title: 'Pick a form', body: 'A template, your own, or described out loud.' },
  { title: 'Choose their language', body: 'Read consent aloud in it with one tap.' },
  { title: 'Talk, or let the app ask', body: 'No typing. Nothing interrupts.' },
  { title: 'Check and export', body: 'Missed questions, transcript, CSV + audio.' },
]

const WHO: { icon: IconName; who: string; use: string }[] = [
  { icon: 'shield', who: 'Government health programmes', use: 'ASHA visits and household health surveys in the family’s language.' },
  { icon: 'globe', who: 'NGOs and social audits', use: 'Ration and welfare checks, with audio as evidence.' },
  { icon: 'chat', who: 'Hospitals and clinics', use: 'Patient intake and follow-ups without typing through the talk.' },
  { icon: 'list', who: 'Schools and colleges', use: 'Parent and student surveys in the languages spoken at home.' },
  { icon: 'pencil', who: 'PhD and research scholars', use: 'Consented interviews, transcript and codebook-ready export.' },
  { icon: 'chart', who: 'Market and social research', use: 'One form across states and languages, comparable data.' },
]

const FAQ: { q: string; a: string }[] = [
  { q: 'How do I run my first interview?', a: 'On Forms, pick a template or tap New form. Press Interview, choose the respondent’s language, tick consent and tap the microphone. Talk normally; press Finish when done.' },
  { q: 'Does the respondent need a phone or an app?', a: 'No. Only the interviewer uses SurveySphere, on a phone or laptop with a browser.' },
  { q: 'What if the app hears something wrong?', a: 'Tap any answer to change it. Unsure answers are marked, and every value shows the words and audio it came from.' },
  { q: 'Where is the audio kept?', a: 'With the interview, visible only to your account. Deleting a response (consent withdrawn) removes its answers and every recording.' },
  { q: 'Which languages work?', a: 'Speech is understood in 100+ languages. Questions are spoken natively in the major Indian languages and English, and in 70+ others.' },
  { q: 'Does it need the internet?', a: 'Yes, for speech and understanding answers. Weak connections are fine: failed answers are retried and nothing recorded is lost.' },
]

export function About() {
  useTitle('About & Help')
  const auth = useAuth()
  const signedIn = auth.status === 'in' && auth.user.id !== 'guest'
  return (
    <>
      <Header />
      <main className="page about2">
        {/* 1 · The idea in one picture */}
        <section className="hero2">
          <div className="hero2-copy">
            <h1>Talk with the respondent. The form fills itself.</h1>
            <p>
              For in-person surveys across India. The interviewer just talks, in any language. SurveySphere fills the form in your language, keeps the respondent’s own voice as
              proof for every answer, and tells you what was missed before you leave.
            </p>
            <div className="ab-cta">
              <Link to="/demo" className="btn btn-primary">
                <Icon name="play" size={14} />
                Watch a demo interview
              </Link>
              <Link to={signedIn ? '/forms/new' : '/signup'} className="btn btn-quiet">
                {signedIn ? 'Build a form' : 'Create an account'}
              </Link>
            </div>
            <dl className="proof">
              {PROOF.map((p) => (
                <div key={p.l}>
                  <dt className="num">{p.n}</dt>
                  <dd>{p.l}</dd>
                </div>
              ))}
            </dl>
          </div>

          <figure className="scene" aria-label="Example: a question in English, an answer in Tamil, the form filled in English with the answer’s audio">
            <div className="scene-talk">
              <div className="sb sb-q">
                <span>Interviewer · English</span>
                How many people live in your house?
              </div>
              <div className="sb sb-a">
                <span>Respondent · Tamil</span>
                <b lang="ta">எங்கள் வீட்டில் ஆறு பேர் இருக்கிறோம்.</b>
                <i className="sb-wave" aria-hidden>
                  {Array.from({ length: 22 }, (_, i) => (
                    <em key={i} style={{ animationDelay: `${(i % 7) * 90}ms` }} />
                  ))}
                </i>
              </div>
            </div>
            <div className="scene-arrow" aria-hidden>
              <Icon name="down" size={18} />
            </div>
            <div className="scene-form">
              <div className="sf-head">
                <span>Household survey</span>
                <span className="sf-live">
                  <i /> filling
                </span>
              </div>
              <div className="sf-row sf-filled">
                <span className="sf-n">
                  <Icon name="check" size={12} />
                </span>
                <span className="sf-q">People in the household</span>
                <span className="sf-v num">6</span>
                <span className="sf-ev">
                  <span className="sf-play">
                    <Icon name="play" size={10} />
                  </span>
                  <q lang="ta">ஆறு பேர்</q> · her voice, 1.2 s
                </span>
              </div>
              <div className="sf-row">
                <span className="sf-n">2</span>
                <span className="sf-q">Ration card</span>
                <span className="sf-v muted">—</span>
              </div>
              <div className="sf-row">
                <span className="sf-n">3</span>
                <span className="sf-q">Last doctor visit</span>
                <span className="sf-v muted">—</span>
              </div>
            </div>
          </figure>
        </section>

        {/* 2 · Why today's tools stop short */}
        <section className="ab2-section">
          <div className="ab2-head">
            <h2>What people use today, and where it stops</h2>
            <p>Field surveys in India are collected on laptops and phones by interviewers who type. NFHS-5 alone ran 1,061 field teams.</p>
          </div>
          <div className="today">
            {TODAY.map((t) => (
              <article key={t.kind}>
                <h3>{t.kind}</h3>
                <p className="today-who">{t.who}</p>
                <p>
                  <b>Great at</b> {t.good}
                </p>
                <p className="today-stop">
                  <b>Stops short</b> {t.stops}
                </p>
              </article>
            ))}
            <article className="today-us">
              <h3>SurveySphere</h3>
              <p className="today-who">The gap in between</p>
              <p>In person, like typed apps. Voice-first, like AI interviews. But the interviewer stays, the respondent speaks any language, and every answer is data with proof.</p>
            </article>
          </div>
        </section>

        {/* 3 · The voice features, each shown */}
        <section className="ab2-section">
          <div className="ab2-head">
            <h2>Built around the voice</h2>
            <p>Everything the interviewer used to type, translate or remember, done by listening.</p>
          </div>
          <div className="bento">
            <article className="bx bx-wide">
              <div className="bx-copy">
                <h3>Asks in the respondent’s language</h3>
                <p>If they don’t understand the interviewer, the app introduces itself, then reads each question in their language with a native voice, and moves on when they’ve answered.</p>
              </div>
              <div className="bx-vis langs">
                {[['hi', 'हिन्दी'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['pa', 'ਪੰਜਾਬੀ'], ['bn', 'বাংলা'], ['mr', 'मराठी'], ['gu', 'ગુજરાતી'], ['kn', 'ಕನ್ನಡ'], ['ml', 'മലയാളം'], ['or', 'ଓଡ଼ିଆ']].map(([code, l], i) => (
                  <span key={code} lang={code} data-on={i === 1}>
                    {i === 1 && <Icon name="speaker" size={14} />}
                    {l}
                  </span>
                ))}
              </div>
            </article>
            <article className="bx">
              <h3>Any language in, your language out</h3>
              <div className="bx-vis xform">
                <p lang="hi">“हाँ जी, ration card है”</p>
                <Icon name="down" size={16} />
                <p>
                  Ration card: <b>Yes</b>
                </p>
              </div>
              <p>Hinglish, Tamil, a mix: each sentence is understood in its own language and saved in your form’s.</p>
            </article>
            <article className="bx">
              <h3>Proof for every answer</h3>
              <div className="bx-vis plays">
                {[
                  ['Name', 'Lakshmi'],
                  ['People', '6'],
                  ['Ration card', 'Yes'],
                ].map(([k, v]) => (
                  <p key={k}>
                    <span className="sf-play">
                      <Icon name="play" size={10} />
                    </span>
                    {k}
                    <b>{v}</b>
                  </p>
                ))}
              </div>
              <p>Each value keeps the respondent’s exact words and the clip of them saying it.</p>
            </article>
            <article className="bx">
              <h3>The conversation, afterwards</h3>
              <div className="bx-vis mini-t">
                <p className="mt-q">Do you have a ration card?</p>
                <p className="mt-a" lang="ta">
                  ஆம், இருக்கிறது.
                </p>
                <p className="mt-q">When did you last see a doctor?</p>
              </div>
              <p>The full recording becomes a transcript: who said what, every moment playable.</p>
            </article>
            <article className="bx">
              <h3>Nothing slips through</h3>
              <div className="bx-vis checks2">
                <p>
                  <Icon name="alert" size={14} /> Not asked: last doctor visit
                </p>
                <p>
                  <Icon name="alert" size={14} /> 6 people, but 7 children?
                </p>
              </div>
              <p>No interruptions while you talk. At Finish, it says what was missed or doesn’t add up.</p>
            </article>
            <article className="bx bx-wide bx-dark">
              <div className="bx-copy">
                <h3>Build a form by speaking</h3>
                <p>“Ask the name, age, how many children, and if they have a ration card.” The app drafts the questions with the right answer types. Or start from a template.</p>
              </div>
              <div className="bx-vis drafted">
                {[
                  ['pencil', 'Name', 'Short answer'],
                  ['hash', 'Age', 'Number'],
                  ['hash', 'Children', 'Number'],
                  ['check', 'Ration card', 'Yes / No'],
                ].map(([icon, q, t]) => (
                  <p key={q}>
                    <Icon name={icon as IconName} size={14} />
                    {q}
                    <span>{t}</span>
                  </p>
                ))}
              </div>
            </article>
          </div>
        </section>

        {/* 4 · How it works + how it compares, side by side */}
        <section className="ab2-section ab2-split">
          <div>
            <div className="ab2-head">
              <h2>An interview in four steps</h2>
            </div>
            <ol className="steps2">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="num">{i + 1}</span>
                  <div>
                    <h3>{s.title}</h3>
                    <p>{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <div className="ab2-head">
              <h2>Side by side</h2>
            </div>
            <div className="ab-table-wrap" role="region" aria-label="SurveySphere compared with typed apps and AI interviews" tabIndex={0}>
              <table className="ab-table cmp2">
                <thead>
                  <tr>
                    <th>
                      <span className="sr-only">Feature</span>
                    </th>
                    <th className="ab-us">SurveySphere</th>
                    <th>Typed apps</th>
                    <th>AI interviews</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARE.map((c) => (
                    <tr key={c.row}>
                      <th scope="row">{c.row}</th>
                      <td className="ab-us">{c.us}</td>
                      <td>{c.typed}</td>
                      <td>{c.ai}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* 5 · Who it's for */}
        <section className="ab2-section">
          <div className="ab2-head">
            <h2>Who it’s for</h2>
            <p>Anyone who asks people questions in person and needs data they can trust.</p>
          </div>
          <ul className="who2">
            {WHO.map((w) => (
              <li key={w.who}>
                <span className="ab-icon" aria-hidden>
                  <Icon name={w.icon} size={18} />
                </span>
                <div>
                  <h3>{w.who}</h3>
                  <p>{w.use}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* 6 · Help */}
        <section className="ab2-section">
          <div className="ab2-head">
            <h2>Help</h2>
          </div>
          <div className="ab-faq faq2">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>
                  {f.q}
                  <Icon name="down" size={16} />
                </summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
          <p className="ab2-src">
            Figures on other tools are from their public material: KoboToolbox (2025 highlights; ITU WSIS listing), vendor pricing pages, and NFHS-5 fieldwork reports (IIPS). Our accuracy
            figures are from our own tests with synthetic voices.
          </p>
        </section>

        <section className="ab-end">
          <h2>See it for yourself.</h2>
          <div className="ab-cta">
            <Link to="/demo" className="btn btn-primary">
              <Icon name="play" size={14} />
              Watch the demo
            </Link>
            <Link to={signedIn ? '/' : '/signup'} className="btn btn-quiet">
              {signedIn ? 'Go to your forms' : 'Create an account'}
            </Link>
          </div>
        </section>
      </main>
    </>
  )
}
