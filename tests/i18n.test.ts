import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { srcDir } from './helpers/files'
import en from '../src/i18n/en.json'
import kn from '../src/i18n/kn.json'
import hi from '../src/i18n/hi.json'
import update from '../src/i18n/update.json'
import fix from '../src/i18n/fix.json'

const keys = (o: object) => Object.keys(o).sort()

describe('i18n', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  })
  it('has identical key sets', () => {
    expect(keys(kn)).toEqual(keys(en))
    expect(keys(hi)).toEqual(keys(en))
  })
  it('has identical key sets for the lazy update-check strings', () => {
    expect(keys(update.kn)).toEqual(keys(update.en))
    expect(keys(update.hi)).toEqual(keys(update.en))
  })
  it('has identical key sets for the lazy Fix this stop strings (#244)', () => {
    expect(keys(fix.kn)).toEqual(keys(fix.en))
    expect(keys(fix.hi)).toEqual(keys(fix.en))
  })
  it('detects language from navigator', async () => {
    vi.stubGlobal('navigator', { language: 'kn-IN' })
    expect((await import('../src/i18n/t')).getLang()).toBe('kn')
    vi.resetModules()
    vi.stubGlobal('navigator', { language: 'hi' })
    expect((await import('../src/i18n/t')).getLang()).toBe('hi')
    vi.resetModules()
    vi.stubGlobal('navigator', { language: 'fr' })
    expect((await import('../src/i18n/t')).getLang()).toBe('en')
  })
  it('interpolates and persists', async () => {
    const set = vi.fn()
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: set })
    const { t, setLang } = await import('../src/i18n/t')
    setLang('en')
    expect(t('aboutMin', { min: 5 })).toBe('about 5 min')
    expect(set).toHaveBeenCalledWith('mb:v1:lang', 'en')
    setLang('kn')
    expect(t('aboutMin', { min: 5 })).toBe('about 5 min')
  })
  it('gives Kannada once its chunk has loaded', async () => {
    const { t, setLang, loadLang } = await import('../src/i18n/t')
    setLang('kn')
    await loadLang('kn')
    expect(t('nav.nearby')).toBe(kn['nav.nearby'])
    expect(t('aboutMin', { min: 5 })).toBe(kn.aboutMin.replace('{min}', '5'))
  })
  it('keeps strings a lazy screen added before the language chunk loaded', async () => {
    const { t, setLang, loadLang, addStrings } = await import('../src/i18n/t')
    addStrings({ en: { 'x.lazy': 'Lazy' }, kn: { 'x.lazy': 'ಲೇಜಿ' }, hi: { 'x.lazy': 'लेज़ी' } })
    setLang('hi')
    await loadLang('hi')
    expect(t('x.lazy')).toBe('लेज़ी')
    expect(t('nav.nearby')).toBe(hi['nav.nearby'])
  })
  it('falls back to English, then to the key', async () => {
    const { t, setLang, addStrings } = await import('../src/i18n/t')
    addStrings({ en: { 'x.enOnly': 'English only' }, kn: {}, hi: {} })
    setLang('hi')
    expect(t('x.enOnly')).toBe('English only')
    expect(t('no.such.key')).toBe('no.such.key')
  })
  it('survives storage that throws', async () => {
    const boom = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom })
    const { t, setLang } = await import('../src/i18n/t')
    expect(() => setLang('en')).not.toThrow()
    expect(t('nav.nearby')).toBe('Nearby')
  })
})

describe('the shell (#245)', () => {
  const statics = (code: string) =>
    [...code.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;]*?from\s+)?'(\.[^']+)'/gm)].map((m) => m[1])
  const resolveFrom = (file: string, spec: string) =>
    ['', '.ts', '.tsx'].map((ext) => resolve(dirname(file), spec + ext)).find((p) => existsSync(p) && /\.\w+$/.test(p))!

  function shellFiles(entry: string): Set<string> {
    const seen = new Set<string>()
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      if (/\.tsx?$/.test(file)) for (const spec of statics(readFileSync(file, 'utf8'))) visit(resolveFrom(file, spec))
    }
    visit(entry)
    return seen
  }

  it('statically reaches no Kannada or Hindi strings: those load in their own chunks', () => {
    const files = shellFiles(`${srcDir}/main.tsx`)
    expect(files.has(`${srcDir}/i18n/en.json`)).toBe(true)
    const native = [...files].filter((f) => /[ಀ-೿ऀ-ॿ]/.test(readFileSync(f, 'utf8')))
    expect(native.map((f) => f.slice(srcDir.length + 1))).toEqual([])
  })
})
