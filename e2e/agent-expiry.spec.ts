import type { Page } from '@playwright/test'
import { expect, test } from './support/test'

// The terminal warns from 14 days before a Hyperliquid agent key expires,
// blocks with a renewal prompt in the last 3 days, and shows one "trading
// paused" state after it (the workspace fixture sets agent_valid_until_ms).

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const RENEW_HREF = /\/settings\/accounts\/[^/]+\/authorization\?renew=1$/

async function openFixtureWorkspace(page: Page, agentValidForMs: number | null) {
  await page.route('https://api.hyperliquid.xyz/info', (route) =>
    route.fulfill({ json: { universe: [{ name: 'BTC', szDecimals: 5 }] } }),
  )
  await page.route('**/auth/session', (route) => route.fulfill({ json: { authenticated: false } }))
  const query = agentValidForMs === null ? '' : `?agent_valid_for_ms=${agentValidForMs}`
  await page.goto(`/e2e/trader-workspace${query}`)
  await expect(page.getByTestId('trader-workspace')).toBeVisible()
}

test('no agent expiry warning outside the 14-day window', async ({ page }) => {
  await openFixtureWorkspace(page, 15 * DAY)
  await expect(page.getByTestId('agent-expiry')).toHaveCount(0)
  await expect(page.getByTestId('agent-expiry-prompt')).toHaveCount(0)
  await page.goto('/e2e/trader-workspace')
  await expect(page.getByTestId('trader-workspace')).toBeVisible()
  await expect(page.getByTestId('agent-expiry')).toHaveCount(0)
})

test('the terminal warns of key expiry from 14 days and links to renewal', async ({ page }) => {
  await openFixtureWorkspace(page, 13 * DAY + HOUR)
  const notice = page.getByTestId('agent-expiry').getByRole('status')
  await expect(notice).toHaveAttribute('data-state', 'expiring_soon')
  await expect(notice).toContainText('Krio demo · The Hyperliquid key expires in 13 days')
  await expect(notice).toContainText('New trades are refused from 24 hours before it expires')
  await expect(notice).toContainText(
    'Trad cannot place, cancel, move or close anything on this account',
  )
  await expect(notice).toContainText('Only orders already resting on Hyperliquid keep working')
  await expect(notice.getByRole('link', { name: 'Renew now' })).toHaveAttribute('href', RENEW_HREF)
  // Outside the last 3 days the banner does not block.
  await expect(page.getByTestId('agent-expiry-prompt')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/agent-expiry-warning.png' })
})

test('in the last 3 days a prompt blocks the terminal until renew or later', async ({ page }) => {
  await page.clock.install()
  await openFixtureWorkspace(page, 2 * DAY + HOUR)
  const prompt = page.getByTestId('agent-expiry-prompt')
  const dialog = prompt.getByRole('alertdialog', { name: 'Hyperliquid key expiring' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Krio demo')
  await expect(dialog).toContainText('The Hyperliquid key expires in 2 days')
  await expect(dialog).toContainText('New trades are refused from 24 hours before it expires')
  await expect(dialog).toContainText('Only orders already resting on Hyperliquid keep working')
  const renew = dialog.getByRole('link', { name: 'Renew now' })
  await expect(renew).toHaveAttribute('href', RENEW_HREF)
  await expect(renew).toBeFocused()
  await page.screenshot({ path: 'test-results/agent-expiry-prompt.png' })

  await dialog.getByRole('button', { name: 'Later' }).click()
  await expect(prompt).toHaveCount(0)
  // The banner stays.
  await expect(page.getByTestId('agent-expiry').getByRole('status')).toBeVisible()
  // "Later" holds across a reload of the tab, then the prompt comes back.
  await page.reload()
  await expect(page.getByTestId('trader-workspace')).toBeVisible()
  await expect(prompt).toHaveCount(0)
  await page.clock.fastForward(4 * HOUR + 60_000)
  await expect(dialog).toBeVisible()
})

test('inside 24 hours new trades are refused and the prompt comes back sooner', async ({
  page,
}) => {
  await page.clock.install()
  await openFixtureWorkspace(page, 6 * HOUR + 10 * 60_000)
  const notice = page.getByTestId('agent-expiry').getByRole('alert')
  await expect(notice).toHaveAttribute('data-state', 'new_risk_blocked')
  await expect(notice).toContainText('Krio demo · New trades are refused')
  await expect(notice).toContainText('expires in 6 hours')
  await expect(notice).toContainText('Closes still work until then')
  const dialog = page.getByRole('alertdialog', { name: 'Hyperliquid key expiring' })
  await expect(dialog).toContainText('New trades are refused. The Hyperliquid key expires in 6')
  await page.screenshot({ path: 'test-results/agent-expiry-blocked.png' })

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(dialog.getByRole('link', { name: 'Renew now' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Later' })).toBeVisible()
  await page.screenshot({ path: 'test-results/agent-expiry-blocked-phone.png' })
  await dialog.getByRole('button', { name: 'Later' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(notice.getByRole('link', { name: 'Renew now' })).toBeVisible()
  await page.clock.fastForward(HOUR + 60_000)
  await expect(dialog).toBeVisible()
})

test('after expiry trading is paused, in the banner and the prompt', async ({ page }) => {
  await openFixtureWorkspace(page, -2 * HOUR)
  const notice = page.getByTestId('agent-expiry').getByRole('alert')
  await expect(notice).toHaveAttribute('data-state', 'expired')
  await expect(notice).toContainText(
    'Krio demo · Trading paused: Hyperliquid key expired. Renew to resume.',
  )
  await expect(notice).toContainText(
    'Trad cannot place, cancel, move or close anything on this account',
  )
  const dialog = page.getByRole('alertdialog', { name: 'Hyperliquid key expired' })
  await expect(dialog).toContainText('Trading paused: Hyperliquid key expired. Renew to resume.')
  await expect(dialog.getByRole('link', { name: 'Renew now' })).toHaveAttribute('href', RENEW_HREF)
  await page.screenshot({ path: 'test-results/agent-expiry-expired.png' })
  await dialog.getByRole('button', { name: 'Later' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(notice).toBeVisible()
})
