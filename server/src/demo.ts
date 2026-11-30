import { ApiError, type Form, type User } from './types.js'

// The shared demo account (its password is shown on the login page). Anyone can log in as it, so the
// forms it starts with and their interviews can't be deleted or edited: a judge always finds them.
// Everything else works, and a duplicated form is the visitor's own to change. Off unless DEMO_USERNAME is set.

const demoName = () => process.env.DEMO_USERNAME?.trim().toLowerCase() || ''

export const isDemoUser = (user?: User) => !!user && !!demoName() && user.username.toLowerCase() === demoName()

/** The sample copy (made at signup) and the default forms are the ones the demo account starts with. */
const startsWith = (form: Form) => !!form.seed || !!form.starter

export function assertDemoCanChange(user: User | undefined, form: Form) {
  if (user && isDemoUser(user) && startsWith(form))
    throw new ApiError(403, 'demo_locked', 'Demo account: duplicate this form to change it')
}
