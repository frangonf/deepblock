import { writeFile } from 'node:fs/promises';
import { test, expect, type APIRequestContext, type Page } from './fixtures';
import type { components } from '../src/lib/contract';

const date = '2064-06-08';
const api = 'http://127.0.0.1:8010/plan/';
const blocks = 96;
const revisions = Number(process.env.DEEPBLOCK_BENCH_REVISIONS ?? 32);
if (!Number.isInteger(revisions) || revisions < 11 || revisions > 365) {
  throw new Error('DEEPBLOCK_BENCH_REVISIONS must be between 11 and 365');
}
type Plan = components['schemas']['DayPlan'];

async function seed(request: APIRequestContext) {
  async function save(operations: unknown[], number: number, base_revision?: Plan['revisions'][number]): Promise<Plan> {
    const response = await request.post(api + 'replan?active=true&date=' + date, {
      data: { operations, base_revision, reason: 'Snapshot ' + number },
    });
    expect(response.ok()).toBe(true);
    const plan = await response.json();
    await response.dispose();
    return plan;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  let plan = await save(
    Array.from({ length: blocks }, (_, i) => ({
      op: 'create',
      label: 'Block ' + i,
      start: pad(Math.floor(i / 4)) + ':' + pad((i % 4) * 15),
      duration: 15,
    })),
    1,
  );
  const first = plan.revisions[0].blocks[0];
  const writes: number[] = [];
  for (let i = 2; i <= revisions; i++) {
    const start = performance.now();
    plan = await save([{ op: 'update', block_id: first.id, label: 'Edit ' + i }], i, plan.revisions[0]);
    writes.push(Math.round(performance.now() - start));
  }
  const compact = plan;
  expect(compact.revisions).toHaveLength(1);
  plan = await (await request.get(api + date)).json();
  expect(plan.revisions).toHaveLength(revisions);
  expect(plan.revisions.at(-1)).toEqual(compact.revisions[0]);
  for (const revision of plan.revisions) expect(revision.blocks).toHaveLength(blocks);
  expect(plan.revisions[0].blocks[0].label).toBe('Block 0');
  const bytes = { active: Buffer.byteLength(JSON.stringify(compact)), full: Buffer.byteLength(JSON.stringify(plan)) };
  return { plan, bytes, earlyWrites: stats(writes.slice(0, 5)), lateWrites: stats(writes.slice(-5)) };
}

// Wait for the expected DOM and allow a frame for layout and paint. Include
// Playwright round trips in all timings so local runs use the same boundaries.
async function rendered(page: Page, columns: number) {
  await page.waitForFunction(
    ({ columns, blocks }) => {
      const current = document.querySelector('[data-testid="planner-calendar"]');
      const strip = current?.parentElement;
      const scroller = current?.querySelector('[data-testid="planner-calendar-column"]');
      if (!strip || !current || !scroller || strip.children.length !== columns) return false;
      const cards = current.querySelectorAll<HTMLElement>('[data-testid="calendar-event"]');
      if (cards.length !== blocks) return false;
      // This fixture edits one title and keeps block IDs and times stable.
      // Every visible history column must paint the same visible time slots.
      const viewport = scroller.getBoundingClientRect();
      const expected = [...cards].filter(card => {
        const rect = card.getBoundingClientRect();
        return rect.bottom > viewport.top && rect.top < viewport.bottom;
      }).map(card => card.dataset.blockId);
      if (!expected.length) return false;
      const bounds = strip.getBoundingClientRect();
      let visible = 0;
      for (const column of strip.children) {
        const rect = column.getBoundingClientRect();
        if (rect.left >= bounds.right || rect.right <= bounds.left) continue;
        visible++;
        if (column === current) continue;
        const mounted = new Set([...column.querySelectorAll<HTMLElement>('[data-block-id]')].map(card => card.dataset.blockId));
        if (!expected.every(id => mounted.has(id))) return false;
      }
      return visible > (columns === 1 ? 0 : 1);
    },
    { columns, blocks },
  );
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

async function sample(runs: number, work: () => Promise<void>, prepare?: () => Promise<void>) {
  await work();
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    await prepare?.();
    const start = performance.now();
    await work();
    ms.push(Math.round(performance.now() - start));
  }
  return stats(ms);
}

function stats(ms: number[]) {
  return { median: ms.toSorted((a, b) => a - b)[Math.floor(ms.length / 2)], ms };
}

test.use({
  viewport: { width: 1280, height: 800 },
  reducedMotion: 'reduce',
  locale: 'en-GB',
  timezoneId: 'UTC',
});

test('measure a dense day and its revision history', async ({ request, page, browser }, info) => {
  test.setTimeout(300_000);
  const { plan, bytes, earlyWrites, lateWrites } = await seed(request);
  const read = async (): Promise<Plan> => {
    const response = await request.get(api + date);
    expect(response.ok()).toBe(true);
    const result = await response.json();
    await response.dispose();
    return result;
  };
  const readPlan = await sample(11, async () => {
    expect((await read()).revisions).toHaveLength(revisions);
  });
  const calendar = await sample(5, async () => {
    await page.goto('/planner?date=' + date);
    await rendered(page, 1);
  });
  await expect(page.getByTestId('calendar-event').filter({ hasText: 'Edit ' + revisions })).toHaveCount(1);

  const history = await sample(
    3,
    async () => {
      await page.getByText('Show history', { exact: true }).click();
      await rendered(page, revisions);
    },
    async () => {
      await page.getByText('Hide history', { exact: true }).click();
      await rendered(page, 1);
    },
  );
  const mountedColumns = await page.getByTestId('planner-calendar-column').count();
  const mountedCards = await page.getByTestId('calendar-event').count();
  await expect(page.getByTestId('calendar-resource-header')).toHaveCount(revisions);
  await page.getByText('Review changes', { exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Review changes' });
  const slider = dialog.getByRole('slider');
  const latest = plan.revisions[revisions - 1];
  await expect(slider).toHaveAttribute('aria-valuetext', 'Revision ' + latest.id);
  const timeline = await sample(7, async () => {
    await slider.press('Home');
    await expect(slider).toHaveAttribute('aria-valuetext', 'Revision A');
    await expect(dialog.getByText('Snapshot 1', { exact: true })).toBeVisible();
    await slider.press('End');
    await expect(dialog).toContainText('Snapshot ' + revisions);
  });
  await page.keyboard.press('Escape');
  await page.getByText('Hide history', { exact: true }).click();
  await rendered(page, 1);
  const block = plan.revisions[revisions - 1].blocks[40];
  await page.getByRole('button', { name: /^Block 40 10:00/ }).press('Enter');
  const editor = page.getByTestId('planner-inline-editor');
  await editor.getByLabel('Label', { exact: true }).fill('Revised title');
  await editor.getByText('Apply to draft').click();
  async function waitForTitle(unsaved: boolean) {
    await page.waitForFunction(
      ({ id, title, unsaved }) => {
        const card = document.querySelector(`[data-testid="calendar-event"][data-block-id="${id}"]`);
        return card?.getAttribute('data-unsaved') === String(unsaved) && card.textContent?.includes(title);
      },
      { id: block.id, title: unsaved ? 'Revised title' : block.label, unsaved },
    );
  }
  await waitForTitle(true);
  const undoRedo = await sample(9, async () => {
    await page.keyboard.press('Control+z');
    await waitForTitle(false);
    await page.keyboard.press('Control+Shift+z');
    await waitForTitle(true);
  });
  await page.keyboard.press('Control+z');
  await waitForTitle(false);
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  expect(await read()).toEqual(plan);

  const output = JSON.stringify({
    platform: process.platform,
    chromium: browser.version(),
    blocks,
    revisions,
    earlyWrites,
    bytes,
    lateWrites,
    readPlan,
    calendar,
    history,
    timeline,
    mountedColumns,
    mountedCards,
    undoRedo,
  });
  console.log(output);
  await writeFile(info.outputPath('planner-timings.json'), output + '\n');
});
