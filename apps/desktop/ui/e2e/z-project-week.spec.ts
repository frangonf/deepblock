import { test, expect } from './fixtures';
const api = 'http://127.0.0.1:8010';
test('project estimate to week slot to approved block and journal', async ({ page, request }) => {
  const when = '2058-02-04';
  await page.goto('/settings');
  await page.getByLabel('Project name', { exact: true }).fill('Piano');
  await page.getByRole('button', { name: 'Add project', exact: true }).click();
  await expect(page.getByText('Piano · personal', { exact: true })).toBeVisible();
  const project = (await (await request.get(api + '/context')).json()).projects.find(
    (item: { name: string }) => item.name === 'Piano',
  );
  const task = (await (await request.post(api + '/backlog', { data: { label: 'Practice Bach' } })).json()).at(
    -1,
  );
  try {
    await page.goto('/backlog?date=' + when);
    const card = page.getByTestId('backlog-' + task.id);
    await card.getByText('Task details').click();
    await card.getByRole('combobox', { name: 'Project' }).selectOption(project.id);
    await card.getByLabel('Estimate in minutes').fill('40');
    await card.getByText('Save details').click();
    await expect(card.getByText(/Piano · 40 min/)).toBeVisible();
    await page.goto('/week?date=' + when);
    await page.getByRole('combobox', { name: /Choose or drag a task/ }).selectOption(task.id);
    const day = page.locator('main h2 a[aria-current="date"]').locator('../..');
    await day.getByRole('link', { name: 'Propose 09:00' }).click();
    await expect(page.getByLabel('Label', { exact: true })).toHaveValue(task.label);
    await page.getByRole('button', { name: 'Apply to draft' }).click();
    await page.getByTestId('planner-commit-replan').click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    const plan = await (await request.get(api + '/plan/' + when)).json();
    const block = plan.revisions.at(-1).blocks[0];
    expect(block.duration).toBe(40);
    expect(block.metadata.project_id).toBe(project.id);
    expect(block.metadata.backlog_task_id).toBe(task.id);
    await page.goto('/notes?date=' + when);
    await page.getByText('Journal and search').click();
    await page.getByRole('button', { name: 'Note on Practice Bach' }).click();
    await page.getByRole('button', { name: 'Piano', exact: true }).click();
    await expect(page.getByTestId('notes-editor')).toHaveValue(/\[\[project:/);
    await expect
      .poll(async () => (await (await request.get(api + '/notes/' + when)).json()).content)
      .toContain(block.id);
    await page.getByText('Find notes for Piano').click();
    await expect(page.getByRole('link', { name: /Piano/ })).toBeVisible();
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});

test('a ten-hour estimate proposes two linked days without a saved revision', async ({ page, request }) => {
  const created = await request.post(api + '/backlog', { data: { label: 'Multi-day proposal' } });
  const task = (await created.json()).at(-1);
  try {
    const changed = await request.patch(api + '/backlog/' + task.id, {
      data: { base: task, status: 'todo', details: { estimate: 600 } },
    });
    expect(changed.ok()).toBe(true);
    await page.goto('/week?date=2058-03-20');
    await page.getByRole('combobox', { name: /Choose or drag a task/ }).selectOption(task.id);
    await page.getByText('Calendar context', { exact: true }).click();
    await page.getByLabel('Calendar file').setInputFiles({
      name: 'personal.ics',
      mimeType: 'text/calendar',
      buffer: Buffer.from(
        [
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'BEGIN:VEVENT',
          'UID:day',
          'SUMMARY:Protected',
          'DTSTART;VALUE=DATE:20580318',
          'DTEND;VALUE=DATE:20580319',
          'END:VEVENT',
          'END:VCALENDAR',
        ].join('\r\n'),
      ),
    });
    await expect(page.getByText(/Protected/)).toBeVisible();
    await page.getByText('Preview sessions across days').click();
    const links = page.locator('details[open] ol a');
    await expect(links).toHaveCount(2);
    await expect(links.first()).toHaveAttribute('href', /date=2058-03-19/);
    await expect(links.last()).toHaveAttribute('href', /date=2058-03-20/);
    await expect(links.first()).toHaveAttribute('href', /duration=480/);
    await expect(links.last()).toHaveAttribute('href', /duration=120/);
    await links.last().click();
    await expect(page.getByLabel('Duration (minutes)', { exact: true })).toHaveValue('120');
    const when = new URL(page.url()).searchParams.get('date');
    expect((await (await request.get(api + '/plan/' + when)).json()).revisions[0].blocks).toHaveLength(0);
  } finally {
    await request.delete(api + '/backlog/' + task.id);
  }
});
