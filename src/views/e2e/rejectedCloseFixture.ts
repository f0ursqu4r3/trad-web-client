import type { BrowserAccountSnapshot, OrderProjection } from '@/lib/gateway'

// The 2026-11-17 production case on the fixture's ETH trade: Hyperliquid
// rejected a close after a margin tier change. Nothing filled; the trade,
// its stop and its take profit are as they were. Used by the projection
// tests and by /e2e/trader-workspace?rejected_close.

export const MARGIN_TIERS =
  'Cannot automatically accept new margin tiers on xyz:NVDA. Manually set leverage to acknowledge new margin tiers.'
export const REJECTED_CLOSE_COMMAND_ID = '39000000-0000-4000-8000-000000000102'
const CLOSE_ORDER_ID = '39000000-0000-4000-8000-000000000101'

// A close of the whole ETH trade that the venue rejected: the command and
// its workflow failed, its order ended rejected with nothing filled.
export function withRejectedClose(snapshot: BrowserAccountSnapshot): OrderProjection {
  const primary = snapshot.commands.find((row) => row.accepted.kind === 'place_order')!
  const entry = snapshot.orders.find((row) => row.command_id === primary.command_id)!
  const closeOrder: OrderProjection = {
    ...structuredClone(entry),
    order_id: CLOSE_ORDER_ID,
    command_id: REJECTED_CLOSE_COMMAND_ID,
    current_request: { ...entry.current_request, side: 'sell' },
    lifecycle: 'rejected',
    terminal: true,
    reconciliation_required: false,
    target_quantity: '0.00420001',
    filled_quantity: '0',
    remaining_quantity: '0.00420001',
    failure_reason: `Hyperliquid: ${MARGIN_TIERS}`,
  }
  snapshot.orders.push(closeOrder)
  snapshot.commands.push({
    ...structuredClone(primary),
    command_id: REJECTED_CLOSE_COMMAND_ID,
    accepted_at: primary.accepted_at + 60_000,
    accepted: { kind: 'close_exposure', parameters: { source_command_id: primary.command_id } },
    lifecycle: 'failed',
    failure_reason: `Hyperliquid: ${MARGIN_TIERS}`,
  })
  snapshot.close_workflows.push({
    close_workflow_id: '39000000-0000-4000-8000-000000000103',
    command_id: REJECTED_CLOSE_COMMAND_ID,
    source_command_ids: [primary.command_id],
    symbol: 'ETH',
    position_side: 'long',
    requested_reductions: [{ scope_id: 'scope-filled', quantity: '0.00420001' }],
    close_all: true,
    authoritative_side: false,
    requested_external_quantity: '0',
    submitted_reductions: [{ scope_id: 'scope-filled', quantity: '0.00420001' }],
    submitted_external_quantity: '0',
    requested_quantity: '0.00420001',
    source_order_ids: [entry.order_id],
    execution: { kind: 'market' },
    execution_root: { kind: 'order', order_id: CLOSE_ORDER_ID },
    close_order_id: CLOSE_ORDER_ID,
    submission_operation_id: '39000000-0000-4000-8000-000000000104',
    client_order_id: 'rejected-close',
    lifecycle: 'failed',
    last_reason: `Hyperliquid: ${MARGIN_TIERS}`,
    created_at: primary.accepted_at + 60_000,
  })
  return closeOrder
}
