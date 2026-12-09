import en from './en.json'

export type Lang = 'en' | 'kn' | 'hi'
export const LANG_KEY = 'mb:v1:lang'
const dicts: Record<Lang, Record<string, string>> = { en, kn: {}, hi: {} }
const chunks = { kn: () => import('./kn.json'), hi: () => import('./hi.json') }

function detect(): Lang {
  try {
    const s = localStorage.getItem(LANG_KEY)
    if (s === 'en' || s === 'kn' || s === 'hi') return s
  } catch {
    /* storage blocked */
  }
  const n = (typeof navigator !== 'undefined' && navigator.language) || ''
  return n.startsWith('kn') ? 'kn' : n.startsWith('hi') ? 'hi' : 'en'
}

let lang: Lang = detect()

export const getLang = (): Lang => lang

/** Loads a language's strings from its own precached chunk, kept out of the shell; English is always loaded. */
export async function loadLang(l: Lang): Promise<void> {
  if (l !== 'en') Object.assign(dicts[l], (await chunks[l]()).default)
}

export function setLang(l: Lang): void {
  lang = l
  try {
    localStorage.setItem(LANG_KEY, l)
  } catch {
    /* storage blocked or full */
  }
}

/** Adds the strings a lazily loaded screen brings with it, so they stay out of the shell. */
export function addStrings(more: Record<Lang, Record<string, string>>): void {
  for (const l of Object.keys(dicts) as Lang[]) Object.assign(dicts[l], more[l])
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const s = dicts[lang][key] ?? dicts.en[key] ?? key
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s
}
