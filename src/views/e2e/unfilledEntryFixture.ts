import type { BrowserAccountSnapshot, PlaceOrderIntent } from '@/lib/gateway'

// The 2026-11-23 production case on the fixture's ETH trade: a risk-sized
// market buy went out as an IOC with a limit just above the ask, the price
// moved past it before Hyperliquid matched, and nothing filled. Used by the
// projection tests and by /e2e/trader-workspace?unfilled_entry; the same
// entry refused for an expired key by ?rejected_entry.

export const NO_FILL_REASON =
  "No fill: the price moved past this order's limit of 1801.42 before Hyperliquid matched it. (Hyperliquid: Order could not immediately match against any resting orders. asset=1)"

export const EXPIRED_KEY_REASON =
  "Hyperliquid no longer accepts this account's Trad key: it expired or was removed. Renew the key in Settings, then try again. (Hyperliquid: User or API Wallet 0xaceb960aa01c5e1931f08436609de0ea1feef9a8 does not exist.)"

// The entry exactly as the ticket sent it: $250 risk at a 1750 stop, half
// off at 1900, the rest left to the stop.
export const AUTHORED_ENTRY: PlaceOrderIntent = {
  symbol: 'ETH',
  position_side: 'long',
  sizing: { kind: 'risk_at_stop', loss_amount: '250' },
  execution: { kind: 'market' },
  protection: {
    take_profits: [
      {
        trigger_price: '1900',
        trigger_source: 'mark_price',
        execution: { kind: 'market' },
        allocation: { kind: 'fraction', fraction: '0.5' },
      },
    ],
    stop_loss: {
      trigger_price: '1750',
      trigger_source: 'mark_price',
      execution: { kind: 'market' },
    },
  },
  shape: { kind: 'single' },
}

// The ETH entry ended unfilled with `reason`; its position is gone. With
// `authored` the command keeps its planning snapshot and authored intent,
// as every planned entry since v0.10 does.
export function withUnfilledEntry(
  snapshot: BrowserAccountSnapshot,
  reason: string,
  authored: PlaceOrderIntent | null = null,
): void {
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
  if (authored === null) return
  primary.planning = {
    authored_intent: { kind: 'place_order', parameters: structuredClone(authored) },
    sizing_mode: 'risk_at_stop',
    requested_risk_budget: '250',
    decision_price: '1799.62',
    decision_price_source: 'best_ask',
    market_observed_at_ms: primary.accepted_at,
    initial_stop_price: '1750',
    raw_base_quantity: '4.95',
    normalized_base_quantity: '4.95',
    normalized_quote_notional: '8908.12',
    quantity_step: '0.0001',
    minimum_order_quantity: '0.0001',
    minimum_order_notional: '10',
  }
}
