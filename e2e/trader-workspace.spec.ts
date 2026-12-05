import { expect, test } from './support/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://api.hyperliquid.xyz/info', async (route) => {
    const request = route.request().postDataJSON() as { type?: string }
    if (request.type === 'activeAssetData') {
      const lowMargin = new URL(page.url()).searchParams.has('low_margin')
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          leverage: { type: 'cross', value: 1 },
          availableToTrade: lowMargin ? ['10', '10'] : ['100000', '100000'],
          maxTradeSzs: lowMargin ? ['0.0001', '0.0001'] : ['10', '10'],
        }),
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        universe: [
          { name: 'BTC', szDecimals: 5 },
          { name: 'ETH', szDecimals: 4 },
          { name: 'SOL', szDecimals: 2 },
        ],
      }),
    })
  })
  await page.route('**/auth/session', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ authenticated: false }),
    })
  })
  await page.goto('/e2e/trader-workspace')
})

test('presents managed trades instead of a primary command list', async ({ page }) => {
  const workspace = page.getByTestId('trader-workspace')
  const cards = workspace.getByTestId('managed-trade-card')

  await expect(
    page.getByRole('button', { name: /switch trading account: krio demo/i }),
  ).toBeVisible()
  await expect(page.getByTestId('account-identity-rail')).toContainText(/Krio demo/i)
  await expect(cards).toHaveCount(3)
  await expect(cards.filter({ hasText: 'BTC' })).toContainText('active')
  await expect(cards.filter({ hasText: 'SOL' })).toContainText('entering')
  await expect(cards.filter({ hasText: 'ETH' })).toContainText('SL 1,800.125')
  await expect(cards.filter({ hasText: 'ETH' })).toContainText('1 TP')
  await expect(workspace.getByText('outside Trad')).toBeVisible()
  await expect(workspace.getByRole('button', { name: 'All 3', exact: true })).toBeVisible()
  await expect(cards.locator('time')).toHaveCount(3)
  const ethTradeId = cards
    .filter({ hasText: 'ETH' })
    .getByRole('button', { name: 'Copy trade ID 30000000-0000-4000-8000-000000000001' })
  await expect(ethTradeId).toHaveText('#30000000')
  await expect(ethTradeId).toHaveAttribute(
    'title',
    'Copy full trade ID 30000000-0000-4000-8000-000000000001',
  )

  const metricLabels = await cards
    .filter({ hasText: 'ETH' })
    .locator('.trade-metrics > div > span')
    .allTextContents()
  expect(metricLabels.map((label) => label.trim())).toEqual([
    'Entry avg',
    'Filled / req.',
    'Managed rem.',
    'P&L · USDC',
    'Risk · USDC',
    'Fees · USDC',
    'Pinned all-in',
  ])
  await expect(cards.filter({ hasText: 'ETH' }).locator('.metric-pnl')).toContainText(
    'Realized net',
  )
  await expect(cards.filter({ hasText: 'ETH' }).locator('.metric-pnl')).toContainText('Live net')
})

test('trade fees show what was charged, split by leg, apart from risk estimates', async ({
  page,
}) => {
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const fees = eth.getByTestId('trade-fees')
  await expect(fees).toContainText('Total')
  await expect(fees).toContainText('0.004835')
  await expect(fees).toContainText('Entry0.003169 + 0.001667')
  await expect(fees).toContainText('Exit-')
  await expect(eth.getByTestId('trade-fees-approx')).toHaveCount(0)

  await page.goto('/e2e/trader-workspace?fees_approx=1&chase_fee_risk=1')
  const approxEth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(approxEth.getByTestId('trade-fees')).toContainText('Exit0.0019 + 0.0011')
  await expect(approxEth.getByTestId('trade-fees')).toContainText('0.007835')
  await expect(approxEth.getByTestId('trade-fees-approx')).toHaveAttribute(
    'title',
    'A close was shared with other trades or outside units; its fee is split by quantity.',
  )

  const btcRisk = page
    .getByTestId('managed-trade-card')
    .filter({ hasText: 'BTC' })
    .locator('.metric-risk')
  await expect(btcRisk).toContainText('Est. entry fee')
  await expect(btcRisk).toContainText('Est. exit fee at SL')
  await expect(btcRisk.getByText('Est. entry fee').locator('..')).toHaveAttribute(
    'title',
    /^Risk-model estimate, not the fee charged/,
  )
})

test('a copied-production-shaped stopped trade shows its final net instead of entry fees', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?closed_stop_pnl=1')
  const workspace = page.getByTestId('trader-workspace')
  await workspace.getByRole('button', { name: 'Closed 1' }).click()
  const eth = workspace.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(eth.locator('.metric-pnl')).toContainText('Final net')
  await expect(eth.locator('.metric-pnl')).toContainText('-7,625.328555')
  await expect(eth.locator('.metric-pnl')).not.toContainText('-442.25659')
})

test('taken-over trade explains why final P&L is unknown', async ({ page }) => {
  await page.goto('/e2e/trader-workspace?taken_over_pnl=1')
  const workspace = page.getByTestId('trader-workspace')
  await workspace.getByRole('button', { name: 'Closed 1' }).click()
  const eth = workspace.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const pnl = eth.locator('.metric-pnl')
  await expect(pnl).toContainText('Final net')
  await expect(pnl).toContainText('unknown after takeover')
  await expect(pnl).toContainText('Without complete attributed exit fills')
  await expect(pnl).not.toContainText('Live net')
  await expect(pnl).not.toContainText('Gross open')
})

