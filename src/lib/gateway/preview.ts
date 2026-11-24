import type {
  ExactDecimal,
  PlaceChaseIntent,
  PlaceOrderIntent,
  PlaceTrailingEntryIntent,
  PositionSideIntent,
} from './intent.ts'

export type BrowserPreviewIntent =
  | { kind: 'place_order'; parameters: PlaceOrderIntent }
  | { kind: 'place_chase'; parameters: PlaceChaseIntent }
  | { kind: 'place_trailing_entry'; parameters: PlaceTrailingEntryIntent }

export type PreviewKind = 'order' | 'chase' | 'trailing_entry'
export type PreviewPriceSource =
  | 'best_bid'
  | 'best_ask'
  | 'limit'
  | 'trailing_entry_reference'
  | 'adverse_entry_execution_bound'

export interface ExecutionChildPreview {
  base_quantity: ExactDecimal
  quote_notional: ExactDecimal
}

export type PriceRulePreview =
  | { kind: 'fixed_tick'; tick: ExactDecimal }
  | { kind: 'hyperliquid_perpetual'; size_decimals: number }

export interface InstrumentRulePreview {
  price: PriceRulePreview
  quantity_step: ExactDecimal
  minimum_order_quantity: ExactDecimal
  maximum_order_quantity: ExactDecimal | null
  minimum_order_notional: ExactDecimal | null
  observed_at_ms: number
}

export interface CommandPreview {
  kind: PreviewKind
  symbol: string
  position_side: PositionSideIntent
  decision_price: ExactDecimal
  price_source: PreviewPriceSource
  market_observed_at_ms: number | null
  raw_base_quantity: ExactDecimal
  normalized_base_quantity: ExactDecimal
  normalized_quote_notional: ExactDecimal
  fee_risk?: FeeRiskPreview
  children: ExecutionChildPreview[]
  instrument: InstrumentRulePreview
  warnings: string[]
  // The worst price a market entry on Hyperliquid may fill at: its IOC
  // limit, above the ask for a long, below the bid for a short. Absent for
  // every other order.
  market_limit_price?: ExactDecimal
}

export interface FeeRiskPreview {
  requested_risk: ExactDecimal
  planned_price_loss: ExactDecimal
  expected_entry_fee: ExactDecimal
  expected_stop_exit_fee: ExactDecimal
  total_planned_loss: ExactDecimal
  expected_entry_fee_rate: ExactDecimal
  expected_stop_exit_fee_rate: ExactDecimal
  policy_source: string
  policy_version: number
  all_in_target_tenths_bps: number
  evidence_observed_at_ms: number | null
  evidence_valid_until_ms: number | null
}

export type PreviewPlanningRejectionCode =
  | 'wrong_side_stop'
  | 'wrong_side_take_profit'
  | 'missing_stop_for_risk_sizing'
  | 'zero_entry_stop_distance'
  | 'below_minimum_order'
  | 'above_maximum_order'
  | 'invalid_price_precision'
  | 'stale_market_evidence'
  | 'missing_market_evidence'
  | 'account_policy_barrier'
  | 'fee_evidence_unavailable'
  | 'invalid_intent'
  | 'limit_price_out_of_band'
  | 'stop_below_minimum_order'
  | 'unknown'

export interface BrowserPreviewRejection {
  code:
    | 'invalid_intent'
    | 'unauthorized'
    | 'account_unavailable'
    | 'routing_changed'
    | 'planning_failed'
  reason_code?: PreviewPlanningRejectionCode
  reason: string
  retryable: boolean
}

export type BrowserPreviewOutcome =
  | { kind: 'ready'; preview: CommandPreview }
  | { kind: 'rejected'; rejection: BrowserPreviewRejection }
