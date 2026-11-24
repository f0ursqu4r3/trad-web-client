<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'

import {
  agentExpiryNotices,
  agentExpiryPromptNotices,
  agentPromptLaterMs,
  browserPromptLaterStorage,
  readPromptLater,
  writePromptLater,
  type AgentExpiryAccount,
} from '@/lib/agentExpiry'

// Blocks the terminal in the last 3 days before a Hyperliquid agent key
// expires, and after it: what stops working and a way to renew. "Later"
// hides it for a few hours (one hour once new trades are refused); it comes
// back after that, and whenever Trad is opened again. The banner
// (AgentExpiryNotice) stays on screen meanwhile.
const props = defineProps<{ accounts: readonly AgentExpiryAccount[] }>()

const storage = browserPromptLaterStorage()
const laterUntil = ref<Record<string, number>>(readPromptLater(storage))
const now = ref(Date.now())
const dialog = ref<HTMLElement | null>(null)
let timer: number | null = null
onMounted(() => {
  timer = window.setInterval(() => (now.value = Date.now()), 30_000)
})
onBeforeUnmount(() => {
  if (timer !== null) window.clearInterval(timer)
})

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const shown = computed(() =>
  agentExpiryPromptNotices(
    agentExpiryNotices(props.accounts, now.value, (ms) => timeFormat.format(ms)),
    laterUntil.value,
    now.value,
  ),
)
const expired = computed(() => shown.value.some((notice) => notice.state === 'expired'))

watch(
  () => shown.value.length > 0,
  async (open) => {
    if (!open) return
    await nextTick()
    dialog.value?.querySelector<HTMLElement>('.agent-prompt__renew')?.focus()
  },
  { immediate: true },
)

function later(): void {
  const next = { ...laterUntil.value }
  for (const notice of shown.value) {
    next[notice.accountId] = Date.now() + agentPromptLaterMs(notice)
  }
  laterUntil.value = next
  writePromptLater(storage, next)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="shown.length > 0" class="agent-prompt-backdrop" data-testid="agent-expiry-prompt">
      <section
        ref="dialog"
        class="agent-prompt"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="agent-prompt-title"
        :data-state="shown[0]!.state"
      >
        <h2 id="agent-prompt-title">
          {{ expired ? 'Hyperliquid key expired' : 'Hyperliquid key expiring' }}
        </h2>
        <div
          v-for="notice in shown"
          :key="notice.accountId"
          class="agent-prompt__account"
          :class="`agent-prompt__account--${notice.severity}`"
        >
          <p class="agent-prompt__label">{{ notice.label }}</p>
          <p class="agent-prompt__title">{{ notice.title }}</p>
          <p>{{ notice.detail }}</p>
          <RouterLink
            :to="`/settings/accounts/${notice.accountId}/authorization?renew=1`"
            class="btn btn-primary agent-prompt__renew"
            >Renew now</RouterLink
          >
        </div>
        <footer>
          <button type="button" class="btn btn-ghost-neutral" @click="later">Later</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.agent-prompt-backdrop {
  position: fixed;
  z-index: 9000;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgb(0 0 0 / 60%);
}
.agent-prompt {
  display: flex;
  width: 100%;
  max-width: 34rem;
  max-height: calc(100dvh - 2rem);
  flex-direction: column;
  gap: 0.9rem;
  overflow-y: auto;
  padding: 1.1rem 1.2rem;
  color: var(--fg);
  background: var(--surface-raised);
  border: 1px solid var(--border-strong);
  box-shadow: 0 12px 40px rgb(0 0 0 / 35%);
}
.agent-prompt h2 {
  margin: 0;
  color: var(--fg-strong);
  font-size: 17px;
  font-weight: 650;
}
.agent-prompt__account {
  --_tone: var(--state-warning);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.4rem;
  padding-left: 0.75rem;
  font-size: 13px;
  line-height: 1.5;
  border-left: 3px solid var(--_tone);
}
.agent-prompt__account--error {
  --_tone: var(--state-error);
}
.agent-prompt__account p {
  margin: 0;
}
.agent-prompt__label {
  color: var(--fg-muted);
  font-size: 12px;
}
.agent-prompt__title {
  color: var(--fg-strong);
  font-weight: 600;
}
.agent-prompt__renew {
  margin-top: 0.2rem;
}
.agent-prompt footer {
  display: flex;
  justify-content: flex-end;
}
</style>