test('live P&L survives quiet trading but hides its value after a feed failure', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?stale_market=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const pnl = eth.locator('.metric-pnl')
  await expect(pnl).toContainText('Last trade')
  await expect(pnl).toContainText('Gross open')
  await expect(pnl).not.toContainText('stale')
  const live = pnl.locator('strong').filter({ hasText: 'Live net' }).locator('b')
  const before = await live.textContent()
  expect(before).toMatch(/[0-9]/)
  await page.clock.install()
  await page.clock.fastForward(90_000)
  await expect(live).toHaveText(before!)
  await expect(pnl).toContainText(/Last trade 1\d\ds ago/)

  await page.goto('/e2e/trader-workspace?market_error=1')
  const failedEth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(failedEth.locator('.metric-pnl')).toContainText('feed unavailable')
  await expect(failedEth.locator('.metric-pnl')).not.toContainText('Gross open')

  await page.goto('/e2e/trader-workspace?stale_market=1')
  await expect(
    page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' }).locator('.metric-pnl'),
  ).toContainText('Gross open')
})

test('expands trades into price charts, devices, sequence, and history', async ({ page }) => {
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.locator('.trade-expand').click()

  await expect(eth.getByRole('button', { name: 'Orders & protection' })).toBeVisible()
  await expect(eth.getByRole('cell', { name: 'market', exact: true })).toBeVisible()

  await eth.getByRole('button', { name: 'devices', exact: true }).click()
  await expect(eth.getByTestId('projection-details')).toBeVisible()
  await expect(eth.getByTestId('managed-trade-device-tree').locator('.device-row')).toHaveCount(7)
  await expect(eth.getByText('Native Protection', { exact: true })).toBeVisible()

  await eth.getByRole('button', { name: 'sequence', exact: true }).click()
  await expect(eth.locator('.dag-canvas')).toBeVisible()
  await expect(eth.getByTestId('managed-trade-sequence').locator('.node')).toHaveCount(7)
  await expect(eth.getByTestId('managed-trade-sequence').getByText('Stop Loss')).toBeVisible()

  await eth
    .getByLabel('Trade details')
    .getByRole('button', { name: 'history', exact: true })
    .click()
  await expect(eth.getByText('place order', { exact: true })).toBeVisible()
  await expect(eth.getByText('fill', { exact: true })).toHaveCount(2)

  const sol = page.getByTestId('managed-trade-card').filter({ hasText: 'SOL' })
  await expect(sol.getByTestId('managed-trade-chart')).toBeVisible()
  await sol.locator('.trade-expand').click()
  await sol.getByRole('button', { name: 'chart', exact: true }).click()
  await expect(sol.getByTestId('engine-te-chart')).toBeVisible()
  await expect(sol.getByText('Recent node history · 80 trades')).toBeVisible()
  await expect(sol.locator('canvas')).not.toHaveCount(0)
})

test('trade filters and trade metadata actions survive the trade-centric view', async ({
  page,
}) => {
  const workspace = page.getByTestId('trader-workspace')
  const sol = workspace.getByTestId('managed-trade-card').filter({ hasText: 'SOL' })

  await sol.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Duplicate trade' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Open sequence' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Hide mini chart' }).click()
  await expect(sol.getByTestId('managed-trade-chart')).toHaveCount(0)

  await sol.getByRole('button', { name: 'Trade actions' }).click()
  await page.getByRole('menuitem', { name: 'Pin trade' }).click()
  await expect(workspace.getByTestId('managed-trade-card').first()).toContainText('SOL')

  await sol.getByRole('button', { name: 'Trade actions' }).click()
  await page.getByRole('menuitem', { name: 'Nickname / color…' }).click()
  const rename = page.getByRole('dialog', { name: 'Trade nickname' })
  await rename.getByRole('textbox').fill('Rebound test')
  await rename.getByRole('button', { name: 'Purple' }).click()
  await rename.getByRole('button', { name: 'Save' }).click()
  await expect(sol).toContainText('Rebound test')

  await page.getByTitle('Trade filters').click()
  await page.getByTestId('projection-command-filters').getByRole('button', { name: 'ETH' }).click()
  await expect(workspace.getByTestId('managed-trade-card')).toHaveCount(1)
  await expect(workspace.getByTestId('managed-trade-card').first()).toContainText('ETH')
  await page
    .getByTestId('projection-command-filters')
    .getByRole('button', { name: 'Reset' })
    .click()
  await page.getByPlaceholder('Filter trades').fill('Rebound')
  await expect(workspace.getByTestId('managed-trade-card')).toHaveCount(1)
  await expect(workspace.getByTestId('managed-trade-card').first()).toContainText('SOL')
})

