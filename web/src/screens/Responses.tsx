import { Header, useTitle } from '../components/Header'

// Placeholder: Kanav builds this in #63 (docs/V2.md §6).
export function Responses({ formId }: { formId: string }) {
  useTitle('Responses')
  return (
    <>
      <Header backTo="/" title="Responses" />
      <main className="page" data-form={formId}>
        <p className="page-sub">Responses for this form show here.</p>
      </main>
    </>
  )
}
