<script lang="ts">
import { reactive } from 'vue'

// Entries sent again from this tab, by the unfilled command's id, so a
// re-rendered card does not offer the same retry twice.
const retriedCommandIds = reactive(new Set<string>())
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'

import FailureReason from '@/components/general/FailureReason.vue'
import { useEngineCommandSubmission } from '@/composables/useEngineCommandSubmission'
import type { CommandPreview } from '@/lib/gateway'
import {
  marketEntryRetryLabel,
  marketEntryRetrySummary,
  type MarketEntryRetryIntent,
} from '@/lib/projection/marketEntryRetry'
import { newActionAttemptId } from '@/lib/telemetry'
import { useAccountsStore } from '@/stores/accounts'
import { useGatewayStore } from '@/stores/gateway'

// One tap to send a market entry that got no fill again at the current
// price (backend docs/venue-rejections-2026-11.md decision 3). The first tap
// asks the node for a fresh plan; the button then shows the new worst price
// and sends on the second tap. The plan is refreshed while it is shown and
// dropped after a minute, so the price on the button is never old. Trad
// never retries on its own.
const props = defineProps<{ commandId: string; intent: MarketEntryRetryIntent }>()

const PRICE_REFRESH_MS = 5_000
const PRICE_HOLD_MS = 60_000

type RetryState =
  | { kind: 'idle' }
  | { kind: 'pricing' }
  | { kind: 'priced'; preview: CommandPreview }
  | { kind: 'refused'; reason: string }

const accounts = useAccountsStore()
const gateway = useGatewayStore()
const submission = useEngineCommandSubmission()
const state = ref<RetryState>({ kind: 'idle' })
const sent = computed(() => retriedCommandIds.has(props.commandId))
const summary = computed(() => marketEntryRetrySummary(props.intent))
const actionAttemptId = ref(newActionAttemptId())
let refreshTimer: number | null = null
let holdTimer: number | null = null
let generation = 0

function accountId(): string {
  return accounts.selectedAccountId ?? ''
}

async function price(): Promise<void> {
  const current = ++generation
  const readiness = gateway.newRiskReadiness(accountId(), props.intent.parameters.symbol)
  if (!readiness.ready) {
    state.value = { kind: 'refused', reason: readiness.reason ?? 'The account cannot trade now.' }
    return
  }
  if (state.value.kind !== 'priced') state.value = { kind: 'pricing' }
  try {
    const outcome = await gateway.previewCommand(
      props.intent,
      accountId(),
      undefined,
      actionAttemptId.value,
    )
    if (current !== generation) return
    state.value =
      outcome.kind === 'ready'
        ? { kind: 'priced', preview: outcome.preview }
        : { kind: 'refused', reason: outcome.rejection.reason }
  } catch (error) {
    if (current !== generation) return
    state.value = {
      kind: 'refused',
      reason: error instanceof Error ? error.message : String(error),
    }
  }
  if (state.value.kind !== 'priced') stopTimers()
}

function start(): void {
  stopTimers()
  submission.clearSubmissionError()
  actionAttemptId.value = newActionAttemptId()
  refreshTimer = window.setInterval(() => void price(), PRICE_REFRESH_MS)
  holdTimer = window.setTimeout(stop, PRICE_HOLD_MS)
  void price()
}

function stop(): void {
  generation += 1
  stopTimers()
  state.value = { kind: 'idle' }
}

function stopTimers(): void {
  if (refreshTimer !== null) window.clearInterval(refreshTimer)
  if (holdTimer !== null) window.clearTimeout(holdTimer)
  refreshTimer = null
  holdTimer = null
}

async function send(): Promise<void> {
  if (state.value.kind !== 'priced' || submission.submitting.value) return
  stopTimers()
  const accepted = await submission.submit(
    { accountId: accountId(), intent: props.intent },
    actionAttemptId.value,
  )
  if (accepted) retriedCommandIds.add(props.commandId)
  // sent or not, the shown price is spent; a new try prices afresh
  stop()
}

onBeforeUnmount(() => {
  generation += 1
  stopTimers()
})
</script>

<template>
  <div class="trade-retry" data-testid="trade-retry">
    <p v-if="sent" class="retry-sent">Sent again at the current price.</p>
    <template v-else>
      <div class="retry-row">
        <button
          v-if="state.kind === 'priced'"
          class="btn btn-xs btn-primary"
          type="button"
          data-testid="trade-retry-send"
          :disabled="submission.submitting.value"
          @click.stop="send"
        >
          {{ submission.submitting.value ? 'Sending…' : marketEntryRetryLabel(state.preview) }}
        </button>
        <button
          v-else
          class="btn btn-xs"
          type="button"
          data-testid="trade-retry-price"
          :disabled="state.kind === 'pricing'"
          @click.stop="start"
        >
          {{ state.kind === 'pricing' ? 'Pricing…' : 'Retry at current price' }}
        </button>
        <button
          v-if="state.kind === 'priced' && !submission.submitting.value"
          class="btn btn-xs"
          type="button"
          @click.stop="stop"
        >
          cancel
        </button>
        <span class="retry-summary">{{ summary }}</span>
      </div>
      <p v-if="state.kind === 'refused'" class="retry-error">
        <FailureReason :reason="state.reason" />
      </p>
      <p v-if="submission.submissionError.value" class="retry-error">
        <FailureReason :reason="submission.submissionError.value" />
      </p>
    </template>
  </div>
</template>

<style scoped>
.trade-retry {
  padding: 0.35rem 0.75rem;
  font-size: 12px;
  line-height: 1.4;
  border-bottom: 1px solid var(--border-subtle);
}
.retry-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.5rem;
}
.retry-row .btn {
  flex: none;
  text-transform: none;
}
.retry-summary {
  min-width: 0;
  color: var(--fg-muted);
  overflow-wrap: anywhere;
}
.retry-sent,
.retry-error {
  margin: 0.3rem 0 0;
}
.retry-sent {
  margin: 0;
  color: var(--fg-muted);
}
.retry-error {
  color: var(--state-error);
}
@media (max-width: 760px) {
  .trade-retry {
    padding: 0.3rem 0.4rem;
  }
}
</style>