test('duplicate trade loads the workspace ticket instead of the legacy command modal', async ({
  page,
}) => {
  const sol = page.getByTestId('managed-trade-card').filter({ hasText: 'SOL' })
  await sol.getByRole('button', { name: 'Trade actions' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate trade' }).click()

  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await expect(
    ticket.getByText('Duplicated trade loaded. Review it before submitting.'),
  ).toBeVisible()
  await expect(ticket.locator('input').first()).toHaveValue('SOL')
  await expect(ticket.getByRole('button', { name: 'Trailing', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('dialog', { name: 'Trailing Entry' })).toHaveCount(0)
})

test('cross-view links select, focus, expand, and scroll to the owning trade', async ({ page }) => {
  const workspace = page.getByTestId('trader-workspace')
  await workspace.locator('.workspace-summaries .order-link').first().click()

  const selected = workspace.locator('.trade-card.selected')
  await expect(selected).toHaveCount(1)
  await expect(selected).toHaveClass(/focused/)
  await expect(selected).toHaveClass(/expanded/)
  expect(
    await workspace
      .locator('.workspace-main')
      .evaluate((element) => getComputedStyle(element).backgroundImage !== 'none'),
  ).toBe(true)
})

test('mirrors the client workflow with practical presets and redundant trade actions', async ({
  page,
}) => {
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await expect(ticket.getByText('Managed trade', { exact: true })).toHaveCount(0)
  await ticket.getByRole('button', { name: 'Size by risk' }).click()
  await expect(ticket.getByRole('button', { name: '10,000 USDC' })).toBeVisible()
  await expect(ticket.getByRole('button', { name: '5,000 USDC' })).toBeVisible()
  await expect(ticket.getByRole('button', { name: '2,500 USDC' })).toBeVisible()

  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const history = eth.getByRole('button', { name: 'history', exact: true }).first()
  await expect(history).toBeVisible()
  await expect(eth.getByRole('button', { name: 'execution', exact: true })).toBeVisible()
  await expect(eth.getByRole('button', { name: 'log', exact: true })).toHaveCount(0)
  await expect(eth.getByRole('button', { name: 'resync totals', exact: true })).toHaveCount(0)
  await expect(eth.getByRole('button', { name: 'take over', exact: true }).first()).toBeVisible()
  await expect(eth.getByRole('button', { name: 'close all', exact: true }).first()).toBeVisible()

  await history.click()
  await expect(eth.getByText('place order', { exact: true })).toBeVisible()
  await eth.getByRole('button', { name: 'execution', exact: true }).click()
  await expect(eth.getByTestId('projection-details')).toBeVisible()

  await eth.getByLabel('Close as').selectOption('market')
  await eth.getByRole('button', { name: 'close all', exact: true }).first().click()
  const closeDialog = page.getByRole('dialog', { name: 'Close Exposure' })
  await expect(closeDialog).toBeVisible()
  await closeDialog.getByRole('button', { name: 'Back' }).click()

  await eth.getByRole('button', { name: 'move', exact: true }).first().click()
  const modal = page.getByRole('dialog', { name: 'Edit Native Protection' })
  await expect(modal).toBeVisible()
  await expect(modal.getByLabel('TP 1 Trigger')).toBeFocused()
})

test('visible Chase close preset submits once without a review dialog', async ({ page }) => {
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(eth.getByLabel('Close as')).toHaveValue('chase')
  await expect(eth.getByText(/Chase until filled · post-only, follows the book/)).toBeVisible()
  await eth.getByRole('button', { name: 'Close ½' }).click()
  await expect(page.getByRole('dialog', { name: 'Close Exposure' })).toHaveCount(0)
  await expect(eth.getByRole('status').filter({ hasText: 'Chase close accepted' })).toBeVisible()
  await expect(eth.getByRole('button', { name: 'Close ½' })).toBeDisabled()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
  expect(evidence.intent.kind).toBe('close_exposure')
  expect(evidence.intent.parameters.quantity).toEqual({ kind: 'percent', percent: '50' })
  // No boundary and no expiry: the one-tap close keeps going until filled.
  expect(evidence.intent.parameters.execution).toEqual({ kind: 'chase' })
})

test('trade controls are greyed out while the account loads', async ({ page }) => {
  // 2026-12-05: a Close ½ one second after switching accounts looked live,
  // was refused while the account loaded, and its note was lost
  await page.goto('/e2e/trader-workspace?account_loading=2500')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(eth.getByTestId('controls-wait')).toHaveText('Loading account…')
  await expect(eth.getByRole('button', { name: 'Close ½' })).toBeDisabled()
  await expect(eth.getByRole('button', { name: 'Edit protection' })).toBeDisabled()
  await expect(eth.getByRole('button', { name: 'close all', exact: true })).toBeDisabled()
  await expect(eth.getByRole('button', { name: 'move', exact: true }).first()).toBeDisabled()

  await expect(eth.getByTestId('controls-wait')).toHaveCount(0)
  await expect(eth.getByRole('button', { name: 'Close ½' })).toBeEnabled()
  await eth.getByRole('button', { name: 'Close ½' }).click()
  await expect(eth.getByRole('status').filter({ hasText: 'Chase close accepted' })).toBeVisible()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
  expect(evidence.intent.kind).toBe('close_exposure')
})

test('Market and Limit close actions retain the review form', async ({ page }) => {
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByLabel('Close as').selectOption('market')
  await eth.getByRole('button', { name: 'Close ½' }).click()
  const dialog = page.getByRole('dialog', { name: 'Close Exposure' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Close Amount')).toHaveValue('percent')
  await expect(dialog.getByLabel('Close Percentage (%)')).toHaveValue('50')
  await expect(dialog.getByLabel('Execution')).toHaveValue('market')
  await dialog.getByRole('button', { name: 'Back' }).click()
  await eth.getByLabel('Close as').selectOption('limit')
  await eth.getByRole('button', { name: 'Close ¼' }).click()
  await expect(dialog.getByLabel('Execution')).toHaveValue('limit')
  await expect(dialog.getByLabel('Limit Price')).toBeVisible()
})

test('duplicate Chase taps share one request while submission is pending', async ({ page }) => {
  await page.goto('/e2e/trader-workspace?delay_close=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const button = eth.getByRole('button', { name: 'Close ½' })
  await button.click()
  await expect(button).toBeDisabled()
  await expect(eth.getByRole('status').filter({ hasText: 'Submitting the Chase' })).toBeVisible()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
  await expect(eth.getByRole('status').filter({ hasText: 'Chase close accepted' })).toBeVisible()
})

test('keyboard activation submits the visible Chase preset once', async ({ page }) => {
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const close = eth.getByRole('button', { name: 'Close ½' })
  await close.focus()
  await page.keyboard.press('Enter')
  await expect(eth.getByRole('status').filter({ hasText: 'Chase close accepted' })).toBeVisible()
  await expect(close).toBeDisabled()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
})

test.describe('emulated touch phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('touch Chase close shows its accepted outcome without a dialog or horizontal overflow', async ({
    page,
  }) => {
    const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
    await eth.getByRole('button', { name: 'Close ½' }).tap()
    await expect(eth.getByRole('status').filter({ hasText: 'Chase close accepted' })).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Close Exposure' })).toHaveCount(0)
    const evidence = JSON.parse(
      (await page.getByTestId('submitted-command-evidence').textContent())!,
    )
    expect(evidence.count).toBe(1)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})

test('unknown Chase shortcut outcome remains locked and gives its request reference', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?close_timeout=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByRole('button', { name: 'Close ½' }).click()
  await expect(eth.getByRole('status').filter({ hasText: 'Close outcome unknown' })).toBeVisible()
  await expect(eth.getByRole('button', { name: 'Close ½' })).toBeDisabled()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
  await expect(eth.getByText(evidence.request_id.slice(0, 8))).toBeVisible()
})

test('Chase shortcut unlocks only after its exact command is terminal in projection', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?close_terminal=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const button = eth.getByRole('button', { name: 'Close ½' })
  await button.click()
  await expect(button).toBeDisabled()
  await expect(eth.getByRole('status').filter({ hasText: 'Close command succeeded' })).toBeVisible()
  await expect(button).toBeEnabled()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
})

test('a focused stop move keeps unrelated take-profit controls read-only', async ({ page }) => {
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByRole('button', { name: 'move', exact: true }).last().click()
  const modal = page.getByRole('dialog', { name: 'Edit Native Protection' })
  await expect(modal.getByLabel('SL Trigger')).toBeFocused()
  await expect(modal.getByLabel('TP 1 Trigger')).toBeDisabled()
  await expect(modal.getByText('Take Profit', { exact: true })).toHaveCount(0)
  await expect(modal.getByLabel('SL Trigger')).toBeEnabled()
  await modal.getByLabel('SL Trigger').fill('1700')
  await expect(modal.getByRole('button', { name: 'Apply Protection' })).toBeEnabled()
})

test('full editor loads a Chase pro-rata take profit and submits a stop-only price move', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?pro_rata_protection=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByRole('button', { name: 'Edit protection' }).click()
  const modal = page.getByRole('dialog', { name: 'Edit Native Protection' })
  await expect(modal.getByLabel('TP 1 Trigger')).toHaveValue('2100.125')
  await expect(modal.getByRole('textbox', { name: 'Percent' })).toHaveValue('100')
  await expect(modal.getByLabel('Protective stop')).toBeChecked()
  await expect(modal.getByText(/invalid allocation/)).toHaveCount(0)
  await modal.getByLabel('SL Trigger').fill('1700')
  await modal.getByRole('button', { name: 'Apply Protection' }).click()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
  expect(evidence.intent.parameters.focused_child_id).toBe('30000000-0000-4000-8000-000000000005')
})

test('focused stop can request server-calculated fee-aware breakeven without guessing a browser price', async ({
  page,
}) => {
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByRole('button', { name: 'move', exact: true }).last().click()
  const modal = page.getByRole('dialog', { name: 'Edit Native Protection' })
  const currentStop = await modal.getByLabel('SL Trigger').inputValue()
  await modal.getByRole('button', { name: 'SL → fee-aware breakeven' }).click()
  await expect(modal.getByLabel('SL Trigger')).toBeDisabled()
  await expect(modal.getByLabel('SL Trigger')).toHaveValue(currentStop)
  await expect(modal.getByText(/server calculates the stop from attributed/i)).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Apply Protection' })).toBeEnabled()
  await modal.getByRole('button', { name: 'Use explicit stop price' }).click()
  await expect(modal.getByLabel('SL Trigger')).toBeEnabled()
  await expect(modal.getByRole('button', { name: 'Apply Protection' })).toBeDisabled()
})

test('an unknown focused stop outcome stays locked across reopening the editor', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?command_timeout=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByRole('button', { name: 'move', exact: true }).last().click()
  const modal = page.getByRole('dialog', { name: 'Edit Native Protection' })
  await modal.getByRole('button', { name: 'SL → fee-aware breakeven' }).click()
  await modal.getByRole('button', { name: 'Apply Protection' }).click()
  await expect(modal.getByText(/has an unknown outcome.*further protection edits/i)).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Apply Protection' })).toBeDisabled()
  await modal.getByRole('button', { name: 'Back' }).click()
  await eth.getByRole('button', { name: 'move', exact: true }).last().click()
  await expect(modal.getByText(/has an unknown outcome.*further protection edits/i)).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Apply Protection' })).toBeDisabled()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
  expect(evidence.intent.parameters.focused_price_target).toBe('breakeven')
})

test('an unknown focused stop unlocks only after its exact command is terminal', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?command_timeout=1&protection_terminal=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByRole('button', { name: 'move', exact: true }).last().click()
  const modal = page.getByRole('dialog', { name: 'Edit Native Protection' })
  await modal.getByRole('button', { name: 'SL → fee-aware breakeven' }).click()
  await modal.getByRole('button', { name: 'Apply Protection' }).click()
  await expect(modal.getByText(/has an unknown outcome.*further protection edits/i)).toBeVisible()
  await expect(modal.getByText(/is succeeded in the account projection/i)).toBeVisible()
  await expect(modal.getByText(/has an unknown outcome.*further protection edits/i)).toHaveCount(0)
  await expect(modal.getByText(/outcome is unknown/i)).toHaveCount(0)
  await expect(modal.getByText('Plan revision 5')).toBeVisible()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
})

