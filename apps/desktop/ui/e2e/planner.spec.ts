import { expect, test } from './fixtures';

test('planner supports add, artifact, and revise flows', async ({ page }) => {
  const suffix = Date.now().toString().slice(-6);
  const blockLabel = `Deep Work ${suffix}`;
  const artifact = `https://example.com/${suffix}`;
  const activeRevisionId = () =>
    page.getByTestId('revision-column').first().getAttribute('data-revision-id');

  await page.goto('/planner');
  await page.getByTestId('planner-view-list').click();


  await page.getByRole('button', { name: 'Add block' }).click();
  await page.getByLabel('Label').fill(blockLabel);
  await page.getByLabel('Start', {exact:true}).fill('07:00');
  await page.getByLabel('Duration (minutes)').fill('90');
  await page.getByRole('button', { name: 'Apply to draft' }).click();

  await expect(page.getByText(blockLabel)).toBeVisible();

  await page.getByTestId('planner-commit-replan').click();
  await expect(page.getByText('All changes saved')).toBeVisible();
  const row = page.getByTestId('planner-block').filter({ hasText: blockLabel }).first();
  await row.getByText('More actions').click();
  await row.getByRole('button', { name: 'Artifacts' }).click();
  await page.getByPlaceholder('https://github.com/... or docs/notes.md').fill(artifact);
  await page.getByRole('button', { name: 'Add artifact' }).click();
  await expect(page.getByRole('dialog').getByText(artifact)).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();

  const previousRevision = await activeRevisionId();
  await page.getByLabel('Plan actions', { exact: true }).click();
  await page.getByRole('button', { name: 'Revise', exact: true }).click();
  await page.getByLabel('Reason').fill(`Need revision ${suffix}`);
  await page.getByRole('button', { name: 'Create revision' }).click();

  await expect
    .poll(async () => await activeRevisionId())
    .not.toBe(previousRevision);

  await page.getByRole('button', { name: 'Show history' }).click();
  await expect.poll(async () => page.getByTestId('revision-column').count()).toBeGreaterThan(1);
});
