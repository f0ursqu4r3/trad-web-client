import {
  orderRequestCloses,
  type CloseWorkflowProjection,
  type CommandProjection,
  type ExecutionProjection,
  type NativeProtectionProjection,
  type OrderProjection,
  type OwnedExposureProjection,
  type ProtectionAmendmentProjection,
} from '../gateway/index.ts'
import { isExactZero } from '../exactDecimalMath.ts'
import { orderNeedsReconciliation, presentedProtectionStatus } from './confirmation.ts'
import { isNoFillReason } from './failureReason.ts'
import { commandKindLabel } from './presentation.ts'
import type { TradeEntryOutcome, TradeNotice } from './tradeWorkspaceTypes.ts'
import { terminalLifecycle } from './tradeWorkspaceValues.ts'

// The rows of one trade that its failures are judged from.
export interface TradeFailureRows {
  primaryCommand: CommandProjection
  commands: CommandProjection[]
  orders: OrderProjection[]
  executions: ExecutionProjection[]
  closeWorkflows: CloseWorkflowProjection[]
  amendments: ProtectionAmendmentProjection[]
  exposure: OwnedExposureProjection | null
}

// Failures that are history, not trouble: listed as notices or as the entry
// outcome, and skipped by tradeAttention.
export interface TradeFailureEvents {
  commandIds: Set<string>
  orderIds: Set<string>
  notices: TradeNotice[]
  entryOutcome: TradeEntryOutcome | null
}

// Commands that only try to change a trade. When one fails with nothing
// filled, the trade is as it was. Entries other than the trade's own are
// adds. Re-arm, modify, replace, trailing-entry steps and account
// configuration are not here: their failure can leave something half done
// that the projection does not show, so they stay attention.
const EVENT_COMMAND_KINDS = new Set([
  'close_exposure',
  'flatten',
  'cancel_order',
  'cancel_chase',
  'cancel_entry_work',
  'cancel_trailing_entry',
  'amend_protection',
  'place_order',
  'place_execution_group',
  'place_chase',
])

const EVENT_ACTIONS: Record<string, string> = {
  close_exposure: 'Close',
  flatten: 'Flatten',
  cancel_order: 'Cancel',
  cancel_chase: 'Cancel',
  cancel_entry_work: 'Cancel',
  cancel_trailing_entry: 'Cancel',
  amend_protection: 'Protection change',
  place_order: 'Add',
  place_execution_group: 'Add',
  place_chase: 'Add',
}

// Red means now (owner, 2026-11-24; backend docs/venue-rejections-2026-11.md
// decision 5). A trade is `attention` only for what is true now and needs
// action, checked in this order:
//   1. the engine blocks the trade's coin;
//   2. a command of the trade is reconciliation_required, or failed in a way
//      the projection cannot show to be over (below);
//   3. an order needs reconciliation (a cancel being confirmed does not), or
//      carries a failure reason and is not a finished, unfilled event;
//   4. the protection is failed_unprotected or reconciliation_required (not
//      the brief wait while it is resized after a fill).
// A failure is an event, not attention, only when the projection shows it
// changed nothing:
//   - a failed close, flatten, cancel, add or protection change (not the
//     trade's own entry) whose own orders (`command_id`, and its close
//     workflow's close order) all ended unfilled and out of reconciliation,
//     with no fill on any of them; for a protection change, its amendment
//     row failed having applied no step. It becomes a notice on the trade.
//   - a finished order with a failure reason and no fill, whose command did
//     not fail some other way. A notice too.
//   - the trade's own entry, when nothing filled and nothing is left working
//     (no exposure, every order finished or empty): the trade is closed with
//     the entry outcome "not filled" or "rejected" and its reason.
// Everything else that failed stays attention: a failed entry with fills, a
// close that partly filled before failing, a failed order with fills, and
// the kinds missing from EVENT_COMMAND_KINDS. Coin blocks, reconciliation
// and flagged protection are never softened by any of this.
export function tradeAttention(
  commands: CommandProjection[],
  orders: OrderProjection[],
  protection: NativeProtectionProjection | null,
  coinBlockedReason: string | null,
  events: TradeFailureEvents,
): string | null {
  if (coinBlockedReason !== null) return coinBlockedReason
  const failedCommand = commands.find(
    (row) =>
      row.lifecycle === 'reconciliation_required' ||
      (row.lifecycle === 'failed' && !events.commandIds.has(row.command_id)),
  )
  if (failedCommand !== undefined) {
    return (
      failedCommand.failure_reason ?? `${commandKindLabel(failedCommand.accepted.kind)} failed.`
    )
  }
  const blockedOrder = orders.find(
    (row) =>
      orderNeedsReconciliation(row) ||
      (row.failure_reason !== null && !events.orderIds.has(row.order_id)),
  )
  if (blockedOrder !== undefined) {
    return (
      blockedOrder.blocking_reason ?? blockedOrder.failure_reason ?? 'Order requires attention.'
    )
  }
  const protectionStatus = protection === null ? null : presentedProtectionStatus(protection)
  if (protectionStatus === 'failed_unprotected' || protectionStatus === 'reconciliation_required') {
    return protection?.failure_reason ?? 'Protection requires attention.'
  }
  return null
}