test('an active close explains ownership and exposes its durable support reference', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?active_close=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })

  await expect(eth.getByText('closing', { exact: true })).toBeVisible()
  await expect(eth.getByText(/Trad is waiting for its authoritative outcome/i)).toBeVisible()
  await expect(
    eth.getByRole('button', {
      name: 'Copy active close command ID 39000000-0000-4000-8000-000000000002',
    }),
  ).toHaveText('close #39000000')
  const duplicateClose = eth.getByRole('button', { name: 'Close ½' })
  await expect(duplicateClose).toHaveClass(/action-unavailable/)
  await duplicateClose.click()
  await expect(eth.getByText(/Trad is waiting for its authoritative outcome/i)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Close Exposure' })).toHaveCount(0)
})

test('telemetry correlates modal abandonment and accepted command flow without raw inputs', async ({
  page,
}) => {
  const batches: Array<{ events: Array<Record<string, unknown>> }> = []
  await page.route('**/api/telemetry/config', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schema_version: 1,
        collection_enabled: true,
        max_batch_bytes: 64 * 1024,
        max_events_per_batch: 32,
        flush_interval_ms: 1_000,
        queue_capacity: 128,
        max_event_age_ms: 120_000,
      }),
    })
  })
  await page.route('**/api/telemetry/events', async (route) => {
    const batch = route.request().postDataJSON()
    batches.push(batch)
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({
        collection_enabled: true,
        accepted: batch.events.length,
        duplicate: 0,
        invalid: 0,
        dropped: 0,
        sequence_gaps: 0,
      }),
    })
  })
  await page.reload()

  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByLabel('Close as').selectOption('market')
  await eth.getByRole('button', { name: 'Close ½' }).click()
  await page
    .getByRole('dialog', { name: 'Close Exposure' })
    .getByRole('button', { name: 'Back' })
    .click()

  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await ticket.getByLabel('Stop-loss price (USDC)').fill('62000')
  await expect(ticket.getByText('Ready', { exact: true })).toBeVisible()
  await ticket.getByRole('button', { name: 'Buy BTC chase' }).click()
  await expect(ticket.getByText('Buy BTC chase accepted by Trad.')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await expect
    .poll(() => hasCorrelatedEvent(batches, 'place_chase', 'durable_command_linked'))
    .toBe(true)

  const events = batches.flatMap((batch) => batch.events)
  expect(
    events
      .filter((event) => event.trade_id !== undefined)
      .every(
        (event) =>
          typeof event.trade_id === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            event.trade_id,
          ),
      ),
  ).toBe(true)
  const canceled = events.find((event) => event.event_name === 'action_canceled')
  expect(canceled?.action_attempt_id).toBeTruthy()
  expect(
    events.some(
      (event) =>
        event.event_name === 'action_opened' &&
        event.action_attempt_id === canceled?.action_attempt_id,
    ),
  ).toBe(true)

  const confirmed = events.find(
    (event) =>
      event.event_name === 'action_confirmed' &&
      (event.properties as { action_kind?: string }).action_kind === 'place_chase',
  )
  expect(confirmed?.action_attempt_id).toBeTruthy()
  const correlated = events
    .filter((event) => event.action_attempt_id === confirmed?.action_attempt_id)
    .map((event) => event.event_name)
  expect(correlated).toEqual(
    expect.arrayContaining([
      'preview_requested',
      'request_queued',
      'request_sent',
      'response_received',
      'action_confirmed',
      'action_submitted',
      'action_accepted',
      'command_route_accepted',
      'durable_command_linked',
    ]),
  )
  expect(JSON.stringify(events)).not.toContain('62000')
})

