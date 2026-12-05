import { computed, type ComputedRef } from 'vue'

import { accountControlsWaitLabel } from '@/lib/gateway/accountCommandReadiness'
import { useAccountsStore } from '@/stores/accounts'
import { useGatewayStore } from '@/stores/gateway'

// Null when the selected account's exchange controls work now; otherwise
// what they are waiting for ("Loading account…").
export function useAccountControlsWait(): ComputedRef<string | null> {
  const accounts = useAccountsStore()
  const gateway = useGatewayStore()
  return computed(() => {
    const accountId = accounts.selectedAccountId
    if (accountId === null) return 'Select a trading account.'
    return accountControlsWaitLabel(gateway.commandReadiness(accountId))
  })
}
