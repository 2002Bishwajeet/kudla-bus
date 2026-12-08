const NEW_ISSUE = 'https://github.com/2002Bishwajeet/kudla-bus/issues/new'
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

export function reportIssueHref(c: ReportContext): string {
  const { title, body } = draft(c)
  return `${NEW_ISSUE}?labels=data&title=${enc(title)}&body=${enc(body)}`
}

export function reportMailto(c: ReportContext): string {
  const { title, body } = draft(c)
  return `mailto:${EMAIL}?subject=${enc(title)}&body=${enc(body)}`
}