test('a flagged trade says why and re-arms its protection with a new stop price', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?rearm=available&rearm_through=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(eth.getByText(/was canceled at the venue outside Trad/).first()).toBeVisible()
  await expect(
    eth.getByText(/orders you placed on Hyperliquid are not touched/).first(),
  ).toBeVisible()

  await eth.getByRole('button', { name: 'Re-arm protection' }).click()
  const dialog = page.getByRole('dialog', { name: 'Re-arm Protection' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Take profit trigger price')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Re-arm protection' }).click()
  await expect(dialog.getByTestId('rearm-error')).toContainText(
    'already through the market (1795); give it a new price to re-arm',
  )
  await expect(dialog).toBeVisible()

  await dialog.getByLabel('Stop loss trigger price').fill('1750')
  await dialog.getByRole('button', { name: 'Re-arm protection' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(eth.getByRole('status').filter({ hasText: 'Re-arm accepted' })).toBeVisible()
  const evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(2)
  expect(evidence.intent).toEqual({
    kind: 'rearm_protection',
    parameters: {
      protection_id: expect.any(String),
      expected_plan_revision: 4,
      price_edits: [{ child_id: expect.any(String), trigger_price: '1750' }],
    },
  })
})

test('a refused re-arm shows the engine reason and opens nothing', async ({ page }) => {
  const plain = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(plain.getByRole('button', { name: 'Edit protection' })).toBeVisible()
  await expect(plain.getByTestId('rearm-protection')).toHaveCount(0)

  await page.goto('/e2e/trader-workspace?rearm=refused')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const button = eth.getByTestId('rearm-protection')
  await expect(button).toHaveAttribute('aria-disabled', 'true')
  await expect(
    eth.getByText('Re-arm unavailable: a close of this trade is still working'),
  ).toBeVisible()
  await button.click({ force: true })
  await expect(page.getByRole('dialog', { name: 'Re-arm Protection' })).toHaveCount(0)
})

test('a rejected close is a dismissible notice on a trade that stays active', async ({ page }) => {
  await page.goto('/e2e/trader-workspace?rejected_close')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const notice = eth.getByTestId('trade-notice')
  await expect(notice).toContainText('Close failed')
  await expect(notice).toContainText('The trade did not change.')
  await expect(notice).toContainText('Cannot automatically accept new margin tiers')
  await expect(eth).toHaveClass(/trade-active/)
  await expect(eth.locator('.trade-alert')).toHaveCount(0)
  await expect(eth.getByRole('button', { name: 'Edit protection' })).toBeVisible()
  await expect(eth.getByRole('button', { name: 'close all', exact: true })).toBeVisible()

  await notice.getByRole('button', { name: 'Dismiss: Close failed' }).click()
  await expect(notice).toHaveCount(0)
  await page.reload()
  await expect(eth).toHaveClass(/trade-active/)
  await expect(eth.getByTestId('trade-notice')).toHaveCount(0)
})

test('a market entry that got no fill says so plainly and keeps the venue text', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?unfilled_entry')
  const workspace = page.getByTestId('trader-workspace')
  await workspace.getByRole('button', { name: /^Closed / }).click()
  const eth = workspace.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const outcome = eth.getByTestId('trade-entry-outcome')
  await expect(outcome).toContainText('Not filled')
  await expect(outcome.locator('.failure-message')).toHaveText(
    "No fill: the price moved past this order's limit of 1801.42 before Hyperliquid matched it.",
  )
  await expect(outcome.getByTestId('failure-venue')).toHaveText(
    'Hyperliquid: Order could not immediately match against any resting orders. asset=1',
  )
  await expect(eth.locator('.trade-alert')).toHaveCount(0)
})

