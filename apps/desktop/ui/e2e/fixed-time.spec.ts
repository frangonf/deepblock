import { test, expect } from './fixtures';
test('a confirmed call survives ripple, collision and interruption before an explicit release', async ({
  page,
  request,
}) => {
  const when = '2058-05-22';
  const api = 'http://127.0.0.1:8010/plan/';
  expect(
    (
      await request.post(api + 'replan?date=' + when, {
        data: {
          operations: [
            { op: 'create', label: 'Write', start: '09:00', duration: 60 },
            {
              op: 'create',
              label: 'Client call',
              start: '10:00',
              duration: 60,
              status: 'confirmed',
              metadata: { source_tag: 'client' },
            },
          ],
        },
      })
    ).ok(),
  ).toBe(true);
  await page.goto('/planner?date=' + when);
  const event = (label: string) => page.getByTestId('calendar-event').filter({ hasText: label });
  await event('Write').click();
  await page.getByLabel('Duration (minutes)', { exact: true }).fill('90');
  await page.getByText('Apply to draft').click();
  await expect(page.getByRole('alert')).toContainText('Client call is fixed');
  await expect(page.getByTestId('planner-commit-replan')).toBeDisabled();
  await page.getByText('Use next gap at 11:00').click();
  await page.getByText('Apply to draft').click();
  await expect(event('Write')).toHaveAttribute('aria-label', /11:00/);
  await page.getByRole('button', { name: 'Undo edit' }).click();
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await page.getByLabel('Label', { exact: true }).fill('Read');
  await page.getByLabel('Start', { exact: true }).fill('10:00');
  await page.getByText('Apply to draft').click();
  await expect(page.getByRole('alert')).toContainText('Client call');
  await page.keyboard.press('Escape');
  await page.getByText('Replan after an interruption').click();
  await page.getByText('Select remaining flexible blocks').click();
  await expect(page.getByRole('checkbox', { name: /Client call/ })).toBeDisabled();
  await expect(page.getByText(/Write.*→ 11:00/)).toBeVisible();
  await page.getByText('Replan after an interruption').click();
  await event('Client call').click();
  await page.getByRole('checkbox', {name:'Fixed time',exact:true}).uncheck();
  await page.getByText('Apply to draft').click();
  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const saved = (await (await request.get(api + when)).json()).revisions;
  expect(saved).toHaveLength(2);
  expect(saved[0].blocks[1].metadata).toEqual({ source_tag: 'client' });
  expect(saved[1].blocks[1].metadata).toEqual({ source_tag: 'client', fixed_time: false });
});
