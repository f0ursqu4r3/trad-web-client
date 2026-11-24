// The name an agent ("API wallet") approval signs. Hyperliquid gives an
// agent 90 days unless its signed `agentName` ends ` valid_until <unix ms>`,
// which sets the expiry, at most 180 days ahead (testnet 2026-11-24: exactly
// 180 days is accepted, 181 refused). Hyperliquid lists the agent under the
// name before the suffix; that base name is the agent's name everywhere
// else in Trad (shown, compared, sent to the Gateway as `agent_name`).
// Backend: account-contracts/src/agent_expiry.rs.

export const HYPERLIQUID_AGENT_NAME_MAX_LENGTH = 16
// 180 days less an hour, so a fast wallet clock still lands inside the limit.
export const HYPERLIQUID_AGENT_REQUESTED_LIFE_MS = 180 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000

const VALID_UNTIL_MARKER = ' valid_until '

// `<base> valid_until <nowMs + 180 days - 1 hour>`. An empty base (an
// unnamed agent) is signed as it is: Trad names every agent it approves.
export function hyperliquidAgentNameWithExpiry(baseName: string, nowMs: number): string {
  const base = baseName.trim()
  if (base.length > HYPERLIQUID_AGENT_NAME_MAX_LENGTH) {
    throw new Error('Hyperliquid agent name must be 16 characters or fewer.')
  }
  if (base === '') return ''
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) throw new Error('invalid clock for agent expiry')
  return `${base}${VALID_UNTIL_MARKER}${nowMs + HYPERLIQUID_AGENT_REQUESTED_LIFE_MS}`
}

// The name Hyperliquid lists a signed `agentName` under: the part before a
// trailing ` valid_until <digits>`, or the whole name without one.
export function hyperliquidAgentBaseName(signedName: string): string {
  const at = signedName.lastIndexOf(VALID_UNTIL_MARKER)
  if (at < 0) return signedName
  const expiry = signedName.slice(at + VALID_UNTIL_MARKER.length)
  if (!/^\d+$/.test(expiry)) return signedName
  return signedName.slice(0, at)
}
