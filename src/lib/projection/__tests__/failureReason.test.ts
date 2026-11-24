import assert from 'node:assert/strict'
import test from 'node:test'

import { failureReasonParts, isNoFillReason } from '../failureReason.ts'

const NO_FILL =
  "No fill: the price moved past this order's limit of 149.42 before Hyperliquid matched it. (Hyperliquid: Order could not immediately match against any resting orders. asset=110002)"
const KEY_GONE =
  "Hyperliquid no longer accepts this account's Trad key: it expired or was removed. Renew the key in Settings, then try again. (Hyperliquid: User or API Wallet 0xaceb960aa01c5e1931f08436609de0ea1feef9a8 does not exist.)"
const MARGIN_TIERS =
  "Hyperliquid changed this coin's margin rules and wants its leverage set again. (Hyperliquid: Cannot automatically accept new margin tiers on xyz:NVDA. Manually set leverage to acknowledge new margin tiers. Alternatively, reduce position using reduce-only orders or add collateral to meet initial margin requirement.)"

test('a plain refusal shows its sentence and keeps the venue text beside it', () => {
  assert.deepEqual(failureReasonParts(NO_FILL), {
    message:
      "No fill: the price moved past this order's limit of 149.42 before Hyperliquid matched it.",
    venue:
      'Hyperliquid: Order could not immediately match against any resting orders. asset=110002',
  })
  assert.deepEqual(failureReasonParts(KEY_GONE), {
    message:
      "Hyperliquid no longer accepts this account's Trad key: it expired or was removed. Renew the key in Settings, then try again.",
    venue:
      'Hyperliquid: User or API Wallet 0xaceb960aa01c5e1931f08436609de0ea1feef9a8 does not exist.',
  })
  const tiers = failureReasonParts(MARGIN_TIERS)
  assert.equal(
    tiers.message,
    "Hyperliquid changed this coin's margin rules and wants its leverage set again.",
  )
  assert.match(tiers.venue ?? '', /^Hyperliquid: Cannot automatically accept .* requirement\.$/)
})

test('venue text with its own parentheses stays whole', () => {
  const reason = 'Order refused. (Hyperliquid: Price too far from oracle (limit 5%))'
  assert.deepEqual(failureReasonParts(reason), {
    message: 'Order refused.',
    venue: 'Hyperliquid: Price too far from oracle (limit 5%)',
  })
})

test('old-form and Trad reasons display whole, as before', () => {
  for (const reason of [
    'Hyperliquid: Order could not immediately match against any resting orders. asset=110002',
    'Hyperliquid: Order must have minimum value of $10.',
    'the stop loss at 1800.125 is already through the market (1795)',
    'Close failed.',
    '(Hyperliquid: only venue text)',
    'Something. (Hyperliquid: )',
    'Something (Hyperliquid: not closed',
  ]) {
    assert.deepEqual(failureReasonParts(reason), { message: reason, venue: null })
  }
})

test('no fill is recognized in both the new and the old form', () => {
  assert.equal(isNoFillReason(NO_FILL), true)
  assert.equal(
    isNoFillReason(
      'Hyperliquid: Order could not immediately match against any resting orders. asset=110002',
    ),
    true,
  )
  assert.equal(isNoFillReason("No fill: the price moved past this order's limit"), true)
  assert.equal(isNoFillReason(KEY_GONE), false)
  assert.equal(isNoFillReason(MARGIN_TIERS), false)
  assert.equal(isNoFillReason('Hyperliquid: Insufficient margin to place order.'), false)
})
