import { randomUUID } from 'node:crypto'

// Forms (docs/V2.md §1). Every new account starts with its own copy of the sample health form, so the
// dashboard isn't empty and the sample can be edited without touching the shared demo survey.

export const SAMPLE_FORM_ID = 'health_household_v1'

export function sampleCopy(sample: any, ownerId: string) {
  const now = new Date().toISOString()
  return {
    ...structuredClone(sample),
    id: randomUUID(),
    language: sample.language ?? 'en',
    version: 1,
    ownerId,
    createdAt: now,
    updatedAt: now,
  }
}
