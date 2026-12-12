import { expect, test } from './fixtures';
test('entry offers a time range, keeps the typed label until accepted and suggests a free slot', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/planner?date=2053-05-04');
  const add = page.getByRole('button', { name: 'Add block', exact: true });
  await add.click();
  const label = page.getByLabel('Label', { exact: true });
  await label.fill('Write proposal 9–11');
  const proposal = page.getByRole('button', { name: 'Use 09:00 for 120 min' });
  await expect(proposal).toBeVisible();
  await expect(label).toHaveValue('Write proposal 9–11');
  await proposal.click();
  await expect(label).toHaveValue('Write proposal');
  await expect(page.getByLabel('Duration (minutes)', { exact: true })).toHaveValue('120');
  await expect(page.getByLabel('Focus rating', { exact: true })).toBeHidden();
  const apply = page.getByRole('button', { name: 'Apply to draft' });
  await expect(apply).toBeInViewport({ ratio: 1 });
  await apply.click();
  await add.click();
  await expect(page.getByLabel('Start', { exact: true })).toHaveValue('11:00');
});
