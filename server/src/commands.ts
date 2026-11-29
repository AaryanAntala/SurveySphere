import type { Command, Session } from './types.js'

// Short interviewer commands are matched in plain code, so they are instant and work with no keys.
// Only a whole utterance counts ("agla sawaal"), never a word inside an answer ("haan, agla saal bhi").
// "haan" means confirm only on the Review screen; during the interview it is an answer.

const PHRASES: Record<Command, string[]> = {
  next: ['agla sawaal', 'agla sawal', 'agla question', 'agla', 'next', 'next question', 'aage badho', 'aage chalo', 'aage', 'अगला सवाल', 'अगला', 'आगे'],
  finish: ['khatam karo', 'khatam', 'khatm karo', 'bas', 'bas itna hi', 'interview khatam', 'finish', 'done', 'end interview', 'ख़त्म करो', 'खत्म करो', 'खत्म', 'बस'],
  undo: ['undo', 'wapas', 'wapas karo', 'galat ho gaya', 'galat', 'pichla hatao', 'cancel', 'वापस', 'गलत हो गया', 'ग़लत'],
  confirm: ['haan', 'han', 'ha', 'haa', 'haan ji', 'ji haan', 'ji', 'sahi hai', 'sab sahi hai', 'theek hai', 'thik hai', 'ok', 'okay', 'yes', 'confirm', 'हाँ', 'हां', 'हाँ जी', 'जी हाँ', 'सही है', 'ठीक है'],
}

const FILLERS = /\b(please|plz|ji|na|bhai|madam|sir|toh|to)\b/g

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[़]/g, '') // nukta: ख़ = ख
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const LOOKUP = new Map<string, Command>()
for (const [cmd, list] of Object.entries(PHRASES) as [Command, string[]][]) for (const p of list) LOOKUP.set(clean(p), cmd)

// One phrase, or two phrases of the same command said together ("bas, khatam karo", "haan, sahi hai").
function match(t: string): Command | null {
  const one = LOOKUP.get(t)
  if (one) return one
  const w = t.split(' ')
  for (let i = 1; i < w.length; i++) {
    const a = LOOKUP.get(w.slice(0, i).join(' '))
    if (a && a === LOOKUP.get(w.slice(i).join(' '))) return a
  }
  return null
}

export function detectCommand(transcript: string, status: Session['status']): Command | null {
  const t = clean(transcript)
  if (!t || t.split(' ').length > 5) return null
  const cmd = match(t) ?? match(t.replace(FILLERS, ' ').replace(/\s+/g, ' ').trim())
  if (!cmd) return null
  if (cmd === 'confirm' && status !== 'review') return null
  return cmd
}
