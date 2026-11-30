// "The app asks" with a simulated respondent: the mic is a WebAudio stream, and each answer is played
// into it only after the app has finished asking (when the UI says it's listening), like a real person.
const { chromium } = require(process.env.PLAYWRIGHT ?? 'playwright')
const fs = require('fs')
const path = require('path')
const D = __dirname
const lang = process.argv[2]
const answers = [`${lang}_0.mp3`, `${lang}_hes.webm`, `${lang}_3.mp3`, `${lang}_4.mp3`].map((f) => {
  const b = fs.readFileSync(path.join(D, f))
  return `data:${f.endsWith('webm') ? 'audio/webm' : 'audio/mpeg'};base64,${b.toString('base64')}`
})
;(async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })
  const p = await b.newPage()
  await p.addInitScript(() => {
    const ctx = new AudioContext()
    const dest = ctx.createMediaStreamDestination()
    window.__say = async (url) => {
      await ctx.resume()
      const buf = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.connect(dest)
      src.start()
      return buf.duration
    }
    navigator.mediaDevices.getUserMedia = async () => dest.stream
  })
  const t0 = Date.now()
  const T = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5) + 's'
  const tts = []
  p.on('request', (r) => {
    if (r.url().endsWith('/api/tts')) tts.push(JSON.parse(r.postData()).text)
  })
  p.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  await p.goto('http://localhost:3000/login')
  const sid = await p.evaluate(async ([lang, user, pass]) => {
    const j = (m, u, b) => fetch(u, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }).then((r) => r.json())
    await j('POST', '/api/auth/login', { username: user, password: pass })
    const f = (await j('GET', '/api/forms')).find((x) => Object.values(x.title)[0] === 'Village health check')
    return (await j('POST', '/api/sessions', { formId: f.id, language: lang, consent: true, interviewer: 'Aaryan' })).id
  }, [lang, process.env.SURVEY_USER, process.env.SURVEY_PASS])
  await p.goto(`http://localhost:3000/interview/${sid}?ask=app&fill=live`)
  let next = 0
  let lastQ = ''
  const end = Date.now() + 120000
  while (Date.now() < end && !p.url().includes('/done')) {
    const st = await p.$eval('.asking', (e) => ({ phase: e.dataset.phase, q: e.querySelector('.asking-q')?.innerText })).catch(() => null)
    if (await p.$('.finish-panel')) break
    if (st && st.q !== lastQ) {
      console.log(`${T()} asks: ${st.q} (${st.phase})`)
      lastQ = st.q
    }
    if (st?.phase === 'listening' && next < answers.length && st.q === lastQ && !st.answered) {
      await p.waitForTimeout(700) // a person takes a moment
      const dur = await p.evaluate((u) => window.__say(u), answers[next])
      console.log(`${T()}   respondent answers #${next} (${dur.toFixed(1)}s)`)
      next++
      await p.waitForTimeout(dur * 1000 + 200)
      // wait until the app moves on (or 20 s)
      const q = lastQ
      for (let i = 0; i < 80; i++) {
        const now = await p.$eval('.asking .asking-q', (e) => e.innerText).catch(() => null)
        if (now !== q || (await p.$('.finish-panel'))) break
        await p.waitForTimeout(250)
      }
      continue
    }
    await p.waitForTimeout(200)
  }
  const s = await p.evaluate(async (sid) => (await fetch(`/api/sessions/${sid}`)).json(), sid)
  console.log(`${T()} end. Spoken by app (${tts.length}):`)
  for (const t of tts) console.log('   🔊', t.slice(0, 110))
  console.log('ANSWERS', JSON.stringify(Object.values(s.answers).map((a) => [a.questionId.slice(0, 7), a.value])))
  await b.close()
})()
