import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { extractRules } from './extract/rules.js'
import { checkInterview } from './integrity.js'
import { createSessions } from './sessions.js'
import { createStore } from './store/db.js'
import { loadSurveys } from './surveys.js'
import type { Answer, Form, LogEntry, Session } from './types.js'

const form: Form = {
  id: 'f',
  title: { en: 'Household' },
  language: 'hi',
  version: 1,
  consistency: [],
  questions: [
    { id: 'name', type: 'text', label: { en: 'Name' }, required: true },
    { id: 'size', type: 'int', label: { en: 'Household size' }, required: true },
    { id: 'insured', type: 'yes_no', label: { en: 'Insured' }, required: false },
    { id: 'income', type: 'choice', label: { en: 'Income' }, required: false, choices: [{ code: 'farming', label: { en: 'Farming' }, aliases: [] }] },
  ],
}

const T0 = Date.parse('2026-12-13T10:00:00Z')
type Line = [LogEntry['speaker'], string, string[]?] // speaker, words, questions this line filled
// One log line every `gap` seconds; each filled question gets a voice answer quoting that line.
function interview(lines: Line[], gap = 10): Session {
  const answers: Record<string, Answer> = {}
  const log: LogEntry[] = lines.map(([speaker, text, filled = []], i) => {
    for (const q of filled) answers[q] = { questionId: q, value: text, evidence: text, confidence: 0.9, turn: i + 1, source: 'voice', clipId: `c${i}` }
    return { id: `e${i}`, turn: i + 1, at: new Date(T0 + (i + 1) * gap * 1000).toISOString(), speaker, text, filled }
  })
  return { id: 's', surveyId: 'f', language: 'hi', status: 'confirmed', answers, prompts: [], turns: lines.length, createdAt: new Date(T0).toISOString(), log }
}

const honest: Line[] = [
  ['interviewer', 'आपका नाम क्या है?'],
  ['respondent', 'सुनीता देवी', ['name']],
  ['interviewer', 'घर में कितने लोग रहते हैं?'],
  ['respondent', 'छह लोग', ['size']],
  ['interviewer', 'क्या आपका स्वास्थ्य बीमा है?'],
  ['respondent', 'हाँ जी', ['insured']],
  ['interviewer', 'घर की कमाई कहाँ से आती है?'],
  ['respondent', 'खेती से', ['income']],
]

test('an honest interview is ok, with no reasons', () => {
  assert.deepEqual(checkInterview(form, interview(honest)), { status: 'ok', reasons: [] })
})

test('a yes/no the interviewer read out and the respondent confirmed with "haan" is not flagged', () => {
  const s = interview([
    ['respondent', 'सुनीता देवी', ['name']],
    ['respondent', 'छह लोग', ['size']],
    ['interviewer', 'तो आपके पास बीमा है?', ['insured']],
    ['respondent', 'हाँ'],
    ['interviewer', 'और कमाई खेती से है?', ['income']],
    ['respondent', 'जी हाँ, खेती'],
  ])
  assert.equal(checkInterview(form, s).status, 'ok')
})

test('signal: answers backed by the interviewer, not the respondent', () => {
  const s = interview([
    ['interviewer', 'नाम सुनीता देवी लिख लो', ['name']],
    ['interviewer', 'घर में छह लोग हैं', ['size']],
    ['respondent', 'हाँ', ['insured']],
    ['respondent', 'खेती करते हैं', ['income']],
  ])
  const r = checkInterview(form, s)
  assert.equal(r.status, 'review')
  assert.deepEqual(r.reasons.map((x) => [x.code, x.questionIds]), [['interviewer_words', ['name', 'size']]])
})

test('one answer from an interviewer line alone (a label slip) is not flagged', () => {
  const s = interview(honest.map((l, i) => (i === 3 ? (['interviewer', ...l.slice(1)] as Line) : l)))
  assert.equal(checkInterview(form, s).status, 'ok')
})

test('signal: the respondent barely spoke', () => {
  const s = interview([
    ['interviewer', 'चलिए शुरू करते हैं, मैं आपसे आपके परिवार और घर के बारे में कुछ सवाल पूछूँगा, आराम से जवाब दीजिए।'],
    ['interviewer', 'आपका पूरा नाम क्या है, और आप इस घर में कितने साल से रह रही हैं, बताइए?'],
    ['respondent', 'सुनीता', ['name']],
    ['interviewer', 'आपके घर में कुल मिलाकर कितने लोग रहते हैं, बच्चों और बुज़ुर्गों को मिलाकर?'],
    ['respondent', 'छह', ['size']],
    ['interviewer', 'क्या आपके परिवार में किसी के पास सरकारी या निजी स्वास्थ्य बीमा है, कोई भी कार्ड?'],
    ['respondent', 'हाँ', ['insured']],
  ])
  const r = checkInterview(form, s)
  assert.deepEqual(r.reasons.map((x) => x.code), ['respondent_quiet'])
  assert.match(r.reasons[0].text, /The respondent said \d+% of the words/)
})

test('lines the app read aloud do not count against the respondent', () => {
  const s = interview(honest)
  s.log = s.log!.flatMap((e) => (e.speaker === 'interviewer' ? [{ ...e, byApp: true, text: `${e.text} `.repeat(20) }] : [e]))
  assert.equal(checkInterview(form, s).status, 'ok')
})

