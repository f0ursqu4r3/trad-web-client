import assert from 'node:assert/strict'
import test from 'node:test'
import {
  HYPERLIQUID_AGENT_EXPIRY_WARNING_MS,
  HYPERLIQUID_AGENT_NEW_RISK_MARGIN_MS,
  HYPERLIQUID_AGENT_PROMPT_MS,
  agentExpiryNotice,
  agentExpiryNotices,
  agentExpiryPromptNotices,
  agentPromptLaterMs,
  formatRemaining,
  hyperliquidAgentExpiryState,
  readPromptLater,
  writePromptLater,
} from '../../agentExpiry.ts'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const NOW = 1_800_000_000_000
const at = (ms: number) => `T${ms}`

test('agent expiry states: warn from 14 days, prompt from 3, new risk refused from 1', () => {
  assert.equal(HYPERLIQUID_AGENT_EXPIRY_WARNING_MS, 14 * DAY)
  assert.equal(HYPERLIQUID_AGENT_PROMPT_MS, 3 * DAY)
  assert.equal(HYPERLIQUID_AGENT_NEW_RISK_MARGIN_MS, DAY)
  assert.equal(hyperliquidAgentExpiryState(null, NOW), 'unbounded')
  assert.equal(hyperliquidAgentExpiryState(undefined, NOW), 'unbounded')
  assert.equal(hyperliquidAgentExpiryState(NOW + 14 * DAY + 1, NOW), 'valid')
  assert.equal(hyperliquidAgentExpiryState(NOW + 14 * DAY, NOW), 'expiring_soon')
  assert.equal(hyperliquidAgentExpiryState(NOW + DAY + 1, NOW), 'expiring_soon')
  assert.equal(hyperliquidAgentExpiryState(NOW + DAY, NOW), 'new_risk_blocked')
  assert.equal(hyperliquidAgentExpiryState(NOW + 1, NOW), 'new_risk_blocked')
  assert.equal(hyperliquidAgentExpiryState(NOW, NOW), 'expired')
})

const account = (id: string, validUntil: number | null, exchange = 'hyperliquid') => ({
  id,
  label: `Acct ${id}`,
  exchange,
  exchange_metadata: { agent_valid_until_ms: validUntil },
})

test('agent expiry notices warn from 14 days and say what stops working', () => {
  assert.equal(agentExpiryNotice(account('a', null), NOW, at), null)
  assert.equal(agentExpiryNotice(account('a', NOW + 15 * DAY), NOW, at), null)
  assert.equal(agentExpiryNotice(account('a', NOW + 2 * DAY, 'bybit'), NOW, at), null)
  assert.equal(agentExpiryNotice({ id: 'x', label: 'x', exchange: 'hyperliquid' }, NOW, at), null)

  const early = agentExpiryNotice(account('a', NOW + 13 * DAY), NOW, at)
  assert.equal(early?.state, 'expiring_soon')
  assert.equal(early?.prompt, false)

  const soon = agentExpiryNotice(account('a', NOW + 5 * DAY + HOUR), NOW, at)
  assert.equal(soon?.state, 'expiring_soon')
  assert.equal(soon?.severity, 'warning')
  assert.equal(soon?.prompt, false)
  assert.equal(soon?.label, 'Acct a')
  assert.equal(soon?.title, `The Hyperliquid key expires in 5 days (T${NOW + 5 * DAY + HOUR}).`)
  assert.match(soon?.detail ?? '', /New trades are refused from 24 hours before it expires/)
  assert.match(soon?.detail ?? '', /cannot place, cancel, move or close anything on this account/)
  assert.match(soon?.detail ?? '', /Only orders already resting on Hyperliquid keep working/)

  const prompting = agentExpiryNotice(account('a', NOW + 2 * DAY), NOW, at)
  assert.equal(prompting?.state, 'expiring_soon')
  assert.equal(prompting?.prompt, true)

  const blocked = agentExpiryNotice(account('b', NOW + 6 * HOUR), NOW, at)
  assert.equal(blocked?.state, 'new_risk_blocked')
  assert.equal(blocked?.severity, 'error')
  assert.equal(blocked?.prompt, true)
  assert.match(blocked?.title ?? '', /New trades are refused/)
  assert.match(blocked?.title ?? '', /expires in 6 hours/)
  assert.match(blocked?.detail ?? '', /Closes still work until then/)

  const expired = agentExpiryNotice(account('c', NOW - HOUR), NOW, at)
  assert.equal(expired?.state, 'expired')
  assert.equal(expired?.severity, 'error')
  assert.equal(expired?.prompt, true)
  assert.equal(expired?.title, 'Trading paused: Hyperliquid key expired. Renew to resume.')
  assert.match(expired?.detail ?? '', /cannot place, cancel, move or close anything/)

  const ordered = agentExpiryNotices(
    [account('a', NOW + 5 * DAY), account('b', NOW + 6 * HOUR), account('z', null)],
    NOW,
    at,
  )
  assert.deepEqual(
    ordered.map((notice) => notice.accountId),
    ['b', 'a'],
  )
})

test('the renewal prompt shows in the last 3 days and after expiry, unless put off', () => {
  const notices = agentExpiryNotices(
    [account('far', NOW + 5 * DAY), account('near', NOW + 2 * DAY), account('gone', NOW - HOUR)],
    NOW,
    at,
  )
  assert.deepEqual(
    agentExpiryPromptNotices(notices, {}, NOW).map((notice) => notice.accountId),
    ['gone', 'near'],
  )
  // "Later" lasts 4 hours before the last day, 1 hour inside it or after expiry.
  const near = notices.find((notice) => notice.accountId === 'near')!
  const gone = notices.find((notice) => notice.accountId === 'gone')!
  assert.equal(agentPromptLaterMs(near), 4 * HOUR)
  assert.equal(agentPromptLaterMs(gone), HOUR)
  assert.equal(agentPromptLaterMs({ remainingMs: 20 * HOUR }), HOUR)
  const later = { near: NOW + 4 * HOUR, gone: NOW + HOUR }
  assert.deepEqual(agentExpiryPromptNotices(notices, later, NOW + HOUR - 1), [])
  assert.deepEqual(
    agentExpiryPromptNotices(notices, later, NOW + HOUR).map((notice) => notice.accountId),
    ['gone'],
  )
})

test('"Later" survives a reload of the tab and broken storage', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
  writePromptLater(storage, { a: NOW + HOUR })
  assert.deepEqual(readPromptLater(storage), { a: NOW + HOUR })
  values.set('trad:agent-expiry-prompt-later', '["junk"]')
  assert.deepEqual(readPromptLater(storage), {})
  const broken = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('quota')
    },
  }
  assert.deepEqual(readPromptLater(broken), {})
  writePromptLater(broken, { a: 1 })
  assert.deepEqual(readPromptLater(null), {})
})

test('remaining time rounds down to whole units', () => {
  assert.equal(formatRemaining(7 * DAY), '7 days')
  assert.equal(formatRemaining(2 * DAY - 1), '1 day')
  assert.equal(formatRemaining(DAY - 1), '23 hours')
  assert.equal(formatRemaining(HOUR + 1), '1 hour')
  assert.equal(formatRemaining(59 * 60_000), '59 minutes')
  assert.equal(formatRemaining(90_000), '1 minute')
  assert.equal(formatRemaining(30_000), 'under a minute')
})
