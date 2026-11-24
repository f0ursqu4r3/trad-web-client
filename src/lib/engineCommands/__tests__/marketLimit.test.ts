import assert from 'node:assert/strict'
import test from 'node:test'

import { marketLimitLabel } from '../marketLimit.ts'

test('a market buy fills up to its limit', () => {
  assert.equal(
    marketLimitLabel({ position_side: 'long', market_limit_price: '149.42' }),
    'Fills up to 149.42',
  )
})

test('a market sell fills down to its limit', () => {
  assert.equal(
    marketLimitLabel({ position_side: 'short', market_limit_price: '149.42' }),
    'Fills down to 149.42',
  )
})

test('the limit keeps every digit and groups thousands like other exact prices', () => {
  assert.equal(
    marketLimitLabel({ position_side: 'long', market_limit_price: '63906.5' }),
    'Fills up to 63,906.5',
  )
  assert.equal(
    marketLimitLabel({ position_side: 'short', market_limit_price: '0.000012345' }),
    'Fills down to 0.000012345',
  )
})

test('no market limit, no label', () => {
  assert.equal(marketLimitLabel({ position_side: 'long' }), null)
  assert.equal(marketLimitLabel({ position_side: 'long', market_limit_price: '' }), null)
  assert.equal(marketLimitLabel(null), null)
})
