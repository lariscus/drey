import * as fs from 'node:fs';
import * as path from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { familyOf, processAlive } from '../plugins/terminal/main/process-list';
import { expect, test } from './fixtures/drey';
import { parseRecord, SHELL_RECORD_ENV } from './fixtures/shell-sweep';
import { ENABLED, PINNED, SEED, firstPrompt, panel, run, shellReady, showTerminal } from './fixtures/terminal-panel';

/**
 * A terminal outlives a Drey that was ended hard: the next start shows the same one, with all it printed and what it
 * prints now. At a quit the one question about Drey Service names it, and the preselected answer ends it with the service.
 */
const OUT = path.resolve('test-results', 'terminal-survives');

/** How often a text stands in the terminal, also above what is in sight: what the find bar counts. */
async function found(page: Page, text: string): Promise<number> {
  const bar = panel(page).locator('.term-find');
  if (!(await bar.isVisible())) {
    await panel(page).locator('.term-pane .term-screen').first().click();
    await page.keyboard.press('Control+F');
  }
  await bar.getByRole('textbox').fill('');
  await expect(bar.locator('.term-find-count')).toHaveText('');
  await bar.getByRole('textbox').fill(text);
  await expect(bar.locator('.term-find-count')).toHaveText(/\d+ of \d+|No results/);
  return Number(/of (\d+)/.exec(await bar.locator('.term-find-count').innerText())?.[1] ?? 0);
}

const reaches = (page: Page, steps: number): Promise<void> => expect.poll(() => found(page, 'step '), { timeout: 30_000 }).toBeGreaterThan(steps);

const mainPage = (app: ElectronApplication): Promise<Page> =>
  expect.poll(() => app.windows().some((one) => one.url().startsWith('app://')), { timeout: 60_000 }).toBe(true).then(() => app.windows().find((one) => one.url().startsWith('app://'))!);

/** Answers the question at the quit with its preselected button, and keeps what it said. */
const answerQuit = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ dialog }) => {
    dialog.showMessageBox = ((...args: unknown[]) => {
      const { message, buttons, defaultId } = args.at(-1) as { message: string; buttons: string[]; defaultId: number };
      process.stdout.write(`[quit] ${JSON.stringify({ message, answer: buttons[defaultId] })}\n`);
      return Promise.resolve({ response: defaultId, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });

test.describe('a terminal and the end of Drey', () => {
  test.skip(process.platform !== 'win32', 'the built-in profiles are Windows shells');
  test.use({ seedVault: SEED, userDataPlugins: PINNED, appConfig: ENABLED });

  test('goes on through a crash, comes back with its output, and ends with Drey Service at the quit', async ({ electronApp, page, vaultDir, userDataDir }) => {
    test.setTimeout(240_000);
    fs.mkdirSync(OUT, { recursive: true });
    await page.locator('app-editor, .empty').first().waitFor();
    await showTerminal(page);
    const screen = await firstPrompt(page);
    await shellReady(page, screen, path.join(vaultDir, 'ready.txt'));
    await run(page, screen, "Clear-Host; cmd /c 'for /L %i in (1,1,600) do @(echo step %i& ping -n 2 127.0.0.1 >nul)'");
    await reaches(page, 2);
    await page.keyboard.press('Escape');
    await page.screenshot({ path: path.join(OUT, '1-before.png') });
    const env = await electronApp.evaluate(() => ({ ...process.env }) as Record<string, string>);
    const [shell] = parseRecord(fs.readFileSync(env[SHELL_RECORD_ENV], 'utf8'));
    const mainPid = await electronApp.evaluate(() => process.pid);

    // Task Manager's End task: none of Drey's own quit runs.
    process.kill(mainPid, 'SIGKILL');
    await expect.poll(() => processAlive(mainPid), { timeout: 20_000 }).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 12_000)); // longer than a service that follows Drey out waits for one
    expect(processAlive(shell.pid)).toBe(true);
    // Nothing runs unseen: what the service window draws names the terminal, and the icon's menu can end it.
    const { port, token } = JSON.parse(fs.readFileSync(path.join(env['USERPROFILE'], '.drey-engine', 'service.lock'), 'utf8')) as { port: number; token: string };
    const view = await (await fetch(`http://127.0.0.1:${port}/view`, { headers: { Authorization: `Bearer ${token}` } })).text();
    expect(view).toContain(JSON.stringify({ label: 'Terminals', detail: vaultDir, actions: ['stop'] }).slice(1, -1));
    expect(view).toContain('"label":"End terminals"');

    const second = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`], env });
    const child = second.process();
    let family: Awaited<ReturnType<typeof familyOf>> = [];
    try {
      const said: string[] = [];
      child.stdout?.on('data', (chunk: Buffer) => said.push(chunk.toString('utf8')));
      const again = await mainPage(second);
      await expect(panel(again).locator('.term-tab')).toHaveCount(1, { timeout: 60_000 });
      await reaches(again, 15);
      // Every step is there once: as many as the newest one counts.
      const steps = await found(again, 'step ');
      expect(await found(again, `step ${steps}`)).toBe(1);
      expect(await found(again, `step ${steps + 10}`)).toBe(0);
      await reaches(again, steps);
      await again.keyboard.press('Escape');
      await expect(panel(again).locator('.term-tab .term-tab-busy')).toHaveCount(1);
      await again.screenshot({ path: path.join(OUT, '2-after.png') });
      expect(parseRecord(fs.readFileSync(env[SHELL_RECORD_ENV], 'utf8')).map(({ pid }) => pid)).toEqual([shell.pid, shell.pid]);

      family = (await familyOf([shell.hostPid])) ?? [];
      expect(family.map(({ pid }) => pid)).toContain(shell.pid);
      await answerQuit(second);
      await second.close();
      expect(said.join('')).toContain('[quit] {"message":"A program is running in the terminal.","answer":"No"}');
    } finally {
      child.kill(); // a check that failed leaves no Drey behind; after the quit it is gone
    }
    await expect.poll(() => family.filter(({ pid }) => processAlive(pid)).map(({ name }) => name), { timeout: 20_000 }).toEqual([]);
    expect(fs.existsSync(path.join(env['USERPROFILE'], '.drey-engine', 'parts', 'terminal', 'host.json'))).toBe(false);
  });
});