test('the app asked: the one voice in the recording is the respondent, even when Scribe labels it the interviewer', () => {
  // Live run: 13/13 app-asked interview flagged "The respondent said 0% of the words (0 of 71)".
  const s = interview(honest.flatMap(([speaker, text, filled]) => (speaker === 'interviewer' ? [] : [['respondent', text, filled] as Line])))
  const recording = (speakerIds: string[]) => [{ clipId: 'r', status: 'ready' as const, createdAt: s.createdAt, turns: speakerIds.map((speakerId, i) => ({ speaker: 'interviewer' as const, speakerId, text: honest[2 * i + 1][1], start: i * 10, end: i * 10 + 4, questionIds: [] })) }]
  s.recordings = recording(['agent', 'agent', 'agent', 'agent'])
  assert.match(checkInterview(form, s).reasons[0]?.text ?? '', /0% of the words/, 'without app-asked lines the labels are trusted')
  s.log = s.log!.flatMap((e, i) => [{ ...e, id: `q${i}`, speaker: 'interviewer' as const, text: honest[2 * i][1], filled: [], byApp: true, questionId: e.filled[0] }, e])
  assert.deepEqual(checkInterview(form, s), { status: 'ok', reasons: [] })
  s.recordings = recording(['agent', 'customer', 'agent', 'agent']) // two voices: the labels are trusted again
  assert.deepEqual(checkInterview(form, s).reasons.map((x) => x.code), ['respondent_quiet'])
})

test('signal: too fast for the number of answers', () => {
  const r = checkInterview(form, interview(honest, 1)) // 8 lines, 1 s apart: 2 s per answer
  assert.deepEqual(r.reasons.map((x) => x.code), ['too_fast'])
  assert.match(r.reasons[0].text, /4 answers in 8 s: 2\.0 s each/)
})

test('a whole-interview recording longer than the live log counts as the duration', () => {
  const s = interview(honest, 1)
  s.recordings = [{ clipId: 'r', status: 'ready', createdAt: s.createdAt, turns: honest.map(([speaker, text], i) => ({ speaker, speakerId: speaker, text, start: i * 5, end: i * 5 + 4, questionIds: [] })) }]
  assert.equal(checkInterview(form, s).status, 'ok')
})

test('signal: most answers typed in with nothing to replay', () => {
  const s = interview(honest)
  for (const q of ['name', 'size', 'insured']) s.answers[q] = { questionId: q, value: 'x', evidence: '', confidence: 1, turn: 1, source: 'manual' }
  const r = checkInterview(form, s)
  assert.deepEqual(r.reasons.map((x) => [x.code, x.questionIds]), [['no_audio', ['name', 'size', 'insured']]])
})

// Hand relabels: each [line id, the label it had before]; the line now has the other label.
function relabelled(s: Session, edits: [string, LogEntry['speaker']][]): Session {
  s.speakerEdits = edits.map(([entryId, from], i) => ({ at: new Date(T0 + 600_000 + i * 1000).toISOString(), entryId, from, to: from === 'interviewer' ? 'respondent' : 'interviewer' }))
  return s
}

test('signal: interviewer lines relabelled as the respondent by hand (they would pass the interviewer-words check)', () => {
  const s = interview([
    ['respondent', 'नाम सुनीता देवी लिख लो', ['name']],
    ['respondent', 'घर में छह लोग हैं', ['size']],
    ['respondent', 'हाँ', ['insured']],
    ['respondent', 'खेती करते हैं', ['income']],
  ])
  const r = checkInterview(form, relabelled(s, [['e0', 'interviewer'], ['e1', 'interviewer']]))
  assert.deepEqual(r, { status: 'review', reasons: [{ code: 'relabelled', text: '2 lines were relabelled as the respondent by hand.', questionIds: ['name', 'size'] }] })
})

test('one or two lines relabelled as the interviewer are corrections; three are flagged', () => {
  assert.equal(checkInterview(form, relabelled(interview(honest), [['e0', 'respondent'], ['e2', 'respondent']])).status, 'ok')
  const r = checkInterview(form, relabelled(interview(honest), [['e0', 'respondent'], ['e2', 'respondent'], ['e4', 'respondent']]))
  assert.deepEqual(r.reasons.map((x) => [x.code, x.text]), [['relabelled', '3 lines were relabelled as the interviewer by hand.']])
})

test('a line relabelled and then put back does not count', () => {
  assert.equal(checkInterview(form, relabelled(interview(honest), [['e1', 'respondent'], ['e1', 'interviewer']])).status, 'ok')
})

test('fewer than 3 answers is not judged', () => {
  const s = interview(honest.slice(0, 4), 0.1)
  assert.equal(checkInterview(form, s).status, 'ok')
})

// The demo interview (survey/demo_script.json), played through the real pipeline with the no-key rule extractor.
const dir = mkdtempSync(path.join(tmpdir(), 'survey-bol-'))
const store = createStore(dir)
after(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

test('the demo interview comes out ok', async () => {
  const surveys = loadSurveys()
  const sessions = createSessions({
    store,
    surveys,
    extract: async (i) => ({ ...extractRules(i.survey as never, i.transcript, i.askedQuestionId), provider: 'rules' }),
  })
  const demo = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../survey/demo_script.json'), 'utf8'))
  const s = sessions.create({ surveyId: demo.surveyId, language: demo.language, consent: true })
  let asked: string | undefined
  for (const t of demo.turns) {
    await sessions.turn(s.id, { transcript: t.text, askedQuestionId: t.kind === 'answer' ? asked : undefined })
    if (t.kind === 'ask') asked = t.questionId
  }
  const { session, form } = sessions.withForm(s.id)
  assert.ok(Object.keys(session.answers).length >= 8, 'the demo fills the form')
  // The demo plays for about two minutes before its turns are posted; here they post in milliseconds.
  session.createdAt = new Date(Date.parse(session.log!.at(-1)!.at) - 120_000).toISOString()
  assert.deepEqual(checkInterview(form, session), { status: 'ok', reasons: [] })
})
