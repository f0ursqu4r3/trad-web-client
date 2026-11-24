import assert from 'node:assert/strict'
import test from 'node:test'

import type { BrowserAccountSnapshot } from '../../gateway/index.ts'
import { engineProjectionSnapshot } from '../../../views/e2e/engineProjectionFixtureData.ts'
import {
  MARGIN_TIERS,
  REJECTED_CLOSE_COMMAND_ID as CLOSE_COMMAND_ID,
  withRejectedClose,
} from '../../../views/e2e/rejectedCloseFixture.ts'
import { tradeWorkspaceProjection } from '../tradeWorkspace.ts'
import { managedTradeActions } from '../tradeWorkspaceActions.ts'
import {
  dismissNotice,
  readDismissedNotices,
  visibleTradeNotices,
  type NoticeStorage,
} from '../tradeNoticeDismissals.ts'

// Red means now: a failure that changed nothing is a notice, not attention
// (tradeAttention.ts). Production case 2026-11-17: a rejected close of an
// xyz:NVDA long left the trade open with its stop working, and the card
// stayed red for six days.

function ethTrade(snapshot: BrowserAccountSnapshot) {
  const workspace = tradeWorkspaceProjection(snapshot)
  return [...workspace.activeTrades, ...workspace.closedTrades].find((row) => row.symbol === 'ETH')!
}

test('a rejected close of a healthy protected trade is a notice; the trade stays active', () => {
  const snapshot = engineProjectionSnapshot()
  withRejectedClose(snapshot)

  const trade = ethTrade(snapshot)

  assert.equal(trade.protection?.status, 'tracking')
  assert.equal(trade.lifecycle, 'active')
  assert.equal(trade.attentionReason, null)
  assert.deepEqual(trade.notices, [
    {
      id: `command:${CLOSE_COMMAND_ID}`,
      action: 'Close',
      at: trade.primaryCommand.accepted_at + 60_000,
      reason: `Hyperliquid: ${MARGIN_TIERS}`,
    },
  ])
  // Close, edit protection and move stop stay where they were.
  assert.ok(managedTradeActions(trade, snapshot).close)
  assert.equal(trade.remainingQuantity, '0.00420001')
})

test('a rejected close while the trade is unprotected stays attention', () => {
  const snapshot = engineProjectionSnapshot()
  withRejectedClose(snapshot)
  const protection = snapshot.native_protections.find((row) => row.symbol === 'ETH')!
  protection.status = 'failed_unprotected'
  protection.failure_reason = 'stop loss order was rejected by the venue'

  const trade = ethTrade(snapshot)

  assert.equal(trade.lifecycle, 'attention')
  assert.equal(trade.attentionReason, 'stop loss order was rejected by the venue')
  // The failed close is still told, beside the alarm.
  assert.equal(trade.notices.length, 1)
})

test('a close order that needs reconciliation stays attention, not a notice', () => {
  const snapshot = engineProjectionSnapshot()
  const closeOrder = withRejectedClose(snapshot)
  closeOrder.lifecycle = 'reconciliation_required'
  closeOrder.terminal = false
  closeOrder.reconciliation_required = true
  closeOrder.failure_reason = null
  closeOrder.blocking_reason = 'close outcome unknown'

  const trade = ethTrade(snapshot)

  assert.equal(trade.lifecycle, 'attention')
  assert.equal(trade.attentionReason, `Hyperliquid: ${MARGIN_TIERS}`)
  assert.deepEqual(trade.notices, [])
})

test('an entry order that needs reconciliation stays attention', () => {
  const snapshot = engineProjectionSnapshot()
  const primary = snapshot.commands.find((row) => row.accepted.kind === 'place_order')!
  const entry = snapshot.orders.find((row) => row.command_id === primary.command_id)!
  entry.reconciliation_required = true
  entry.blocking_reason = 'entry outcome unknown'

  const trade = ethTrade(snapshot)

  assert.equal(trade.lifecycle, 'attention')
  assert.equal(trade.attentionReason, 'entry outcome unknown')
})

test('a close that partly filled before failing stays attention', () => {
  const snapshot = engineProjectionSnapshot()
  const closeOrder = withRejectedClose(snapshot)
  closeOrder.filled_quantity = '0.001'

  const trade = ethTrade(snapshot)

  assert.equal(trade.lifecycle, 'attention')
  assert.equal(trade.attentionReason, `Hyperliquid: ${MARGIN_TIERS}`)
  assert.deepEqual(trade.notices, [])
})

