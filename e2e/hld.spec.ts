import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import { E2E_DB } from '../playwright.config.ts';

const sql = postgres(E2E_DB, { onnotice: () => {} });
test.afterAll(() => sql.end());

async function startAttempt(page: Page, mode: 'Practice' | 'Interview') {
  await page.goto('/');
  await page.getByRole('link', { name: /URL Shortener/ }).click();
  await expect(page.getByRole('heading', { name: 'URL Shortener' })).toBeVisible();
  await page.getByRole('radio', { name: new RegExp(mode) }).click();
  await page.getByRole('button', { name: mode === 'Practice' ? 'Start practice' : /Start interview/ }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  return page.url().split('/a/')[1];
}

test('board: components from the list, arrows from ports, names typed straight in', async ({ page }) => {
  await startAttempt(page, 'Practice');
  await page.getByRole('button', { name: 'Hide brief' }).click();
  const canvas = page.locator('canvas.excalidraw__canvas.interactive');
  await canvas.waitFor();
  const box = (await canvas.boundingBox())!;
  const editor = page.locator('textarea.excalidraw-wysiwyg');

  // A component from the list lands in the middle with its name selected: typing renames it.
  const list = page.getByRole('complementary', { name: 'Components' });
  await list.getByRole('button', { name: 'Cache', exact: true }).click();
  await expect(editor).toBeVisible();
  await page.keyboard.type('Redis');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Search, then Enter, adds the best match (a log, not a service that mentions Kafka).
  await page.getByLabel('Search components').fill('kafka');
  await page.getByLabel('Search components').press('Enter');
  await expect(editor).toHaveValue('Log / stream');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // A drawn box opens its name straight away.
  await page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Rectangle' }).click();
  await page.mouse.move(box.x + 380, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 540, box.y + 190, { steps: 6 });
  await page.mouse.up();
  await expect(editor).toBeVisible();
  await page.keyboard.type('API');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // Hovering the middle of its bottom side shows the ports; dragging from there draws an arrow
  // that ends on the cache even though it's dropped inside it.
  await page.mouse.move(box.x + 460, box.y + 170);
  await page.mouse.move(box.x + 460, box.y + 190, { steps: 3 });
  await expect(page.locator('.board-port')).toHaveCount(4);
  await expect(page.locator('.board-port--hot')).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();

  await expect
    .poll(
      async () => {
        const raw = (await sql`select content from artifacts where kind = 'board'`)[0]?.content;
        if (!raw) return '';
        const els = (JSON.parse(raw) as { elements: { id: string; type: string; text?: string; isDeleted?: boolean; containerId?: string; startBinding?: { elementId: string }; endBinding?: { elementId: string } }[] }).elements.filter((e) => !e.isDeleted);
        const label = (id?: string) => els.find((e) => e.type === 'text' && e.containerId === id)?.text;
        return els.filter((e) => e.type === 'arrow').map((a) => `${label(a.startBinding?.elementId)} -> ${label(a.endBinding?.elementId)}`).join(';');
      },
      { timeout: 10_000 },
    )
    .toBe('API -> Redis');

  // Clicking the already-selected box opens its name again.
  await page.mouse.click(box.x + 400, box.y + 160);
  await page.mouse.click(box.x + 400, box.y + 160);
  await expect(editor).toHaveValue('API');
});

test('catalog filters by company and searches', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Problems' })).toBeVisible();
  await expect(page.getByRole('link', { name: /URL Shortener/ })).toBeVisible();
  await page.getByRole('button', { name: 'Netflix', exact: true }).first().click();
  await expect(page.getByRole('link', { name: /Chat/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /URL Shortener/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByPlaceholder(/Search problems/).fill('bitly');
  await expect(page.getByRole('link', { name: /URL Shortener/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Rate Limiter/ })).toHaveCount(0);
});

test('practice: notes and board autosave, timer pauses, finish shows the review', async ({ page }) => {
  await startAttempt(page, 'Practice');
  await expect(page.getByRole('heading', { name: 'Functional requirements' })).toBeVisible();

  const req = page.getByRole('textbox', { name: 'Requirements' });
  await req.fill('Read heavy, 100:1\nSkewed popularity');

  // Draw a rectangle on the board.
  const canvas = page.locator('canvas.excalidraw__canvas.interactive');
  await canvas.waitFor();
  await page.getByRole('toolbar', { name: 'Drawing tools' }).getByRole('button', { name: 'Rectangle' }).click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 360, box.y + 260);
  await page.mouse.down();
  await page.mouse.move(box.x + 560, box.y + 380, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await sql`select content from artifacts where kind = 'board'`)[0]?.content ?? '', { timeout: 10_000 })
    .toContain('"type": "rectangle"');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Requirements' })).toHaveValue('Read heavy, 100:1\nSkewed popularity');

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();

  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Finish' }).click();
  await expect(page).toHaveURL(/\/review$/);
  await expect(page.getByRole('tab', { name: 'Checklist' })).toBeVisible();
  await page.getByText('Called out the 100:1 read/write ratio').click();
  await expect(page.getByText(/1\/\d+ covered/)).toBeVisible();
  await page.getByRole('radio', { name: 'Lean hire' }).click();
  await page.getByRole('tab', { name: 'Reference' }).click();
  await expect(page.getByText('Code generation', { exact: false }).first()).toBeVisible();

  await page.goto('/history');
  // The finished attempt (the board test leaves another one in progress).
  const row = page.getByRole('row', { name: /URL Shortener/ }).filter({ hasText: 'Checklist' });
  await expect(row).toContainText('Checklist 1/');
  await expect(row).toContainText('Lean hire');
});

test('interview: submits itself and locks at 0:00', async ({ page }) => {
  const id = await startAttempt(page, 'Interview');
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Requirements' }).fill('typed before time ran out');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });

  // Bring the deadline close, then reload so the page picks it up.
  await sql`update attempts set deadline = now() + interval '3 seconds' where id = ${id}`;
  await page.reload();
  await expect(page).toHaveURL(/\/review$/, { timeout: 15_000 });
  await expect(page.getByRole('status').filter({ hasText: 'Time ran out' })).toBeVisible();
  await expect(page.getByText(/Auto-submitted at/)).toBeVisible();

  const [row] = await sql`select status, locked from attempts where id = ${id}`;
  expect(row).toEqual({ status: 'finished', locked: true });
  // The workspace URL now goes to the review.
  await page.goto(`/a/${id}`);
  await expect(page).toHaveURL(/\/review$/);
  await expect(page.getByRole('button', { name: 'Reopen' })).toHaveCount(0);
});
