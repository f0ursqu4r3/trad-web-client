// Hyperliquid agent keys can carry an expiry (`validUntil`, stored as
// `exchange_metadata.agent_valid_until_ms`). After it the key cannot sign,
// so exits stop working too. The node refuses new risk from 24 hours before
// it. The browser warns from 14 days before, and in the last 3 days (and
// after) also blocks the terminal with a renewal prompt (backend
// docs/venue-rejections-2026-11.md decision 4). The new-risk margin mirrors
// account-contracts/src/agent_expiry.rs; the Gateway does not send it.
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
export const HYPERLIQUID_AGENT_EXPIRY_WARNING_MS = 14 * DAY_MS
export const HYPERLIQUID_AGENT_PROMPT_MS = 3 * DAY_MS
export const HYPERLIQUID_AGENT_NEW_RISK_MARGIN_MS = DAY_MS

export type AgentExpiryState =
  | 'unbounded'
  | 'valid'
  | 'expiring_soon' // inside the warning window, new trades still allowed
  | 'new_risk_blocked' // inside the margin: closes only
  | 'expired'

export function hyperliquidAgentExpiryState(
  validUntilMs: number | null | undefined,
  nowMs: number,
): AgentExpiryState {
  if (typeof validUntilMs !== 'number' || !Number.isFinite(validUntilMs)) return 'unbounded'
  const remaining = validUntilMs - nowMs
  if (remaining <= 0) return 'expired'
  if (remaining <= HYPERLIQUID_AGENT_NEW_RISK_MARGIN_MS) return 'new_risk_blocked'
  if (remaining <= HYPERLIQUID_AGENT_EXPIRY_WARNING_MS) return 'expiring_soon'
  return 'valid'
}

export interface AgentExpiryAccount {
  id: string
  label: string
  exchange: string
  exchange_metadata?: { agent_valid_until_ms?: number | null } | null
}

export interface AgentExpiryNotice {
  accountId: string
  label: string
  state: 'expiring_soon' | 'new_risk_blocked' | 'expired'
  validUntilMs: number
  remainingMs: number
  severity: 'warning' | 'error'
  // Inside the last 3 days or expired: the terminal also blocks with a prompt.
  prompt: boolean
  title: string
  detail: string
}

const AFTER_EXPIRY =
  'After it expires, Trad cannot place, cancel, move or close anything on this account. ' +
  'Only orders already resting on Hyperliquid keep working.'

// `formatTime` renders the expiry instant (the page uses the viewer's local time).
export type FormatTime = (unixMs: number) => string

export function agentExpiryNotice(
  account: AgentExpiryAccount,
  nowMs: number,
  formatTime: FormatTime,
): AgentExpiryNotice | null {
  if (account.exchange !== 'hyperliquid') return null
  const validUntilMs = account.exchange_metadata?.agent_valid_until_ms
  const state = hyperliquidAgentExpiryState(validUntilMs, nowMs)
  if (state === 'unbounded' || state === 'valid' || typeof validUntilMs !== 'number') return null
  const remainingMs = validUntilMs - nowMs
  const when = formatTime(validUntilMs)
  const base = {
    accountId: account.id,
    label: account.label,
    state,
    validUntilMs,
    remainingMs,
    prompt: remainingMs <= HYPERLIQUID_AGENT_PROMPT_MS,
  }
  if (state === 'expiring_soon') {
    return {
      ...base,
      severity: 'warning',
      title: `The Hyperliquid key expires in ${formatRemaining(remainingMs)} (${when}).`,
      detail:
        'New trades are refused from 24 hours before it expires. ' +
        `${AFTER_EXPIRY} Renew it before then.`,
    }
  }
  if (state === 'new_risk_blocked') {
    return {
      ...base,
      severity: 'error',
      title: `New trades are refused. The Hyperliquid key expires in ${formatRemaining(remainingMs)} (${when}).`,
      detail: `Closes still work until then. ${AFTER_EXPIRY} Renew it now.`,
    }
  }
  return {
    ...base,
    severity: 'error',
    title: 'Trading paused: Hyperliquid key expired. Renew to resume.',
    detail:
      `It expired ${when}. Trad cannot place, cancel, move or close anything on this ` +
      'account. Only orders already resting on Hyperliquid keep working.',
  }
}

// Soonest expiry first.
export function agentExpiryNotices(
  accounts: readonly AgentExpiryAccount[],
  nowMs: number,
  formatTime: FormatTime,
): AgentExpiryNotice[] {
  const notices: AgentExpiryNotice[] = []
  for (const account of accounts) {
    const notice = agentExpiryNotice(account, nowMs, formatTime)
    if (notice !== null) notices.push(notice)
  }
  return notices.sort((a, b) => a.validUntilMs - b.validUntilMs)
}

// Whole units, rounded down: "6 days", "23 hours", "under a minute".
export function formatRemaining(ms: number): string {
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (ms >= 2 * day) return `${Math.floor(ms / day)} days`
  if (ms >= day) return '1 day'
  if (ms >= 2 * hour) return `${Math.floor(ms / hour)} hours`
  if (ms >= hour) return '1 hour'
  if (ms >= 2 * minute) return `${Math.floor(ms / minute)} minutes`
  if (ms >= minute) return '1 minute'
  return 'under a minute'
}

// "Later" on the renewal prompt hides it for a while: shorter once new
// trades are refused or the key has expired.
export const AGENT_PROMPT_LATER_MS = 4 * HOUR_MS
export const AGENT_PROMPT_LATER_URGENT_MS = HOUR_MS

export function agentPromptLaterMs(notice: Pick<AgentExpiryNotice, 'remainingMs'>): number {
  return notice.remainingMs <= HYPERLIQUID_AGENT_NEW_RISK_MARGIN_MS
    ? AGENT_PROMPT_LATER_URGENT_MS
    : AGENT_PROMPT_LATER_MS
}

// The notices the prompt shows now: inside the prompt window and not put off
// with "Later" (`laterUntil`: account id to the time the prompt may return).
export function agentExpiryPromptNotices(
  notices: readonly AgentExpiryNotice[],
  laterUntil: Readonly<Record<string, number>>,
  nowMs: number,
): AgentExpiryNotice[] {
  return notices.filter((notice) => notice.prompt && (laterUntil[notice.accountId] ?? 0) <= nowMs)
}

// "Later" lasts for this browser tab (sessionStorage): opening Trad again
// shows the prompt again. Storage failures only make "Later" last until the
// page reloads.
const PROMPT_LATER_KEY = 'trad:agent-expiry-prompt-later'

export interface PromptLaterStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function browserPromptLaterStorage(): PromptLaterStorage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

export function readPromptLater(storage: PromptLaterStorage | null): Record<string, number> {
  if (storage === null) return {}
  try {
    const parsed: unknown = JSON.parse(storage.getItem(PROMPT_LATER_KEY) ?? '{}')
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const result: Record<string, number> = {}
    for (const [id, until] of Object.entries(parsed)) {
      if (typeof until === 'number' && Number.isFinite(until)) result[id] = until
    }
    return result
  } catch {
    return {}
  }
}

export function writePromptLater(
  storage: PromptLaterStorage | null,
  laterUntil: Readonly<Record<string, number>>,
): void {
  if (storage === null) return
  try {
    storage.setItem(PROMPT_LATER_KEY, JSON.stringify(laterUntil))
  } catch {
    // Kept in memory only.
  }
}
