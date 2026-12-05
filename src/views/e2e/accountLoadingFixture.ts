import type { BrowserAccountSnapshot, Uuid } from '@/lib/gateway'
import type { useAccountProjectionStore } from '@/stores/accountProjection'

// /e2e/trader-workspace?account_loading=MS: the account is still loading for
// MS after the page opens, as it is for a moment after switching accounts,
// with the last view of its trades on screen (2026-12-05: a Close ½ pressed
// then was refused and its note lost).
export function holdAccountLoading(
  projections: ReturnType<typeof useAccountProjectionStore>,
  accountId: Uuid,
  subscriptionId: Uuid,
  snapshot: BrowserAccountSnapshot,
): void {
  const ms = Number(new URLSearchParams(location.search).get('account_loading'))
  if (!(ms > 0)) return
  projections.beginSubscription(accountId)
  window.setTimeout(() => {
    const next = structuredClone(snapshot)
    next.checkpoint.projection_revision += 1
    projections.install(accountId, subscriptionId, { kind: 'initial' }, next)
  }, ms)
}
