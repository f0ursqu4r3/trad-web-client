// An order or command failure reason as the client reads it. The runtime
// words known Hyperliquid refusals in plain sentences and keeps the venue's
// own text after them (backend runtime/.../hyperliquid/venue_text.rs):
//   `<plain sentence(s)> (Hyperliquid: <venue text>)`
// Every other refusal is `Hyperliquid: <venue text>`, and other failures are
// Trad's own words; both are shown whole, as before.

export interface FailureReasonParts {
  // What to show as the message.
  message: string
  // The venue's own text, `Hyperliquid: <venue text>`, shown smaller under
  // the message; null when the message already is the whole reason.
  venue: string | null
}

const VENUE_MARKER = ' (Hyperliquid: '

export function failureReasonParts(reason: string): FailureReasonParts {
  const text = reason.trim()
  const start = text.indexOf(VENUE_MARKER)
  if (start <= 0 || !text.endsWith(')')) return { message: text, venue: null }
  const message = text.slice(0, start).trim()
  const venueText = text.slice(start + VENUE_MARKER.length, -1).trim()
  if (message === '' || venueText === '') return { message: text, venue: null }
  return { message, venue: `Hyperliquid: ${venueText}` }
}

// Hyperliquid had nothing to match at the order's limit: the order was not
// filled rather than refused. New reasons start "No fill:"; rows written
// before v0.11.2 carry only the venue text.
export function isNoFillReason(reason: string): boolean {
  return /^\s*no fill:/i.test(reason) || /could not immediately match/i.test(reason)
}
