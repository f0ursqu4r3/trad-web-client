<script setup lang="ts">
import { Plus, Trash2 } from 'lucide-vue-next'

import FormField from '@/components/forms/FormField.vue'
import PriceDistancePresets from '@/components/forms/PriceDistancePresets.vue'
import StopPricePresets from '@/components/forms/StopPricePresets.vue'
import { newTakeProfit } from '@/lib/engineCommands/form'
import { labelWithUnit, type MarketUnits } from '@/lib/engineCommands/marketUnits'
import type { TradeTicketDraft } from '@/lib/trader/tradeTicketDraft'

const props = defineProps<{
  units: MarketUnits
  accountId: string
  // Hedge-mode venues close with reduce-only orders. On Hyperliquid each Trad
  // trade keeps its own stop and TP, so they are plain orders sized to the trade.
  reduceOnlyExits: boolean
}>()
const draft = defineModel<TradeTicketDraft>({ required: true })

function addTakeProfit(): void {
  if (draft.value.protection.takeProfits.length >= (draft.value.entryType === 'trailing' ? 1 : 20))
    return
  const row = newTakeProfit()
  const existing = draft.value.protection.takeProfits
  if (existing.length === 1 && existing[0]?.allocationKind === 'full_remaining') {
    existing[0].allocationKind = 'fraction'
    existing[0].allocationValue = '50'
    row.allocationKind = 'fraction'
    row.allocationValue = '50'
  }
  existing.push(row)
}

function removeTakeProfit(id: string): void {
  draft.value.protection.takeProfits = draft.value.protection.takeProfits.filter(
    (row) => row.id !== id,
  )
}
</script>

<template>
  <section class="ticket-protection">
    <div class="protection-heading">
      <div>
        <span>Position protection</span>
        <small>SL is stop market · TP is resting limit</small>
      </div>
      <button
        class="btn btn-sm btn-ghost"
        data-telemetry-field="take_profit_count"
        type="button"
        :disabled="draft.entryType === 'trailing' && draft.protection.takeProfits.length >= 1"
        @click="addTakeProfit"
      >
        <Plus :size="11" /> Add TP
      </button>
    </div>

    <label class="stop-toggle">
      <input
        v-model="draft.protection.stopLoss.enabled"
        data-telemetry-field="stop_loss_enabled"
        type="checkbox"
        :disabled="draft.entryType === 'trailing'"
      />
      Protective stop market
      <span>{{ draft.entryType === 'trailing' ? 'required for trailing' : 'recommended' }}</span>
    </label>
    <FormField
      v-if="draft.protection.stopLoss.enabled"
      :label="labelWithUnit('Stop-loss price', units.quote)"
      :help="
        props.reduceOnlyExits
          ? 'Triggers a reduce-only market exit sized to this trade.'
          : 'Triggers a market exit sized to this trade. It is not reduce-only, so a long and a short on this coin each keep their own stop.'
      "
      telemetry-field="stop_loss_price"
      required
    >
      <input
        v-model="draft.protection.stopLoss.triggerPrice"
        class="input"
        inputmode="decimal"
        required
      />
      <StopPricePresets
        v-model="draft.protection.stopLoss.triggerPrice"
        :account-id="accountId"
        :symbol="draft.symbol"
        :position-side="draft.positionSide"
      />
    </FormField>

    <div
      v-for="(takeProfit, index) in draft.protection.takeProfits"
      :key="takeProfit.id"
      class="tp-row"
    >
      <FormField
        :label="labelWithUnit(`Take-profit ${index + 1}`, units.quote)"
        :help="
          props.reduceOnlyExits
            ? 'A reduce-only limit order sized to this trade.'
            : 'A plain limit order sized to this trade. It is not reduce-only.'
        "
        telemetry-field="take_profit_price"
        required
      >
        <input v-model="takeProfit.triggerPrice" class="input" inputmode="decimal" required />
        <PriceDistancePresets
          v-model="takeProfit.triggerPrice"
          :account-id="accountId"
          :symbol="draft.symbol"
          :position-side="draft.positionSide"
          purpose="take_profit"
        />
      </FormField>
      <FormField
        v-if="draft.entryType !== 'trailing'"
        label="Close amount"
        telemetry-field="take_profit_allocation_kind"
        required
      >
        <select v-model="takeProfit.allocationKind" class="input">
          <option value="full_remaining">Full remainder</option>
          <option value="fraction">Percent</option>
          <option value="exact_base">Base quantity</option>
        </select>
      </FormField>
      <FormField
        v-if="draft.entryType !== 'trailing' && takeProfit.allocationKind !== 'full_remaining'"
        :label="takeProfit.allocationKind === 'fraction' ? 'Percent' : 'Base quantity'"
        telemetry-field="take_profit_allocation_value"
        required
      >
        <input v-model="takeProfit.allocationValue" class="input" inputmode="decimal" required />
      </FormField>
      <button
        class="btn icon-btn remove-tp"
        data-telemetry-field="take_profit_count"
        type="button"
        title="Remove take profit"
        @click="removeTakeProfit(takeProfit.id)"
      >
        <Trash2 :size="12" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.ticket-protection {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border-normal);
}
.protection-heading,
.stop-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.protection-heading > div {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
}
.protection-heading span {
  color: var(--fg);
  font-size: 11px;
  text-transform: uppercase;
}
.protection-heading small {
  color: var(--fg-muted);
  font-size: 10px;
}
.stop-toggle {
  justify-content: flex-start;
  color: var(--fg-muted);
  font-size: 11px;
}
.stop-toggle span {
  color: var(--state-success);
  font-size: 9px;
  text-transform: uppercase;
}
.tp-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(105px, 0.7fr) 28px;
  align-items: end;
  gap: 0.45rem;
  padding-top: 0.55rem;
  border-top: 1px solid var(--border-subtle);
}
.tp-row > :nth-child(3):not(.remove-tp) {
  grid-column: 1 / 3;
}
.remove-tp {
  align-self: end;
}
@media (max-width: 520px) {
  .tp-row {
    grid-template-columns: 1fr 28px;
  }
  .tp-row > :not(.remove-tp) {
    grid-column: 1;
  }
  .remove-tp {
    grid-column: 2;
    grid-row: 1;
  }
}
</style>
