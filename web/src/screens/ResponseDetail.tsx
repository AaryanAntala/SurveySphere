import { Header, useTitle } from '../components/Header'

// Placeholder: Kanav builds this in #63 (docs/V2.md §6).
export function ResponseDetail({ formId, sessionId }: { formId: string; sessionId: string }) {
  useTitle('Response')
  return (
    <>
      <Header backTo={`/forms/${formId}/responses`} title="Response" />
      <main className="page" data-session={sessionId} />
    </>
  )
}