test('a failed protection change that applied no step is a notice; one that applied a step is not', () => {
  const snapshot = engineProjectionSnapshot()
  const primary = snapshot.commands.find((row) => row.accepted.kind === 'place_order')!
  const protection = snapshot.native_protections.find((row) => row.symbol === 'ETH')!
  const amendCommandId = '39000000-0000-4000-8000-000000000201'
  snapshot.commands.push({
    ...structuredClone(primary),
    command_id: amendCommandId,
    accepted_at: primary.accepted_at + 5_000,
    accepted: {
      kind: 'amend_protection',
      parameters: { protection: { scope_id: 'scope-filled' } },
    },
    lifecycle: 'failed',
    failure_reason:
      'Hyperliquid: Order price cannot be more than 80% away from the reference price',
  })
  const amendment = {
    amendment_id: '39000000-0000-4000-8000-000000000202',
    command_id: amendCommandId,
    protection_id: protection.protection_id,
    expected_plan_revision: protection.plan_revision,
    prior_plan: protection.plan,
    desired_plan: protection.plan,
    steps: [],
    completed_steps: 0,
    active_operation_id: null,
    lifecycle: 'failed' as const,
    last_reason: 'rejected',
    created_at: primary.accepted_at + 5_000,
  }
  snapshot.protection_amendments.push(amendment)

  const untouched = ethTrade(snapshot)
  assert.equal(untouched.lifecycle, 'active')
  assert.deepEqual(
    untouched.notices.map((row) => [row.action, row.id]),
    [['Protection change', `command:${amendCommandId}`]],
  )

  amendment.completed_steps = 1
  const halfDone = ethTrade(snapshot)
  assert.equal(halfDone.lifecycle, 'attention')
  assert.deepEqual(halfDone.notices, [])
})

// The 2026-11-23 entries: an IOC that found nothing at its limit, and an
// entry refused because the agent key had expired. Nothing filled, nothing
// left: a closed row that says why, not an alarm.
function withUnfilledEntry(snapshot: BrowserAccountSnapshot, reason: string): void {
  const primary = snapshot.commands.find((row) => row.accepted.kind === 'place_order')!
  const entry = snapshot.orders.find((row) => row.command_id === primary.command_id)!
  const position = snapshot.positions.find((row) => row.symbol === 'ETH')!
  primary.lifecycle = 'failed'
  primary.failure_reason = reason
  entry.lifecycle = 'rejected'
  entry.terminal = true
  entry.filled_quantity = '0'
  entry.remaining_quantity = entry.target_quantity
  entry.failure_reason = reason
  snapshot.executions = snapshot.executions.filter((row) => row.fill.symbol !== 'ETH')
  delete position.owned_exposure['scope-filled']
  position.exchange_quantity.long = '0'
  position.owned_quantity.long = '0'
}

test('a rejected entry with no fill is a closed row that says why', () => {
  const reason = 'Hyperliquid: User or API Wallet 0xaceb0000 does not exist.'
  const snapshot = engineProjectionSnapshot()
  withUnfilledEntry(snapshot, reason)

  const workspace = tradeWorkspaceProjection(snapshot)
  const trade = workspace.closedTrades.find((row) => row.symbol === 'ETH')

  assert.ok(trade)
  assert.equal(trade.lifecycle, 'closed')
  assert.equal(trade.attentionReason, null)
  assert.deepEqual(trade.entryOutcome, { kind: 'rejected', reason })
  assert.deepEqual(trade.notices, [])
  assert.equal(
    workspace.activeTrades.some((row) => row.symbol === 'ETH'),
    false,
  )
})

test('an entry that found nothing to match is a closed row marked not filled', () => {
  const reason =
    'Hyperliquid: Order could not immediately match against any resting orders. asset=110002'
  const snapshot = engineProjectionSnapshot()
  withUnfilledEntry(snapshot, reason)

  const trade = ethTrade(snapshot)

  assert.equal(trade.lifecycle, 'closed')
  assert.equal(trade.attentionReason, null)
  assert.deepEqual(trade.entryOutcome, { kind: 'not_filled', reason })
})

test('a coin block still flags an unfilled entry', () => {
  const snapshot = engineProjectionSnapshot()
  withUnfilledEntry(snapshot, 'insufficient margin')
  snapshot.checkpoint.new_risk_blocked_symbols = { ETH: 'an ETH fill matches no Trad order' }

  const trade = ethTrade(snapshot)

  assert.equal(trade.attentionReason, 'an ETH fill matches no Trad order')
  assert.deepEqual(trade.entryOutcome, { kind: 'rejected', reason: 'insufficient margin' })
})

class MemoryStorage implements NoticeStorage {
  values = new Map<string, string>()
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

test('a dismissed notice stays dismissed across reloads', () => {
  const snapshot = engineProjectionSnapshot()
  withRejectedClose(snapshot)
  const notices = ethTrade(snapshot).notices
  const storage = new MemoryStorage()

  assert.equal(visibleTradeNotices(notices, new Set(readDismissedNotices(storage))).length, 1)
  dismissNotice(storage, readDismissedNotices(storage), notices[0]!.id)

  // A reload reads the list back from storage.
  const reloaded = new Set(readDismissedNotices(storage))
  assert.deepEqual(visibleTradeNotices(notices, reloaded), [])
  // The trade itself is unchanged by a dismissal.
  assert.equal(ethTrade(snapshot).notices.length, 1)
})

test('notice dismissals survive broken storage without throwing', () => {
  const broken: NoticeStorage = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('quota')
    },
  }
  assert.deepEqual(readDismissedNotices(broken), [])
  assert.deepEqual(dismissNotice(broken, ['command:a'], 'command:b'), ['command:a', 'command:b'])
  const garbage = new MemoryStorage()
  garbage.setItem('trad:dismissed-trade-notices', '{"not":"a list"}')
  assert.deepEqual(readDismissedNotices(garbage), [])
})
