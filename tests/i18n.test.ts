import { describe, it, expect, beforeEach, vi } from 'vitest'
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
    expect(t('aboutMin', { min: 5 })).toContain('5')
    expect(t('aboutMin', { min: 5 })).not.toBe('about 5 min')
  })
  it('falls back to English, then to the key', async () => {
    const { t, setLang } = await import('../src/i18n/t')
    const hiNow = (await import('../src/i18n/hi.json')).default as Record<string, string>
    setLang('hi')
    const k = 'nav.nearby'
    delete hiNow[k]
    expect(t(k)).toBe('Nearby')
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
