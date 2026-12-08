import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../src/pwa', () => ({ tripActive: () => false }))

const { pickItem, showSnackbar, dismiss, queued, activate, autoDismiss } = await import('../src/ui/Snackbar')

const base = { message: 'm', actionLabel: 'a', onAction: () => {} }

beforeEach(() => {
  vi.useFakeTimers()
  queued().forEach((i) => dismiss(i.id))
})
afterEach(() => vi.useRealTimers())

describe('pickItem', () => {
  it('shows timed items before sticky ones', () => {
    showSnackbar({ ...base, message: 'update', sticky: true })
    showSnackbar({ ...base, message: 'undo' })
    expect(pickItem(queued(), false)?.message).toBe('undo')
  })

  it('shows a sticky item outside a trip', () => {
    showSnackbar({ ...base, message: 'update', sticky: true })
    expect(pickItem(queued(), false)?.message).toBe('update')
  })

  it('hides sticky items during a trip but not timed ones', () => {
    showSnackbar({ ...base, message: 'update', sticky: true })
    expect(pickItem(queued(), true)).toBeUndefined()
    showSnackbar({ ...base, message: 'undo' })
    expect(pickItem(queued(), true)?.message).toBe('undo')
  })

  it('queues a message only once while it is waiting', () => {
    showSnackbar({ ...base, message: 'pins full' })
    showSnackbar({ ...base, message: 'pins full' })
    showSnackbar({ ...base, message: 'update', sticky: true })
    showSnackbar({ ...base, message: 'update', sticky: true })
    expect(queued().map((i) => i.message)).toEqual(['pins full', 'update'])
    dismiss(queued()[0].id)
    showSnackbar({ ...base, message: 'pins full' })
    expect(queued().map((i) => i.message)).toEqual(['update', 'pins full'])
  })

  it('drops an item once dismissed', () => {
    showSnackbar(base)
    dismiss(queued()[0].id)
    expect(pickItem(queued(), false)).toBeUndefined()
  })
})

describe('timing and action', () => {
  it('auto-dismisses a timed item after 8 s', () => {
    showSnackbar(base)
    autoDismiss(queued()[0].id)
    vi.advanceTimersByTime(7999)
    expect(queued()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(queued()).toHaveLength(0)
  })

  it('keeps the sticky update hidden behind Undo, then shows it after Undo expires', () => {
    showSnackbar({ ...base, message: 'update', sticky: true })
    showSnackbar({ ...base, message: 'undo' })
    const undo = pickItem(queued(), false)!
    expect(undo.message).toBe('undo')
    autoDismiss(undo.id)
    vi.advanceTimersByTime(8000)
    expect(pickItem(queued(), false)?.message).toBe('update')
  })

  it('dismisses the item before running its action', () => {
    let seen = -1
    showSnackbar({ ...base, onAction: () => (seen = queued().length) })
    activate(queued()[0])
    expect(seen).toBe(0)
  })
})
