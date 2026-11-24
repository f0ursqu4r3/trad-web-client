import type { TradeNotice } from './tradeWorkspaceTypes.ts'

// Trade notices the client dismissed, by notice id, in this browser. A
// notice stays on its trade until dismissed; it is never hidden on a timer.
// Ids only, no amounts. Only the newest MAX_DISMISSED are kept: an older one
// falling out shows its notice again, which is the safe side.

const STORAGE_KEY = 'trad:dismissed-trade-notices'
const MAX_DISMISSED = 500

export interface NoticeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function browserNoticeStorage(): NoticeStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readDismissedNotices(storage: NoticeStorage | null): string[] {
  if (storage === null) return []
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
  } catch {
    return []
  }
}

// The new list (`current` plus `id`). Storing it may fail (private mode,
// full storage); the dismissal then lasts until the page reloads.
export function dismissNotice(
  storage: NoticeStorage | null,
  current: readonly string[],
  id: string,
): string[] {
  const ids = [...current.filter((row) => row !== id), id].slice(-MAX_DISMISSED)
  if (storage === null) return ids
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(ids))
  } catch {
    // Kept in memory only.
  }
  return ids
}

export function visibleTradeNotices(
  notices: readonly TradeNotice[],
  dismissed: ReadonlySet<string>,
): TradeNotice[] {
  return notices.filter((notice) => !dismissed.has(notice.id))
}
