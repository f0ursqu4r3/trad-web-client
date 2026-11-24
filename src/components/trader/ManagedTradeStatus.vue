<script setup lang="ts">
import { computed } from 'vue'

import FailureReason from '@/components/general/FailureReason.vue'
import type { BrowserAccountSnapshot } from '@/lib/gateway'
import { marketEntryRetryIntent } from '@/lib/projection/marketEntryRetry'
import { tradeProgressMessage } from '@/lib/projection/tradeProgress'
import { visibleTradeNotices } from '@/lib/projection/tradeNoticeDismissals'
import type { ManagedTradeView } from '@/lib/projection/tradeWorkspace'
import { useTradeNoticesStore } from '@/stores/tradeNotices'
import ManagedTradeRetry from './ManagedTradeRetry.vue'

// The lines under a trade card's heading: what is wrong now (red), or what
// Trad is working on; then how a closed entry ended (with a retry for a
// market entry that got no fill), then failed actions that changed nothing,
// each kept until the client dismisses it.
const props = defineProps<{ trade: ManagedTradeView; snapshot: BrowserAccountSnapshot }>()

const notices = useTradeNoticesStore()
const entryChase = computed(() => {
  const root = props.trade.primaryCommand.root
  if (root.kind !== 'chase') return null
  return props.snapshot.chases.find((chase) => chase.chase_id === root.id) ?? null
})
const progressMessage = computed(() => tradeProgressMessage(props.trade, entryChase.value))
const retryIntent = computed(() => marketEntryRetryIntent(props.trade))
const visibleNotices = computed(() => visibleTradeNotices(props.trade.notices, notices.dismissed))

function when(at: number): string {
  return new Date(at).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
</script>

<template>
  <div v-if="trade.attentionReason" class="trade-alert">
    <FailureReason :reason="trade.attentionReason" />
  </div>
  <div v-else-if="progressMessage" class="trade-progress">{{ progressMessage }}</div>
  <div v-if="trade.entryOutcome" class="trade-outcome" data-testid="trade-entry-outcome">
    <strong>{{ trade.entryOutcome.kind === 'rejected' ? 'Rejected' : 'Not filled' }}</strong>
    <FailureReason :reason="trade.entryOutcome.reason" />
  </div>
  <ManagedTradeRetry
    v-if="retryIntent"
    :command-id="trade.primaryCommand.command_id"
    :intent="retryIntent"
  />
  <div
    v-for="notice in visibleNotices"
    :key="notice.id"
    class="trade-notice"
    data-testid="trade-notice"
    :data-notice-id="notice.id"
  >
    <p>
      <strong>{{ notice.action }} failed</strong>
      <time :datetime="new Date(notice.at).toISOString()">{{ when(notice.at) }}</time>
      <span>The trade did not change. <FailureReason :reason="notice.reason" /></span>
    </p>
    <button
      class="btn btn-xs"
      type="button"
      :aria-label="`Dismiss: ${notice.action} failed`"
      @click.stop="notices.dismiss(notice.id)"
    >
      dismiss
    </button>
  </div>
</template>

<style scoped>
.trade-alert {
  padding: 0.55rem 0.75rem;
  color: var(--state-error);
  background: color-mix(in srgb, var(--state-error) 8%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--state-error) 30%, var(--border-subtle));
}
.trade-progress {
  padding: 0.45rem 0.75rem;
  color: var(--state-warning);
  border-bottom: 1px solid var(--border-subtle);
  background: color-mix(in srgb, var(--state-warning) 8%, transparent);
}
.trade-outcome,
.trade-notice {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.35rem 0.75rem;
  color: var(--fg);
  font-size: 12px;
  line-height: 1.4;
  border-bottom: 1px solid var(--border-subtle);
}
.trade-notice {
  align-items: center;
  background: color-mix(in srgb, var(--surface-muted) 60%, transparent);
}
.trade-notice p {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
  gap: 0 0.5rem;
  margin: 0;
}
.trade-notice time {
  color: var(--fg-muted);
  white-space: nowrap;
}
.trade-notice span,
.trade-outcome span {
  overflow-wrap: anywhere;
}
.trade-notice .btn {
  flex: none;
}
@media (max-width: 760px) {
  .trade-outcome,
  .trade-notice {
    padding: 0.3rem 0.4rem;
  }
}
</style>
