<script setup lang="ts">
import { computed } from 'vue'

import { failureReasonParts } from '@/lib/projection/failureReason'

// A failure reason: Trad's plain words for a known Hyperliquid refusal, with
// the venue's own text kept on a smaller line under them. Other reasons show
// whole, as they always did.
const props = defineProps<{ reason: string }>()
const parts = computed(() => failureReasonParts(props.reason))
</script>

<template>
  <span class="failure-reason">
    <span class="failure-message">{{ parts.message }}</span>
    <small v-if="parts.venue" class="failure-venue" data-testid="failure-venue">
      {{ parts.venue }}
    </small>
  </span>
</template>

<style scoped>
.failure-reason {
  min-width: 0;
  overflow-wrap: anywhere;
}
.failure-venue {
  display: block;
  margin-top: 0.15rem;
  color: var(--fg-muted);
  font-size: 0.9em;
  font-weight: 400;
  line-height: 1.35;
}
</style>