test('an unfilled market entry is sent again at a freshly planned price', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/e2e/trader-workspace?unfilled_entry')
  const workspace = page.getByTestId('trader-workspace')
  await workspace.getByRole('button', { name: /^Closed / }).click()
  const eth = workspace.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  const retry = eth.getByTestId('trade-retry')
  await expect(retry).toContainText('Same risk 250, stop 1,750, 1 take profit')

  await retry.getByRole('button', { name: 'Retry at current price' }).click()
  const send = retry.getByRole('button', { name: 'Buy again · fills up to 63,906.5' })
  await expect(send).toBeVisible()
  await expect(send).toBeInViewport()
  let evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(0)

  await send.click()
  await expect(retry).toContainText('Sent again at the current price.')
  evidence = JSON.parse((await page.getByTestId('submitted-command-evidence').textContent())!)
  expect(evidence.count).toBe(1)
  expect(evidence.intent).toEqual({
    kind: 'place_order',
    parameters: {
      symbol: 'ETH',
      position_side: 'long',
      sizing: { kind: 'risk_at_stop', loss_amount: '250' },
      execution: { kind: 'market' },
      protection: {
        take_profits: [
          {
            trigger_price: '1900',
            trigger_source: 'mark_price',
            execution: { kind: 'market' },
            allocation: { kind: 'fraction', fraction: '0.5' },
          },
        ],
        stop_loss: {
          trigger_price: '1750',
          trigger_source: 'mark_price',
          execution: { kind: 'market' },
        },
      },
      shape: { kind: 'single' },
    },
  })
  await expect(retry.getByRole('button')).toHaveCount(0)
})

test('a refused entry offers no retry', async ({ page }) => {
  await page.goto('/e2e/trader-workspace?rejected_entry')
  const workspace = page.getByTestId('trader-workspace')
  await workspace.getByRole('button', { name: /^Closed / }).click()
  const eth = workspace.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(eth.getByTestId('trade-entry-outcome')).toContainText('Rejected')
  await expect(eth.getByTestId('trade-entry-outcome').locator('.failure-message')).toHaveText(
    "Hyperliquid no longer accepts this account's Trad key: it expired or was removed. Renew the key in Settings, then try again.",
  )
  await expect(eth.getByTestId('trade-retry')).toHaveCount(0)
})

test('reconciliation-blocked protection edit explains intent without sending a command', async ({
  page,
}) => {
  const batches: Array<{ events: Array<Record<string, unknown>> }> = []
  await page.route('**/api/telemetry/config', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schema_version: 1,
        collection_enabled: true,
        max_batch_bytes: 64 * 1024,
        max_events_per_batch: 32,
        flush_interval_ms: 1_000,
        queue_capacity: 128,
        max_event_age_ms: 120_000,
      }),
    })
  })
  await page.route('**/api/telemetry/events', async (route) => {
    const batch = route.request().postDataJSON()
    batches.push(batch)
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({
        collection_enabled: true,
        accepted: batch.events.length,
        duplicate: 0,
        invalid: 0,
        dropped: 0,
        sequence_gaps: 0,
      }),
    })
  })
  await page.goto('/e2e/trader-workspace?reconciliation=1')

  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await eth.getByRole('button', { name: 'Edit protection' }).click({ force: true })
  await expect(eth.getByText(/needs reconciliation before Trad can safely change/i)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Edit Native Protection' })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await expect
    .poll(() =>
      batches
        .flatMap((batch) => batch.events)
        .some(
          (event) =>
            event.event_name === 'action_blocked' &&
            (event.properties as { action_kind?: string; blocker_code?: string }).action_kind ===
              'edit_protection' &&
            (event.properties as { blocker_code?: string }).blocker_code ===
              'RECONCILIATION_REQUIRED',
        ),
    )
    .toBe(true)
  const events = batches.flatMap((batch) => batch.events)
  const blocked = events.find(
    (event) =>
      event.event_name === 'action_blocked' &&
      (event.properties as { action_kind?: string }).action_kind === 'edit_protection',
  )
  expect(
    events.some(
      (event) =>
        event.event_name === 'action_submitted' &&
        event.action_attempt_id === blocked?.action_attempt_id,
    ),
  ).toBe(false)
})

function hasCorrelatedEvent(
  batches: Array<{ events: Array<Record<string, unknown>> }>,
  actionKind: string,
  expectedName: string,
): boolean {
  const events = batches.flatMap((batch) => batch.events)
  const confirmed = events.find(
    (event) =>
      event.event_name === 'action_confirmed' &&
      (event.properties as { action_kind?: string }).action_kind === actionKind,
  )
  return events.some(
    (event) =>
      event.event_name === expectedName && event.action_attempt_id === confirmed?.action_attempt_id,
  )
}

test('complete inline ticket previews and submits without opening the legacy form', async ({
  page,
}) => {
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })

  await expect(ticket.getByText('Join top · post-only maker')).toBeVisible()
  await expect(ticket.locator('.market-price')).toContainText(/63,842.5.*\d+s ago/)
  const livePrice = ticket.locator('.market-price')
  const priceTop = await livePrice
    .locator('.price-value')
    .evaluate((element) => Math.round(element.getBoundingClientRect().top))
  const ageTop = await livePrice
    .locator('.freshness')
    .evaluate((element) => Math.round(element.getBoundingClientRect().top))
  expect(ageTop).toBe(priceTop)
  const stopLoss = ticket.getByLabel('Stop-loss price (USDC)')
  await stopLoss.fill('62000')
  await expect(stopLoss).toHaveValue('62000')
  await expect(ticket.getByText('Ready', { exact: true })).toBeVisible()

  const submit = ticket.getByRole('button', { name: 'Buy BTC chase' })
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(ticket.getByText('Buy BTC chase accepted by Trad.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Chase Order' })).toHaveCount(0)
})

