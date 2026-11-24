import { formatExactDecimal } from '../exactDecimalMath.ts'
import type { CommandPreview } from '../gateway/preview.ts'

// The worst price a market entry may fill at, as the client reads it before
// sending: a buy fills at this price or lower, a sell at it or higher. Null
// when the preview carries no market limit (limit orders, Chase, Trailing
// Entry, other exchanges).
export function marketLimitLabel(
  preview: Pick<CommandPreview, 'position_side' | 'market_limit_price'> | null,
): string | null {
  const limit = preview?.market_limit_price
  if (limit === undefined || limit === null || limit.trim() === '') return null
  const direction = preview!.position_side === 'long' ? 'up' : 'down'
  return `Fills ${direction} to ${formatExactDecimal(limit)}`
}
