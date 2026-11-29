import { api } from './api'
import type { Form, ResponseSummary } from './types'

export const STATUS: Record<ResponseSummary['status'], string> = { active: 'In progress', review: 'In review', confirmed: 'Confirmed' }

// The form, or the sample survey while the forms API (#58) isn't there yet.
export async function loadForm(id: string): Promise<Form> {
  try {
    return await api.form(id)
  } catch (e) {
    if ((e as { status?: number }).status !== 404) throw e
    return api.survey(id)
  }
}