test('a market ticket shows the worst price it may fill at, on a phone too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const workspace = page.getByTestId('trader-workspace')
  await workspace.getByRole('button', { name: 'New trade', exact: true }).click()
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await ticket.getByRole('button', { name: 'market', exact: true }).click()
  await ticket.getByLabel('Stop-loss price (USDC)').fill('62000')
  await expect(ticket.getByText('Ready', { exact: true })).toBeVisible()
  const limit = ticket.getByTestId('preview-market-limit')
  await expect(limit).toHaveText('Fills up to 63,906.5')
  await limit.scrollIntoViewIfNeeded()
  await expect(limit).toBeInViewport()

  await ticket.getByRole('button', { name: 'Sell / Short' }).click()
  await ticket.getByLabel('Stop-loss price (USDC)').fill('65000')
  await expect(limit).toHaveText('Fills down to 63,778.5')

  await ticket.getByRole('button', { name: 'limit', exact: true }).click()
  await ticket.getByLabel('Limit price (USDC)').fill('63900')
  await expect(ticket.getByText('Ready', { exact: true })).toBeVisible()
  await expect(ticket.getByText('Decision price (USDC)')).toBeVisible()
  await expect(limit).toHaveCount(0)
})

test('a rejected preview is not presented as a rejected command', async ({ page }) => {
  await page.goto('/e2e/trader-workspace?preview_rejected=1')
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await ticket.getByLabel('Stop-loss price (USDC)').fill('62000')

  await expect(ticket.getByText('Preview rejected', { exact: true })).toBeVisible()
  await expect(ticket.getByText(/This preview placed no order/)).toBeVisible()
  const submit = ticket.getByRole('button', { name: 'Buy BTC chase' })
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(ticket.getByText('Buy BTC chase accepted by Trad.')).toBeVisible()
})

test('checking the exchange is not labeled as a reconciliation failure', async ({ page }) => {
  await page.goto('/e2e/trader-workspace?sync_checking=1')
  const state = page.getByTestId('reconciliation-control')
  await expect(state).toContainText('checking exchange')
  await expect(state.locator('.reconciliation-state')).toHaveAttribute('data-phase', 'reconciling')
})

test('market combobox filters the account catalog and completes with the keyboard', async ({
  page,
}) => {
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  const market = ticket.getByRole('combobox', { name: /market/i }).first()

  await market.fill('E')
  await expect(page.getByRole('option', { name: /ETH/ })).toBeVisible()
  await expect(ticket.getByText('press Enter to select', { exact: true })).toBeVisible()
  await market.press('Enter')
  await expect(market).toHaveValue('ETH')
  await expect(ticket.getByText('press Enter to select', { exact: true })).toHaveCount(0)

  // Leaving partial text does not select a market.
  await market.fill('S')
  await market.press('Tab')
  await expect(market).toHaveValue('S')
  await expect(ticket.getByText('S is not available for this account')).toBeVisible()
  await expect(ticket.getByRole('button', { name: /^Buy ETH / })).toBeDisabled()
})

test('sets directional stop prices from explicit latest-trade distance presets', async ({
  page,
}) => {
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  const stop = ticket.getByLabel('Stop-loss price (USDC)')

  await expect(ticket.getByText('below 63,842.5', { exact: true })).toBeVisible()
  await ticket.getByRole('button', { name: '−5%' }).click()
  await expect(stop).toHaveValue('60650')

  await ticket.getByRole('button', { name: 'Sell / Short' }).click()
  await expect(ticket.getByText('above 63,842.5', { exact: true })).toBeVisible()
  await ticket.getByRole('button', { name: '+2%' }).click()
  await expect(stop).toHaveValue('65120')
})

test('offers exact latest-trade distance controls for activation and take profit', async ({
  page,
}) => {
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await ticket.getByRole('button', { name: 'Trailing', exact: true }).click()

  const activation = ticket.getByLabel('Activation price (USDC)')
  const activationField = activation.locator(
    'xpath=ancestor::label[contains(@class, "form-field")]',
  )
  await activationField.getByRole('button', { name: '+2%' }).click()
  await expect(activation).toHaveValue('65120')
  await expect(activationField.getByText(/current \+2%/)).toBeVisible()

  await ticket.getByRole('button', { name: /Add TP/ }).click()
  const takeProfit = ticket.getByLabel('Take-profit 1 (USDC)')
  const takeProfitField = takeProfit.locator(
    'xpath=ancestor::label[contains(@class, "form-field")]',
  )
  await takeProfitField.getByRole('button', { name: '+5%' }).click()
  await expect(takeProfit).toHaveValue('67035')
  await expect(takeProfitField.getByText(/current \+5%/)).toBeVisible()
})

test('a trailing ticket is sized by risk at a required stop', async ({ page }) => {
  // 2026-12-05: a fixed 1.4847 BTC on a trailing ticket was sent as $1.4847
  // of risk and refused as below the minimum
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await ticket.getByRole('button', { name: 'Fixed size', exact: true }).click()
  await ticket.getByRole('button', { name: 'Trailing', exact: true }).click()

  await expect(ticket.getByRole('button', { name: 'Size by risk', exact: true })).toHaveClass(
    /active/,
  )
  await expect(ticket.getByRole('button', { name: 'Fixed size', exact: true })).toBeDisabled()
  await expect(ticket.getByText(/A Trailing Entry is sized by risk/)).toBeVisible()
  const stopToggle = ticket.getByLabel(/Protective stop/)
  await expect(stopToggle).toBeChecked()
  await expect(stopToggle).toBeDisabled()
  await expect(ticket.getByText('required for trailing')).toBeVisible()

  // other entry types keep both choices
  await ticket.getByRole('button', { name: 'chase', exact: true }).click()
  await expect(ticket.getByRole('button', { name: 'Fixed size', exact: true })).toBeEnabled()
  await expect(ticket.getByLabel(/Protective stop/)).toBeEnabled()
})

