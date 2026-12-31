import * as fs from 'node:fs';
import * as path from 'node:path';
import { openAssistant } from './fixtures/assistant-head';
import { sendFromComposer } from './fixtures/composer-send';
import { test, expect, reloadApp, type ElectronApplication, type Page } from './fixtures/drey';
import { arrangeDocks, ensureOut, OUT, sizeWindow } from './fixtures/fidelity-desk';
import { ScriptedModel } from './fixtures/scripted-model';
import { workerPort } from './fixtures/worker-port';

/**
 * Two everyday things Pia does: the dates of a trip as a calendar file that one click hands to the calendar program, and a
 * reminder at a time, which is a task line in today's note and a notification of the system. The model is scripted, and
 * neither the calendar program nor the notification is real. With `DREY_FIDELITY_SHOTS=1` it writes the pictures.
 */
const PORT = workerPort(27491);
const pad = (value: number): string => String(value).padStart(2, '0');
const dayOf = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const TODAY = dayOf(new Date());
const DAILY = `daily/${TODAY.slice(0, 4)}/${TODAY.slice(5, 7)}/${TODAY}.md`;

const ENTRIES = [
  { title: 'Night ferry to Heraklion', start: '2027-06-03T21:00', end: '2027-06-04T06:00', zone: 'Europe/Athens', place: 'Piraeus, gate E2', note: 'Booking 4711; cabin for two' },
  { title: 'Hotel Knossos', start: '2027-06-04', end: '2027-06-10', place: 'Heraklion' },
];
const model = new ScriptedModel([
  { name: 'title', when: { noTools: true }, reply: { content: 'Crete' } },
  { name: 'made', when: { afterTool: 'vault_calendar_file' }, reply: { content: 'The night ferry and the hotel are in a calendar file beside your plan.' } },
  { name: 'reminds', when: { afterTool: 'vault_write' }, reply: { content: 'I will remind you. Drey has to be running then.' } },
  { name: 'calendar', when: { offers: 'vault_calendar_file', user: /calendar entries/ }, reply: { toolCalls: [{ name: 'vault_calendar_file', args: { path: 'Travel/Crete.ics', entries: ENTRIES } }] } },
  {
    name: 'remind',
    when: { offers: 'vault_write', user: /Remind me/ },
    // The minute it is: the notification comes as soon as the line stands in the note.
    reply: () => {
      const now = new Date();
      return { toolCalls: [{ name: 'vault_write', args: { path: DAILY, mode: 'append', content: `- [ ] Call the garage \u23f0 ${dayOf(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}\n` } }] };
    },
  },
]);

test.use({
  seedVault: { 'Travel/Crete.md': '# Crete\n\nFerry on 3 June, hotel until 10 June.\n', [DAILY]: `# ${TODAY}\n\n- [ ] Water the plants\n` },
  appConfig: {
    appearance: { theme: 'light' },
    llm: { enabled: true, provider: 'openai-compat', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: null, model: 'scripted-model' },
    tools: { vault: { write: 'confirm' } },
  },
});
test.beforeAll(() => model.start(PORT));
test.afterAll(() => model.stop());

interface Seen {
  readonly opened: unknown[][];
}
interface Shown {
  readonly title: string;
  readonly body?: string;
  onclick: (() => void) | null;
}

/** Keeps what would go to the calendar program and to the system's notifications. */
async function standIns(page: Page, app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const seen: Seen = { opened: [] };
    (globalThis as unknown as { seen: Seen }).seen = seen;
    ipcMain.removeHandler('vault:open-externally');
    ipcMain.handle('vault:open-externally', (_event, ...args: unknown[]) => void seen.opened.push(args));
  });
  await page.addInitScript(() => {
    const shown: Shown[] = [];
    class Stub implements Shown {
      static readonly permission = 'granted';
      static readonly requestPermission = async (): Promise<string> => 'granted';
      onclick: (() => void) | null = null;
      readonly body?: string;
      constructor(readonly title: string, { body }: { body?: string } = {}) {
        this.body = body;
        shown.push(this);
      }
    }
    Object.assign(window, { Notification: Stub, shown });
  });
}

const notified = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { shown: Shown[] }).shown.map(({ title, body }) => `${title}: ${body}`));
const thread = (page: Page) => page.locator('.assistant-panel .assistant-thread').first();

async function start(page: Page, app: ElectronApplication, shown: readonly string[]): Promise<void> {
  await standIns(page, app);
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: [...shown], collapsed: [], flexes: {} });
  await reloadApp(page);
  await openAssistant(page);
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] === '1') {
    ensureOut();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

test('the dates of a trip become a calendar file, which one click opens in the calendar program', async ({ page, electronApp, vaultDir }) => {
  await start(page, electronApp, ['Files']);
  await sendFromComposer(page.locator('.assistant-panel').first(), 'Give me the dates for Crete as calendar entries');
  const question = page.getByRole('dialog');
  await expect(question).toContainText('Night ferry to Heraklion', { timeout: 30_000 });
  await expect(question).toContainText('2027-06-04 \u2013 2027-06-10');
  await shot(page, 'calendar-file-asked');
  expect(fs.existsSync(path.join(vaultDir, 'Travel', 'Crete.ics'))).toBe(false);
  await question.locator('button').last().click();

  const line = thread(page).locator('.changed-note');
  await expect(line).toContainText('Crete.ics', { timeout: 30_000 });
  const text = fs.readFileSync(path.join(vaultDir, 'Travel', 'Crete.ics'), 'utf8');
  expect(text).toContain('DTSTART;TZID=Europe/Athens:20270603T210000\r\n');
  expect(text).toContain('DTEND;VALUE=DATE:20270611\r\n');
  await shot(page, 'calendar-file-in-chat');
  await line.locator('.changed-note-open').click();
  await expect.poll(() => electronApp.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.opened.map(([file]) => file))).toEqual(['Travel/Crete.ics']);
});

test('a reminder at a time is a line in the note of the day, notifies once, and a click opens the line', async ({ page, electronApp, vaultDir }) => {
  await start(page, electronApp, ['Files', 'Tasks']);
  await sendFromComposer(page.locator('.assistant-panel').first(), 'Remind me to call the garage');
  await expect(thread(page).getByText('I will remind you.')).toBeVisible({ timeout: 30_000 });
  expect(fs.readFileSync(path.join(vaultDir, ...DAILY.split('/')), 'utf8')).toMatch(/- \[ \] Call the garage \u23f0 \d{4}-\d\d-\d\d \d\d:\d\d\n/);
  await expect.poll(() => notified(page)).toEqual([expect.stringMatching(/^Call the garage: \d\d:\d\d$/)]);

  const row = page.locator('.tasks-panel .find-task', { hasText: 'Call the garage' });
  await expect(row.locator('.find-badge')).toHaveText(/^Today \d\d:\d\d$/);
  await page.evaluate(() => (window as unknown as { shown: Shown[] }).shown[0]!.onclick!());
  await expect(page.locator('app-editor .cm-content .cm-line', { hasText: 'Call the garage' })).toBeVisible();
  await shot(page, 'reminder-in-note-and-panel');

  await reloadApp(page);
  await expect(row).toBeVisible({ timeout: 30_000 });
  expect(await notified(page)).toEqual([]);
  await row.locator('.find-task-box').click();
  await expect.poll(() => fs.readFileSync(path.join(vaultDir, ...DAILY.split('/')), 'utf8')).toMatch(/- \[x\] Call the garage/);
});
