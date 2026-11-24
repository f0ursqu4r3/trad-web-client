import { marketLimitLabel } from '../engineCommands/marketLimit.ts'
import { formatExactDecimal } from '../exactDecimalMath.ts'
import type { BrowserCommandIntent, PlaceOrderIntent } from '../gateway/intent.ts'
import type { CommandPreview } from '../gateway/preview.ts'
import type { ManagedTradeView } from './tradeWorkspaceTypes.ts'

export type MarketEntryRetryIntent = Extract<BrowserCommandIntent, { kind: 'place_order' }>

// The same market entry again, for a trade whose market entry got no fill
// (backend docs/venue-rejections-2026-11.md decision 3: "shown as not filled
// with a one-tap retry at the fresh price").
//
// The command's planning snapshot keeps the intent exactly as the browser
// sent it (`planning.authored_intent`: sizing mode and amount, stop, take
// profits, shape), so the retry is that intent unchanged. It carries no
// price: the node plans it afresh, the preview shows the new limit before
// the tap, and the submit replans against the market of that moment.
// Null when there is nothing to retry this way: a refusal (an expired key
// or margin rules would refuse it again), a fill, a limit, Chase or
// Trailing Entry, or a command recorded without its authored intent.
export function marketEntryRetryIntent(trade: ManagedTradeView): MarketEntryRetryIntent | null {
  if (trade.entryOutcome?.kind !== 'not_filled') return null
  if (trade.executions.length > 0) return null
  const accepted = trade.primaryCommand.accepted.kind
  if (accepted !== 'place_order' && accepted !== 'place_execution_group') return null
  const authored = trade.primaryCommand.planning?.authored_intent
  if (authored?.kind !== 'place_order') return null
  const parameters = authored.parameters as Partial<PlaceOrderIntent> | undefined
  if (!completeMarketOrder(parameters)) return null
  // a plain copy: the projection rows may be reactive proxies
  return { kind: 'place_order', parameters: JSON.parse(JSON.stringify(parameters)) }
}

// The retry button once the new plan is known: the side, and the worst
// price the new order may fill at.
export function marketEntryRetryLabel(
  preview: Pick<CommandPreview, 'position_side' | 'market_limit_price' | 'decision_price'>,
): string {
  const side = preview.position_side === 'long' ? 'Buy again' : 'Sell again'
  const limit = marketLimitLabel(preview)
  if (limit !== null) return `${side} · ${limit.charAt(0).toLowerCase()}${limit.slice(1)}`
  return `${side} · near ${formatExactDecimal(preview.decision_price)}`
}

function completeMarketOrder(
  parameters: Partial<PlaceOrderIntent> | undefined,
): parameters is PlaceOrderIntent {
  if (parameters === undefined || parameters === null) return false
  if (typeof parameters.symbol !== 'string' || parameters.symbol === '') return false
  if (parameters.position_side !== 'long' && parameters.position_side !== 'short') return false
  if (parameters.execution?.kind !== 'market') return false
  if (typeof parameters.sizing?.kind !== 'string') return false
  return typeof parameters.shape?.kind === 'string'
}

// What the retry keeps, in a line beside the button: the size or risk, the
// stop and the take profits, read from the intent it will send.
export function marketEntryRetrySummary(intent: MarketEntryRetryIntent): string {
  const order = intent.parameters
  const parts = [sizingText(order)]
  const stop = order.protection?.stop_loss
  parts.push(stop ? `stop ${formatExactDecimal(stop.trigger_price)}` : 'no stop')
  const takeProfits = order.protection?.take_profits.length ?? 0
  if (takeProfits === 1) parts.push('1 take profit')
  if (takeProfits > 1) parts.push(`${takeProfits} take profits`)
  if (order.shape.kind === 'split') parts.push('split')
  return `Same ${parts.join(', ')}`
}

function sizingText(order: PlaceOrderIntent): string {
  switch (order.sizing.kind) {
    case 'risk_at_stop':
      return `risk ${formatExactDecimal(order.sizing.loss_amount)}`
    case 'quote_notional':
      return `notional ${formatExactDecimal(order.sizing.amount)}`
    case 'base':
      return `size ${formatExactDecimal(order.sizing.quantity)} ${order.symbol}`
  }
}
