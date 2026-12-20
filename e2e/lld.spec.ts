import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import { E2E_DB } from '../playwright.config.ts';

const sql = postgres(E2E_DB, { onnotice: () => {} });
test.afterAll(() => sql.end());

// The reference solution, minus EV charging (its error type only exists from that stage on).
const solution = readFileSync(new URL('../content/lld/parking-lot/ts/reference/lot.ts', import.meta.url), 'utf8')
  .replace('NoChargerError, ', '')
  .replace('throw new NoChargerError(', 'throw new ParkingError(');

async function replaceEditorText(page: Page, text: string) {
  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(text);
}

/** CodeMirror only renders the lines in view: scroll until the line is there. */
async function revealLine(page: Page, text: string) {
  const line = page.locator('.cm-line', { hasText: text });
  await page.locator('.cm-scroller').evaluate((el) => el.scrollTo(0, 0));
  for (let i = 0; i < 40 && (await line.count()) === 0; i++) {
    await page.locator('.cm-scroller').evaluate((el) => el.scrollBy(0, 250));
  }
  return line;
}

const runTests = (page: Page) => page.getByRole('button', { name: /Run tests/ }).click();

test('lld: run tests, unlock follow-ups, debug a test, finish with hidden tests', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: /Low level design/ }).click();
  await page.getByRole('link', { name: /Parking Lot/ }).click();
  await page.getByRole('radio', { name: /TypeScript/ }).click();
  await page.getByRole('radio', { name: /Practice/ }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const attemptId = page.url().split('/a/')[1];

  // The starter fails.
  await expect(page.locator('.cm-content')).toContainText('createParkingLot');
  await runTests(page);
  await expect(page.getByLabel('error').or(page.getByLabel('failed')).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Base: Park and leave/)).toBeVisible();

  // A working solution passes the base stage and unlocks the first follow-up.
  await replaceEditorText(page, solution);
  await runTests(page);
  await expect(page.getByRole('status').filter({ hasText: /unlocked: Hourly pricing/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('FROM THE INTERVIEWER')).toBeVisible();

  // Fees are already implemented: the next run unlocks EV charging.
  await runTests(page);
  await expect(page.getByRole('status').filter({ hasText: /unlocked: EV charging/ })).toBeVisible({ timeout: 60_000 });
  const passed = await page.getByLabel('passed').count();
  expect(passed).toBeGreaterThanOrEqual(11);

  // Breakpoint on the fee rule (F9 on the cursor's line), then debug one fees test.
  await (await revealLine(page, 'if (minutes < 15) return 0;')).click();
  await page.keyboard.press('F9');
  await expect(page.locator('.cm-bp:visible')).toHaveCount(1);
  const feeLine = solution.split('\n').findIndex((l) => l.includes('if (minutes < 15) return 0;')) + 1;
  await expect.poll(() => page.evaluate((id) => localStorage.getItem(`doodle.bp.${id}`), attemptId)).toContain(String(feeLine));

  await page.getByRole('button', { name: 'Debug every started hour is charged' }).click();
  await expect(page.locator('.cm-paused-line')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.cm-paused-line')).toContainText('if (minutes < 15) return 0;');
  await expect(page.getByText(/HourlyPricing\.fee/).first()).toBeVisible();
  await expect(page.getByText('minutes', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/lld-debug-paused.png' });

  // Continue: it stops again for the second leave() in the test, then runs to the end.
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.locator('.cm-paused-line')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByText(/The test finished|debug session ended/i).first()).toBeVisible({ timeout: 30_000 });

  // Finish: hidden tests run and show on the review.
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Finish' }).click();
  await expect(page).toHaveURL(/\/review$/);
  await expect.poll(async () => (await sql`select hidden_state from attempts where id = ${attemptId}`)[0]?.hidden_state, { timeout: 60_000 }).toBe('done');
  await page.reload();
  await expect(page.getByText(/hidden/i).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/lld-review.png', fullPage: true });
});

test('lld java: the debugger stops in your code and shows the arguments', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: /Low level design/ }).click();
  await page.getByRole('link', { name: /Parking Lot/ }).click();
  await page.getByRole('radio', { name: /^Java/ }).click();
  await page.getByRole('radio', { name: /Practice/ }).click();
  await page.getByRole('button', { name: 'Start practice' }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  await expect(page.locator('.cm-content')).toContainText('public class Lot implements ParkingLot');

  await runTests(page);
  await expect(page.getByRole('button', { name: 'Debug carGetsFirstCompactSpotOnLevel0' })).toBeVisible({ timeout: 60_000 });

  // Breakpoint by clicking the gutter next to park's body.
  const line = await revealLine(page, 'public Ticket park(');
  const lineBox = (await line.boundingBox())!;
  const gutter = page.locator('.cm-breakpoint-gutter');
  const gutterBox = (await gutter.boundingBox())!;
  await page.mouse.click(gutterBox.x + gutterBox.width / 2, lineBox.y + lineBox.height * 1.5);
  await expect(page.locator('.cm-bp:visible')).toHaveCount(1);

  await page.getByRole('button', { name: 'Debug carGetsFirstCompactSpotOnLevel0' }).click();
  await expect(page.locator('.cm-paused-line')).toContainText('UnsupportedOperationException', { timeout: 60_000 });
  await expect(page.getByText('Lot.park').first()).toBeVisible();
  await expect(page.getByText('LotBaseTest.carGetsFirstCompactSpotOnLevel0').first()).toBeVisible();
  await expect(page.getByText('"CAR-1"')).toBeVisible();
  await expect(page.getByText('CAR', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/lld-java-debug.png' });

  await page.getByRole('button', { name: /^Stop/ }).click();
  await expect(page.locator('.cm-paused-line')).toHaveCount(0);
});
