// For each language: translate the form's questions (/api/forms/:id/translate), speak them (/api/tts),
// then have Scribe say which language it hears. Catches wrong-language translation or voice.
const B = (process.env.BASE ?? 'http://localhost:3000') + '/api'
let cookie = ''
const j = async (m, u, b) => { const r = await fetch(B + u, { method: m, headers: { 'content-type': 'application/json', cookie }, body: b && JSON.stringify(b) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return r }
await j('POST', '/auth/login', { username: process.env.SURVEY_USER, password: process.env.SURVEY_PASS })
const forms = await (await j('GET', '/forms')).json()
const f = forms.find((x) => Object.values(x.title)[0] === (process.env.FORM ?? 'Village health check'))
const ISO3 = { hin: 'hi', tam: 'ta', tel: 'te', pan: 'pa', ben: 'bn', mar: 'mr', guj: 'gu', kan: 'kn', mal: 'ml', eng: 'en', ori: 'or', urd: 'ur' }
for (const lang of (process.argv[2] || 'hi,ta,te,pa,bn,mr,gu,kn,ml,or').split(',')) {
  const tr = await (await j('POST', `/forms/${f.id}/translate`, { language: lang })).json()
  const q = Object.values(tr.questions ?? {})[1]?.label ?? '(no translation)'
  const t0 = Date.now()
  const audio = await j('POST', '/tts', { text: q, language: lang })
  const ms = Date.now() - t0
  const fd = new FormData(); fd.append('file', new Blob([await audio.arrayBuffer()], { type: 'audio/mpeg' }), 'q.mp3'); fd.append('model_id', 'scribe_v3')
  const s = await (await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY }, body: fd })).json()
  const heard = ISO3[s.language_code] ?? s.language_code
  console.log(`${heard === lang ? 'OK ' : 'BAD'} ${lang}  tts ${audio.status} ${ms}ms  text: ${q}  | heard[${heard}]: ${s.text}`)
}