test('requires an immediate override for fresh likely insufficient margin advice', async ({
  page,
}) => {
  await page.goto('/e2e/trader-workspace?low_margin=1')
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  await ticket.getByLabel('Stop-loss price (USDC)').fill('62000')

  await expect(ticket.getByText('Likely above available margin')).toBeVisible()
  await expect(
    ticket.getByText(/Hyperliquid currently reports a 0.0001 BTC maximum/i),
  ).toBeVisible()
  await expect(ticket.getByRole('button', { name: 'Buy BTC chase' })).toBeDisabled()
  await ticket.getByRole('button', { name: 'Submit anyway' }).click()
  await expect(ticket.getByRole('button', { name: 'Buy BTC chase' })).toBeEnabled()
})

test('required fields stay neutral until interaction and then identify the correction', async ({
  page,
}) => {
  const ticket = page.getByRole('form', { name: 'New trade order ticket' })
  const stop = ticket.getByLabel('Stop-loss price (USDC)')
  const field = stop.locator('xpath=ancestor::label[contains(@class, "form-field")]')

  await expect(field).toHaveClass(/form-field-required-empty/)
  await expect(field).not.toHaveClass(/form-field-invalid/)
  await stop.focus()
  await stop.blur()
  await expect(field).toHaveClass(/form-field-invalid/)
  await expect(field.getByText('Stop-loss price (USDC) is required')).toBeVisible()
  await expect(stop).toHaveAttribute('aria-invalid', 'true')
})

test('mobile splits ticket and trades, preserves each scroll position, and stays dense', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const workspace = page.getByTestId('trader-workspace')
  const ticketTab = workspace.getByRole('button', { name: 'New trade', exact: true })
  const tradesTab = workspace.getByRole('button', { name: 'Trades', exact: true })
  await expect(tradesTab).toHaveAttribute('aria-pressed', 'true')
  await expect(workspace.getByText('Order ticket')).toBeHidden()

  const btc = workspace.getByTestId('managed-trade-card').filter({ hasText: 'BTC' })
  await expect(btc).toBeVisible()
  const main = workspace.locator('.workspace-main')
  await main.evaluate((element) => (element.scrollTop = 240))
  const tradeScroll = await main.evaluate((element) => element.scrollTop)

  await ticketTab.click()
  await expect(workspace.getByText('Order ticket')).toBeVisible()
  const sidebar = workspace.locator('.workspace-sidebar')
  await sidebar.evaluate((element) => (element.scrollTop = 180))
  const ticketScroll = await sidebar.evaluate((element) => element.scrollTop)

  await tradesTab.click()
  expect(await main.evaluate((element) => element.scrollTop)).toBe(tradeScroll)
  await ticketTab.click()
  expect(await sidebar.evaluate((element) => element.scrollTop)).toBe(ticketScroll)
  expect(
    await workspace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
  ).toBe(true)
})

test('a 320px phone can reach all protection legs and the focused edit footer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/e2e/trader-workspace?two_tps=1')
  const eth = page.getByTestId('managed-trade-card').filter({ hasText: 'ETH' })
  await expect(eth.locator('.protection-legs > div')).toHaveCount(3)
  for (const name of ['Close ½', 'Close ⅓', 'Close ¼', 'Edit protection']) {
    const action = eth.getByRole('button', { name, exact: true })
    await expect(action).toBeVisible()
    const box = await action.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(321)
  }
  await eth.getByRole('button', { name: 'move', exact: true }).last().click()

  const modal = page.getByRole('dialog', { name: 'Edit Native Protection' })
  const bounds = await modal.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(321)
  await expect(modal.getByLabel('SL Trigger')).toBeFocused()
  await expect(modal.getByLabel('TP 1 Trigger')).toBeDisabled()
  await expect(modal.getByLabel('TP 2 Trigger')).toBeDisabled()
  await expect(modal.getByRole('button', { name: 'Apply Protection' })).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true)
})

test('tablet workspace consumes the full content width without a ghost desktop column', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  const workspace = page.getByTestId('trader-workspace')
  const workspaceBox = await workspace.boundingBox()
  const mainBox = await workspace.locator('.workspace-main').boundingBox()
  expect(workspaceBox).not.toBeNull()
  expect(mainBox).not.toBeNull()
  expect(Math.abs(mainBox!.width - workspaceBox!.width)).toBeLessThanOrEqual(1)
})

test('desktop account identity reads with its letter baseline toward the workspace', async ({
  page,
}) => {
  const label = page.getByTestId('account-identity-rail').locator('.account-rail-label').first()
  await expect(label).toHaveCSS('transform', 'matrix(0, -1, 1, 0, 0, 0)')
})

test('phone account identity becomes a horizontal top strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const rail = page.getByTestId('account-identity-rail')
  const box = await rail.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.abs(box!.width - 390)).toBeLessThanOrEqual(1)
  expect(box!.height).toBe(20)
  expect(
    await rail
      .locator('.account-rail-label')
      .first()
      .evaluate((element) => getComputedStyle(element).writingMode),
  ).toBe('horizontal-tb')
})

test('empty trade states use one continuous workspace grid', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const workspace = page.getByTestId('trader-workspace')
  await workspace.getByRole('button', { name: 'Closed 0' }).click()
  const empty = workspace.locator('.panel-empty-state')
  await expect(empty.getByText('No closed trades')).toBeVisible()
  expect(await empty.evaluate((element) => getComputedStyle(element).backgroundImage)).toBe('none')
  expect(
    await workspace
      .locator('.workspace-main')
      .evaluate((element) => getComputedStyle(element).backgroundImage),
  ).not.toBe('none')
})

test('duplicate switches mobile users to a populated new-trade ticket', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const workspace = page.getByTestId('trader-workspace')
  const sol = workspace.getByTestId('managed-trade-card').filter({ hasText: 'SOL' })
  await sol.getByRole('button', { name: 'Trade actions' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate trade' }).click()

  await expect(workspace.getByRole('button', { name: 'New trade', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(
    workspace.getByRole('form', { name: 'New trade order ticket' }).locator('input').first(),
  ).toHaveValue('SOL')
})
