import { Header, useTitle } from '../components/Header'

// Built in #65.
export function FormEditor({ formId }: { formId?: string }) {
  useTitle(formId ? 'Edit form' : 'New form')
  return (
    <>
      <Header backTo="/" title={formId ? 'Edit form' : 'New form'} />
      <main className="page" />
    </>
  )
}
