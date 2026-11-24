import type {
  CommandProjection,
  ChasePriceRiskState,
  ExecutionProjection,
  ExternalOrderProjection,
  NativeProtectionProjection,
  OrderProjection,
  OwnedExposureProjection,
  PositionProjection,
  PositionSide,
} from '../gateway/index.ts'

export type ManagedTradeLifecycle =
  | 'entering'
  | 'active'
  | 'closing'
  | 'attention'
  | 'taken_over'
  | 'closed'

// A finished action on the trade that failed and changed nothing: shown as a
// plain line on the card until the client dismisses it (tradeAttention.ts).
export interface TradeNotice {
  // `command:<id>` or `order:<id>`; the key a dismissal is stored under.
  id: string
  // What failed, in a word or two: "Close", "Cancel", "Add".
  action: string
  // When the failed action was asked for.
  at: number
  reason: string
}

// An entry that ended with nothing filled and nothing left working.
export interface TradeEntryOutcome {
  kind: 'not_filled' | 'rejected'
  reason: string
}

export interface ManagedTradeView {
  tradeId: string
  scopeId: string
  symbol: string
  side: PositionSide
  entryLabel: string
  lifecycle: ManagedTradeLifecycle
  // Only what is wrong now and needs action; history goes to `notices`.
  attentionReason: string | null
  notices: TradeNotice[]
  entryOutcome: TradeEntryOutcome | null
  createdAt: number
  primaryCommand: CommandProjection
  commands: CommandProjection[]
  position: PositionProjection | null
  exposure: OwnedExposureProjection | null
  orders: OrderProjection[]
  entryOrders: OrderProjection[]
  closeOrders: OrderProjection[]
  executions: ExecutionProjection[]
  protection: NativeProtectionProjection | null
  plannedRisk: string | null
  chasePriceRisk: ChasePriceRiskState | null
  initialPlannedLoss: string | null
  currentStopExposure: string | null
  requestedQuantity: string | null
  filledQuantity: string
  remainingQuantity: string
  averageEntryPrice: string | null
  pnlAsset: string | null
  pnlEvidenceComplete: boolean
  realizedPnl: Map<string, string>
  venueRealizedPnl: Map<string, string>
  netAfterFees: Map<string, string>
  totalFees: Map<string, string>
  builderFees: Map<string, string>
  pinnedAllInTargetTenthsBps: number | null
  pinnedFeeSource: string | null
  pinnedFeePolicyVersion: number | null
}

export interface WorkspacePositionView {
  position: PositionProjection
  tradeIds: string[]
}

export interface WorkspaceOrderView {
  id: string
  symbol: string
  side: string
  purpose: string
  execution: string
  remainingQuantity: string
  price: string | null
  lifecycle: string
  tradeId: string | null
  managed: boolean
  order: OrderProjection | null
  externalOrder: ExternalOrderProjection | null
}

export interface TradeWorkspaceProjection {
  activeTrades: ManagedTradeView[]
  closedTrades: ManagedTradeView[]
  positions: WorkspacePositionView[]
  openOrders: WorkspaceOrderView[]
}

export interface TradeSeed {
  scopeId: string
  primaryCommand: CommandProjection
}
