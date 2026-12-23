import { expect, test } from './fixtures';

test('task details persist and repeats only prefill a proposal', async ({ request, page }) => {
  const api = 'http://127.0.0.1:8010/backlog';
  const task = (await (await request.post(api, { data: { label: 'Outline reference' } })).json()).at(-1);
  try {
    await page.goto('/backlog?date=2049-06-07');
    const card = page.getByTestId('backlog-' + task.id);
    await card.getByRole('button', { name: 'Task details' }).click();
    await card.getByLabel('Estimate in minutes').fill('45');
    await card.getByLabel(/Repeat every/).fill('7');
    await card.getByLabel('Waiting').check();
    await card.getByRole('button', { name: 'Save details' }).click();
    await expect(card.getByText('45 min')).toBeVisible();
    await page.reload();
    await card.getByText('Repeat on 2049-06-14').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('input[value="Outline reference"]')).toBeVisible();
  } finally {
    await request.delete(api + '/' + task.id);
  }
});
