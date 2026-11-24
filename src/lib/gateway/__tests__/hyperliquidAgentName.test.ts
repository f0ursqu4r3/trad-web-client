import assert from 'node:assert/strict'
import test from 'node:test'

import {
  HYPERLIQUID_AGENT_REQUESTED_LIFE_MS,
  hyperliquidAgentBaseName,
  hyperliquidAgentNameWithExpiry,
} from '../../hyperliquidAgentName.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const NOW = 1_780_000_000_123

test('a new approval asks for 180 days less an hour', () => {
  assert.equal(HYPERLIQUID_AGENT_REQUESTED_LIFE_MS, 180 * DAY_MS - 60 * 60 * 1000)
  assert.equal(
    hyperliquidAgentNameWithExpiry('trad-17171717', NOW),
    'trad-17171717 valid_until 1795548400123',
  )
  assert.equal(hyperliquidAgentNameWithExpiry('  trad-2 ', NOW), 'trad-2 valid_until 1795548400123')
  const expiry = Number(hyperliquidAgentNameWithExpiry('trad', NOW).split(' ').at(-1))
  assert.ok(expiry > NOW + 179 * DAY_MS && expiry < NOW + 180 * DAY_MS)
})

test('the base name keeps its 16-character limit; the suffix does not count', () => {
  const sixteen = 'abcdefghijklmnop'
  assert.equal(hyperliquidAgentNameWithExpiry(sixteen, NOW), `${sixteen} valid_until 1795548400123`)
  assert.throws(() => hyperliquidAgentNameWithExpiry(`${sixteen}q`, NOW), /16 characters/)
})

test('an unnamed agent is signed without a suffix', () => {
  assert.equal(hyperliquidAgentNameWithExpiry('', NOW), '')
  assert.equal(hyperliquidAgentNameWithExpiry('   ', NOW), '')
})

test('the base name is what Hyperliquid lists, as the Gateway splits it', () => {
  assert.equal(hyperliquidAgentBaseName('trad-2 valid_until 1795548400123'), 'trad-2')
  assert.equal(
    hyperliquidAgentBaseName(hyperliquidAgentNameWithExpiry('trad-local', NOW)),
    'trad-local',
  )
  assert.equal(hyperliquidAgentBaseName('trad-2'), 'trad-2')
  assert.equal(hyperliquidAgentBaseName('trad valid_until soon'), 'trad valid_until soon')
  assert.equal(hyperliquidAgentBaseName('trad valid_until '), 'trad valid_until ')
})
