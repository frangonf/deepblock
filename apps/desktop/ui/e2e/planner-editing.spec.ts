import { expect, test } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';

const plan = 'http://127.0.0.1:8010/plan/';
type Saved = { id: string; label: string; start: string; status: string };

async function save(request: APIRequestContext, date: string, operations: object[]): Promise<Saved[]> {
  const response = await request.post(`${plan}replan?date=${date}`, { data: { operations } });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).revisions.at(-1).blocks;
}
const block = (label: string, start: string, more = {}) => ({ op: 'create', label, start, duration: 60, ...more });
const card = (page: Page, label: string) => page.getByTestId('calendar-event').filter({ hasText: label });
const editor = (page: Page) => page.getByTestId('planner-inline-editor');

test('typed changes survive Save, and a retired block leaves the calendar usable', async ({ page, request }) => {
  const date = '2061-03-01';
  await save(request, date, [block('Alpha', '09:00')]);
  await page.goto('/planner?date=' + date);
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await page.getByLabel('Label', { exact: true }).fill('Beta');
  await page.getByLabel('Start', { exact: true }).fill('11:00');
  await page.getByText('Apply to draft').click();

  await card(page, 'Beta').click();
  await editor(page).getByLabel('Label', { exact: true }).fill('Beta typed');
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('Apply or cancel the open block, then save.')).toBeVisible();
  await expect(editor(page).getByLabel('Label', { exact: true })).toBeFocused();
  await expect(editor(page).getByLabel('Label', { exact: true })).toHaveValue('Beta typed');

  await page.getByLabel('Draft actions').click();
  await page.getByTestId('planner-discard-draft').click();
  await expect(editor(page)).toHaveCount(0);
  await card(page, 'Alpha').click();
  await expect(editor(page).getByLabel('Label', { exact: true })).toHaveValue('Alpha');
  await editor(page).getByLabel('Label', { exact: true }).fill('Alpha typed');
  await page.getByText('Apply to draft').click();
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  await expect(card(page, 'Alpha typed')).toBeVisible();
});
