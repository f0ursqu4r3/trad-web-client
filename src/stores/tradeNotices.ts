import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import {
  browserNoticeStorage,
  dismissNotice,
  readDismissedNotices,
} from '@/lib/projection/tradeNoticeDismissals'

// The trade notices this browser has dismissed (tradeNoticeDismissals.ts).
export const useTradeNoticesStore = defineStore('tradeNotices', () => {
  const storage = browserNoticeStorage()
  const ids = ref<string[]>(readDismissedNotices(storage))
  const dismissed = computed(() => new Set(ids.value))

  function dismiss(id: string): void {
    ids.value = dismissNotice(storage, ids.value, id)
  }

  return { dismissed, dismiss }
})
