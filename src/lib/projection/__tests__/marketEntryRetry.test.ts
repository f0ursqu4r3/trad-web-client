import assert from 'node:assert/strict'
import test from 'node:test'

import type { BrowserAccountSnapshot } from '../../gateway/index.ts'
import { engineProjectionSnapshot } from '../../../views/e2e/engineProjectionFixtureData.ts'
import {
  AUTHORED_ENTRY,
  NO_FILL_REASON,
  withUnfilledEntry,
} from '../../../views/e2e/unfilledEntryFixture.ts'
import {
  marketEntryRetryIntent,
  marketEntryRetryLabel,
  marketEntryRetrySummary,
} from '../marketEntryRetry.ts'
import { tradeWorkspaceProjection } from '../tradeWorkspace.ts'

function ethTrade(snapshot: BrowserAccountSnapshot) {
  const workspace = tradeWorkspaceProjection(snapshot)
  return [...workspace.activeTrades, ...workspace.closedTrades].find((row) => row.symbol === 'ETH')!
}

test('an unfilled market entry is retried with exactly the intent it was sent with', () => {
  const snapshot = engineProjectionSnapshot()
  withUnfilledEntry(snapshot, NO_FILL_REASON, AUTHORED_ENTRY)

  const intent = marketEntryRetryIntent(ethTrade(snapshot))

  assert.deepEqual(intent, { kind: 'place_order', parameters: AUTHORED_ENTRY })
  // a copy: editing it never touches the projection
  intent!.parameters.symbol = 'BTC'
  assert.equal(
    ethTrade(snapshot).primaryCommand.planning?.authored_intent?.parameters.symbol,
    'ETH',
  )
})

test('rows written before v0.11.2 with the venue text alone retry too', () => {
  const snapshot = engineProjectionSnapshot()
  withUnfilledEntry(
    snapshot,
    'Hyperliquid: Order could not immediately match against any resting orders. asset=1',
    AUTHORED_ENTRY,
  )

  assert.ok(marketEntryRetryIntent(ethTrade(snapshot)))
})

test('a refused entry is not offered a retry: it would be refused again', () => {
  for (const reason of [
    "Hyperliquid no longer accepts this account's Trad key: it expired or was removed. Renew the key in Settings, then try again. (Hyperliquid: User or API Wallet 0xaceb does not exist.)",
    "Hyperliquid changed this coin's margin rules and wants its leverage set again. (Hyperliquid: Cannot automatically accept new margin tiers on ETH.)",
    'Hyperliquid: Insufficient margin to place order.',
  ]) {
    const snapshot = engineProjectionSnapshot()
    withUnfilledEntry(snapshot, reason, AUTHORED_ENTRY)
    assert.equal(ethTrade(snapshot).entryOutcome?.kind, 'rejected')
    assert.equal(marketEntryRetryIntent(ethTrade(snapshot)), null, reason)
  }
})

test('only a market entry with its authored intent and no fill is retried', () => {
  const limit = engineProjectionSnapshot()
  withUnfilledEntry(limit, NO_FILL_REASON, {
    ...AUTHORED_ENTRY,
    execution: { kind: 'limit', price: '1790', time_in_force: 'good_til_canceled' },
  })
  assert.equal(marketEntryRetryIntent(ethTrade(limit)), null)

  const unrecorded = engineProjectionSnapshot()
  withUnfilledEntry(unrecorded, NO_FILL_REASON)
  assert.equal(ethTrade(unrecorded).entryOutcome?.kind, 'not_filled')
  assert.equal(marketEntryRetryIntent(ethTrade(unrecorded)), null)

  const filled = engineProjectionSnapshot()
  assert.equal(marketEntryRetryIntent(ethTrade(filled)), null)
})

test('the retry button names the side and the new worst price', () => {
  assert.equal(
    marketEntryRetryLabel({
      position_side: 'long',
      market_limit_price: '1812.5',
      decision_price: '1810.69',
    }),
    'Buy again · fills up to 1,812.5',
  )
  assert.equal(
    marketEntryRetryLabel({
      position_side: 'short',
      market_limit_price: '1808.9',
      decision_price: '1810.71',
    }),
    'Sell again · fills down to 1,808.9',
  )
  assert.equal(
    marketEntryRetryLabel({ position_side: 'long', decision_price: '1810.69' }),
    'Buy again · near 1,810.69',
  )
})

test('the line beside the button says what the retry keeps', () => {
  assert.equal(
    marketEntryRetrySummary({ kind: 'place_order', parameters: AUTHORED_ENTRY }),
    'Same risk 250, stop 1,750, 1 take profit',
  )
  assert.equal(
    marketEntryRetrySummary({
      kind: 'place_order',
      parameters: {
        symbol: 'xyz:NVDA',
        position_side: 'short',
        sizing: { kind: 'base', quantity: '12.5' },
        execution: { kind: 'market' },
        shape: { kind: 'split', max_children: 4 },
      },
    }),
    'Same size 12.5 xyz:NVDA, no stop, split',
  )
})