export function tradeFailureEvents(rows: TradeFailureRows): TradeFailureEvents {
  const events: TradeFailureEvents = {
    commandIds: new Set(),
    orderIds: new Set(),
    notices: [],
    entryOutcome: entryOutcome(rows),
  }
  if (events.entryOutcome !== null) {
    events.commandIds.add(rows.primaryCommand.command_id)
    for (const order of rows.orders) {
      if (order.command_id === rows.primaryCommand.command_id) events.orderIds.add(order.order_id)
    }
  }
  for (const command of rows.commands) {
    if (command.lifecycle !== 'failed' || !failedCommandChangedNothing(command, rows)) continue
    const own = commandOrderIds(command, rows)
    events.commandIds.add(command.command_id)
    for (const id of own) events.orderIds.add(id)
    events.notices.push({
      id: `command:${command.command_id}`,
      action: EVENT_ACTIONS[command.accepted.kind] ?? commandKindLabel(command.accepted.kind),
      at: command.accepted_at,
      reason:
        command.failure_reason ??
        rows.orders.find((row) => own.has(row.order_id) && row.failure_reason !== null)
          ?.failure_reason ??
        'The venue did not accept it.',
    })
  }
  const commandsById = new Map(rows.commands.map((row) => [row.command_id, row]))
  for (const order of rows.orders) {
    if (order.failure_reason === null || events.orderIds.has(order.order_id)) continue
    if (commandsById.get(order.command_id)?.lifecycle === 'failed') continue
    if (!endedUnfilled(order) || hasFills(rows.executions, new Set([order.order_id]))) continue
    events.orderIds.add(order.order_id)
    events.notices.push({
      id: `order:${order.order_id}`,
      action: orderAction(order, rows.primaryCommand),
      at: commandsById.get(order.command_id)?.accepted_at ?? rows.primaryCommand.accepted_at,
      reason: order.failure_reason,
    })
  }
  events.notices.sort((left, right) => left.at - right.at || left.id.localeCompare(right.id))
  return events
}

// The entry ended with nothing filled and nothing left working, and it says
// why. "Not filled" when the venue had nothing to match at the limit or the
// entry expired; "rejected" when the venue refused it for another reason.
function entryOutcome(rows: TradeFailureRows): TradeEntryOutcome | null {
  const primary = rows.primaryCommand
  if (rows.exposure !== null || !terminalLifecycle(primary.lifecycle)) return null
  if (rows.executions.length > 0) return null
  const entryOrders = rows.orders.filter((row) => row.command_id === primary.command_id)
  const finished = rows.orders.every(
    (row) =>
      isExactZero(row.filled_quantity) &&
      !orderNeedsReconciliation(row) &&
      (row.terminal || isExactZero(row.target_quantity)),
  )
  if (!finished) return null
  const orderReason = entryOrders.find((row) => row.failure_reason !== null)?.failure_reason ?? null
  const reason =
    primary.lifecycle === 'failed'
      ? (primary.failure_reason ??
        orderReason ??
        `${commandKindLabel(primary.accepted.kind)} failed.`)
      : orderReason
  if (reason === null) return null
  const noMatch = isNoFillReason(reason)
  const rejected = entryOrders.some((row) => row.lifecycle === 'rejected')
  return { kind: rejected && !noMatch ? 'rejected' : 'not_filled', reason }
}

function failedCommandChangedNothing(command: CommandProjection, rows: TradeFailureRows): boolean {
  if (command.command_id === rows.primaryCommand.command_id) return false
  if (!EVENT_COMMAND_KINDS.has(command.accepted.kind)) return false
  if (command.accepted.kind === 'amend_protection') {
    const amendment = rows.amendments.find((row) => row.command_id === command.command_id)
    return amendment?.lifecycle === 'failed' && amendment.completed_steps === 0
  }
  const own = commandOrderIds(command, rows)
  const ordersEnded = rows.orders.every((row) => !own.has(row.order_id) || endedUnfilled(row))
  return ordersEnded && !hasFills(rows.executions, own)
}

function commandOrderIds(command: CommandProjection, rows: TradeFailureRows): Set<string> {
  const ids = new Set(
    rows.orders.filter((row) => row.command_id === command.command_id).map((row) => row.order_id),
  )
  for (const workflow of rows.closeWorkflows) {
    if (workflow.command_id === command.command_id) ids.add(workflow.close_order_id)
  }
  return ids
}

function endedUnfilled(order: OrderProjection): boolean {
  return order.terminal && !order.reconciliation_required && isExactZero(order.filled_quantity)
}

function hasFills(executions: ExecutionProjection[], orderIds: Set<string>): boolean {
  return executions.some((row) => row.order !== null && orderIds.has(row.order.order_id))
}

function orderAction(order: OrderProjection, primary: CommandProjection): string {
  if (orderRequestCloses(order.current_request)) return 'Close order'
  return order.command_id === primary.command_id ? 'Entry order' : 'Add'
}
