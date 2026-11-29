import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { checkSurvey } from './rules/engine.js'

// Surveys are JSON contracts in /survey (see docs/ARCHITECTURE.md §3).
const SURVEY_DIR = process.env.SURVEY_DIR ?? path.resolve(import.meta.dirname, '../../survey')

export function loadSurveys(): Record<string, any> {
  const out: Record<string, any> = {}
  for (const f of readdirSync(SURVEY_DIR).filter((f) => f.endsWith('.json') && !f.startsWith('demo'))) {
    const s = JSON.parse(readFileSync(path.join(SURVEY_DIR, f), 'utf8'))
    checkSurvey(s) // a malformed showIf/consistency expression fails at startup, not mid-interview
    out[s.id] = s
  }
  return out
}
