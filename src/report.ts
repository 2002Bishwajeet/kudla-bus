// "Report a problem" (docs/SPEC.md → goal 8): a prefilled GitHub issue, or an email draft as a fallback.
// Only what identifies the data goes in: route number, stop, data version. Nothing about the person.

const NEW_ISSUE = 'https://github.com/2002Bishwajeet/kudla-bus/issues/new'
/** Empty until the project has a public inbox; the mail app then asks who to send the draft to. */
const EMAIL = ''

export interface ReportContext {
  route?: string
  stop?: string
  version: string
}

function draft({ route, stop, version }: ReportContext): { title: string; body: string } {
  const subject = [route && `route ${route}`, stop && `stop ${stop}`].filter(Boolean).join(', ')
  return {
    title: subject ? `Data problem: ${subject}` : 'Data problem',
    body:
      [route && `Route: ${route}`, stop && `Stop: ${stop}`, `Data version: ${version}`].filter(Boolean).join('\n') +
      '\n\nWhat is wrong, and what is right?\n',
  }
}

const enc = encodeURIComponent

export function reportUrl(c: ReportContext): string {
  const { title, body } = draft(c)
  return `${NEW_ISSUE}?labels=data&title=${enc(title)}&body=${enc(body)}`
}

export function reportMailto(c: ReportContext): string {
  const { title, body } = draft(c)
  return `mailto:${EMAIL}?subject=${enc(title)}&body=${enc(body)}`
}
