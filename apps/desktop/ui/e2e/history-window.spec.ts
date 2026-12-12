import { test, expect } from './fixtures';
import type { components } from '../src/lib/contract';

test('a long calendar history keeps every revision reachable and aligned while panning', async ({
  page,
  request,
}) => {
  const date = '2064-06-09';
  const api = 'http://127.0.0.1:8010/plan/';
  async function save(operations: unknown[]): Promise<components['schemas']['DayPlan']> {
    const response = await request.post(api + 'replan?date=' + date, { data: { operations } });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  let plan = await save([{ op: 'create', label: 'Day one', start: '12:00', duration: 60 }]);
  const block_id = plan.revisions[0].blocks[0].id;
  for (let n = 2; n <= 12; n++) {
    plan = await save([{ op: 'update', block_id, label: 'Version ' + n }]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/planner?date=' + date);
  const current = page.getByTestId('planner-calendar');
  const currentScroll = current.getByTestId('planner-calendar-column');
  await current.getByTestId('calendar-event').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Show history' }).click();
  const strip = page.getByRole('region', { name: 'Plan revisions' });
  const first = strip.getByRole('region', { name: 'Revision A', exact: true });
  const previous = strip.getByRole('region', { name: 'Revision K', exact: true });
  const columns = strip.getByTestId('planner-calendar-column');
  await expect(strip.getByTestId('calendar-resource-header')).toHaveCount(12);
  await expect(previous.getByTestId('calendar-event')).toHaveText(/Version 11/);
  await expect(first.getByTestId('calendar-event')).toHaveCount(0);
  expect(await columns.count()).toBeLessThan(6);
  const initial = await currentScroll.evaluate((node) => node.scrollTop);
  expect(initial).toBeGreaterThan(0);

  await strip.evaluate((node) => {
    node.scrollLeft = -node.scrollWidth;
  });
  await expect(first.getByTestId('calendar-event')).toBeInViewport();
  await expect(previous.getByTestId('calendar-event')).toHaveCount(0);
  const firstScroll = first.getByTestId('planner-calendar-column');
  await expect.poll(() => firstScroll.evaluate((node) => node.scrollTop)).toBeCloseTo(initial, 0);
  await firstScroll.evaluate((node) => {
    node.scrollTop += 55;
  });
  await expect.poll(() => currentScroll.evaluate((node) => node.scrollTop)).toBeCloseTo(initial + 55, 0);

  await page.setViewportSize({ width: 1440, height: 840 });
  await expect(
    strip.getByRole('region', { name: 'Revision C', exact: true }).getByTestId('calendar-event'),
  ).toBeInViewport();
  await page.getByRole('button', { name: 'Current plan', exact: true }).click();
  await expect(current.getByTestId('calendar-event')).toBeInViewport();
  await expect(previous.getByTestId('calendar-event')).toBeInViewport();
  await expect(first.getByTestId('calendar-event')).toHaveCount(0);
  expect(await columns.count()).toBeLessThan(9);
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  expect(await (await request.get(api + date)).json()).toEqual(plan);
});
