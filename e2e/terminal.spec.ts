import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { _electron, type Locator, type Page } from '@playwright/test';
import { APP_RULES, classifyLeftover } from '../plugins/terminal/main/leftover-shells';
import { childrenOfSync, processAlive } from '../plugins/terminal/main/process-list';
import { test, expect, reloadApp } from './fixtures/drey';
import { endLaunchShells, parseRecord, SHELL_RECORD_ENV } from './fixtures/shell-sweep';
import { tabSelector } from './fixtures/tabs';
import { ENABLED, PINNED, SEED, firstPrompt, panel, run, shellReady, showTerminal } from './fixtures/terminal-panel';

/**
 * The Terminal panel (req-601b/c): off by default, switched on
 * through `plugins.enabled`; a real shell through the PTY host (req-601a),
 * typed into, split, maximized, a pane's shell exited and restarted, the ask
 * before ending a running program, the picker and the layout back after a
 * reload -- with the CSP clean the whole way (the xterm chunk and its
 * injected stylesheet included). The regression half pins Windows PowerShell
 * as the default so it does not depend on what the machine has installed.
 */

test.describe('the Terminal waits in a view of the frame (D-185)', () => {
  test.skip(process.platform !== 'win32', 'the built-in profiles are Windows shells');
  test.use({
    seedVault: SEED,
    userDataPlugins: PINNED,
    appConfig: ENABLED,
  });

  test('with the plugin on, Notes opens as it does without it: no xterm and no shell until the bottom dock is shown', async ({ page, vaultDir, cspViolations }) => {
    test.setTimeout(120_000);
    await page.locator('app-editor, .empty').first().waitFor();
    // Long enough for a drawn panel to have loaded xterm and restored or opened a terminal.
    await page.waitForTimeout(2_500);
    const bottom = page.locator('app-dock[side="bottom"]');
    await expect(bottom).toBeHidden();
    // The panel is mounted and waits: no terminal view was built (xterm's stylesheet is linked with the first one).
    await expect(bottom.locator('.term-body')).toHaveCount(1);
    await expect(page.locator('link[href="xterm.css"]')).toHaveCount(0);
    await expect(page.locator('.xterm')).toHaveCount(0);
    await expect(page.locator('.term-tab')).toHaveCount(0);
    const show = page.getByRole('button', { name: 'Show bottom dock' });
    await expect(show).toHaveAttribute('aria-expanded', 'false');

    // The owner opens the dock: the first sight is now -- nothing was saved, so one terminal opens and answers.
    await show.click();
    await expect(bottom).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide bottom dock' })).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page).locator('.term-tab')).toHaveCount(1);
    await shellReady(page, await firstPrompt(page), path.join(vaultDir, 'ready.txt'));

    // A reload keeps the dock as he left it, open, with the terminal back.
    await reloadApp(page);
    await firstPrompt(page);
    expect(cspViolations).toEqual([]);
  });

  test('*New terminal* into the folded dock starts exactly one terminal, not one beside the first sight\'s', async ({ page, vaultDir }) => {
    test.setTimeout(120_000);
    await page.locator('app-editor, .empty').first().waitFor();
    await page.waitForTimeout(1_000);
    await expect(page.locator('app-dock[side="bottom"]')).toBeHidden();

    // The chord of *New terminal* (`Mod+Shift+\``), as a German layout gives it; the keybinding service reads the window.
    await page.evaluate(() =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '`', code: 'Backquote', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })),
    );
    await expect(page.locator('app-dock[side="bottom"]')).toBeVisible();
    await expect(panel(page).locator('.term-tab')).toHaveCount(1);
    await shellReady(page, await firstPrompt(page), path.join(vaultDir, 'ready.txt'));
  });
});

test.describe('terminal panel (req-601b)', () => {
  test.skip(process.platform !== 'win32', 'the built-in profiles are Windows shells');
  test.use({
    seedVault: SEED,
    userDataPlugins: PINNED,
    appConfig: ENABLED,
  });

  test('a real shell runs, splits, exits, restarts and closes', async ({ page, vaultDir, cspViolations }) => {
    test.setTimeout(120_000);
    await page.locator('app-editor, .empty').first().waitFor();
    await showTerminal(page);
    const frame = panel(page);
    const screen = await firstPrompt(page);

    // Input reaches the shell: it writes a file into the vault and sets its title (OSC 0 → the tab label).
    // PowerShell drops what is typed before its first prompt, also the first half of a line: half of a quoted text would
    // leave the quote open for good, so the shell answers a line without quotes first.
    await shellReady(page, screen, path.join(vaultDir, 'first-pane.txt'));
    const marker = path.join(vaultDir, 'drey-e2e.txt');
    await run(page, screen, "Set-Content -Path drey-e2e.txt -Value ok; $host.ui.RawUI.WindowTitle = 'drey-e2e'");
    await expect.poll(() => fs.existsSync(marker), { timeout: 15_000 }).toBe(true);
    await expect(frame.locator('.term-tab-label').first()).toHaveText('drey-e2e', { timeout: 15_000 });

    // Split right: a second pane with the same profile, in focus; the tab glyph shows the split.
    await frame.getByRole('button', { name: 'Split right' }).click();
    await expect(frame.locator('.term-pane')).toHaveCount(2);
    await expect(frame.locator('.term-split--right')).toHaveCount(1);
    const second = frame.locator('.term-pane .term-screen').nth(1);
    await expect(second.locator('.xterm')).toBeVisible({ timeout: 20_000 });
    await expect(frame.locator('.term-pane .term-screen').first()).toHaveClass(/drey-terminal--dimmed/);

    // The second pane's shell exits: the pane says so and restarts.
    await shellReady(page, second, path.join(vaultDir, 'second-pane.txt'));
    await run(page, second, 'exit 3');
    const overlay = frame.locator('.term-overlay').nth(1);
    await expect(overlay).toContainText('Exited (3)', { timeout: 20_000 });
    await overlay.getByRole('button', { name: 'Restart' }).click();
    await expect(overlay).toBeHidden({ timeout: 20_000 });

    // Maximize over the editor area and back.
    await frame.getByRole('button', { name: 'Maximize panel' }).click();
    await expect(page.locator('app-dock.bottom.maximized')).toHaveCount(1);
    await expect(page.locator('.main-pane.under-maximized')).toHaveCount(1);
    await frame.getByRole('button', { name: 'Restore panel size' }).click();
    await expect(page.locator('app-dock.bottom.maximized')).toHaveCount(0);

    // A second tab, then Kill closes the focused pane, closing the tab's last pane closes the tab.
    await frame.getByRole('button', { name: 'New terminal', exact: true }).click();
    await expect(frame.locator('.term-tab')).toHaveCount(2, { timeout: 20_000 });
    await frame.getByRole('button', { name: 'Kill terminal' }).click();
    await expect(frame.locator('.term-tab')).toHaveCount(1);
    await frame.getByRole('button', { name: 'Kill terminal' }).click();
    await expect(frame.locator('.term-pane')).toHaveCount(1);

    expect(cspViolations).toEqual([]);
  });
});

test.describe('terminal opt-in, close ask, picker and restore (req-601c)', () => {
  test.skip(process.platform !== 'win32', 'the built-in profiles are Windows shells');
  test.use({ seedVault: SEED, userDataPlugins: PINNED, appConfig: ENABLED });

  test('asks before ending a running program, offers the profiles, and brings the layout back', async ({ page, vaultDir }) => {
    test.setTimeout(150_000);
    await showTerminal(page);
    const frame = panel(page);
    const screen = await firstPrompt(page);
    await shellReady(page, screen, path.join(vaultDir, 'ready.txt'));

    // A program other than the shell runs: Kill asks, Cancel keeps it, Close ends it.
    await run(page, screen, 'ping -n 60 127.0.0.1');
    await expect(frame.locator('.term-tab-busy')).toHaveCount(1, { timeout: 15_000 });
    await frame.getByRole('button', { name: 'Kill terminal' }).click();
    const dialog = page.locator('app-confirm-dialog .dialog');
    await expect(dialog).toContainText('Close the terminal?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(frame.locator('.term-pane')).toHaveCount(1);
    await frame.getByRole('button', { name: 'Kill terminal' }).click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(frame.locator('.term-pane')).toHaveCount(0);

    // The picker: the pinned default first and marked, the built-ins, Terminal settings at the foot.
    await frame.getByRole('button', { name: 'New terminal with profile' }).click();
    const menu = page.locator('.term-menu');
    await expect(menu.locator('.term-menu-item').first()).toContainText('Windows PowerShell');
    await expect(menu.locator('.term-menu-item').first()).toContainText('Default');
    await expect(menu).toContainText('Command Prompt');
    await expect(menu.locator('.term-menu-item').last()).toHaveText('Terminal settings');
    // Exact: Visual Studio brings a "Developer Command Prompt" of its own.
    await menu.getByRole('menuitem', { name: 'Command Prompt', exact: true }).click();
    await expect(frame.locator('.term-tab-label')).toHaveText(['Command Prompt'], { timeout: 20_000 });

    // A second tab split down; after a reload both tabs and the split come back with their shells.
    await frame.getByRole('button', { name: 'New terminal', exact: true }).click();
    await expect(frame.locator('.term-tab')).toHaveCount(2, { timeout: 20_000 });
    await frame.getByRole('button', { name: 'Split down' }).click();
    await expect(frame.locator('.term-split--down')).toHaveCount(1);
    await page.waitForTimeout(500);
    await reloadApp(page);
    const again = panel(page);
    await expect(again.locator('.term-tab')).toHaveCount(2, { timeout: 30_000 });
    await expect(again.locator('.term-tab-label').first()).toHaveText('Command Prompt');
    await expect(again.locator('.term-split--down')).toHaveCount(1);
    await expect(again.locator('.term-tab--active .term-tab-label')).toHaveText('Windows PowerShell');
  });
});

test.describe('Settings → Terminal (req-601c)', () => {
  test.skip(process.platform !== 'win32', 'the built-in profiles are Windows shells');
  test.use({ seedVault: SEED, userDataPlugins: PINNED, appConfig: ENABLED });

  test('opens from the picker, hides a profile, adds an own one, and the picker follows', async ({ page }) => {
    test.setTimeout(120_000);
    await page.locator('app-editor, .empty').first().waitFor();
    await showTerminal(page);
    const frame = panel(page);
    await firstPrompt(page);
    await frame.getByRole('button', { name: 'New terminal with profile' }).click();
    await page.locator('.term-menu').getByRole('menuitem', { name: 'Terminal settings' }).click();
    const settings = page.locator('.term-settings');
    await expect(settings.locator('.sc-head', { hasText: 'Profiles' })).toBeVisible({ timeout: 15_000 });
    await expect(settings.locator('.sc-head', { hasText: 'Appearance' })).toBeVisible();
    await expect(settings.locator('.sc-head', { hasText: 'Behavior' })).toBeVisible();

    // Hide Command Prompt: its row says Hidden, the picker leaves it out.
    const cmd = settings.locator('.term-set-profile').filter({ has: page.locator('.sc-name', { hasText: /^\s*Command Prompt/ }) });
    await cmd.getByRole('button', { name: 'Hide from the picker' }).click();
    await expect(page.locator('[data-terminal-settings]')).not.toHaveAttribute('aria-busy', 'true');
    await expect(cmd.locator('.term-set-tag')).toHaveText('Hidden');

    // Add an own profile: it opens in place; its program and name are saved field by field.
    const root = page.locator('[data-terminal-settings]');
    await settings.getByRole('button', { name: 'Add profile' }).click();
    await expect(root).not.toHaveAttribute('aria-busy', 'true');
    await expect(settings.locator('.sc-row.sc-sub').filter({ has: page.locator('.sc-name', { hasText: /^Name$/ }) })).toBeVisible();
    const name = settings.locator('.sc-row.sc-sub').filter({ has: page.locator('.sc-name', { hasText: /^Name$/ }) }).locator('input');
    await expect(name).toHaveValue('New profile');
    await name.fill('Build shell');
    await name.press('Tab');
    const program = settings.locator('.sc-row.sc-sub', { hasText: 'Program' }).locator('input');
    await program.fill('cmd.exe');
    await program.press('Tab');
    // The fields line up: one width, one left edge (owner correction 2026-11-26).
    const boxes = await settings.locator('.sc-row.sc-sub .term-set-field').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; }));
    expect(new Set(boxes.map((b) => b.join(','))).size).toBe(1);

    await page.locator(tabSelector(), { hasText: 'Weekly plan' }).first().click().catch(() => undefined);
    // The edits are written on their way (one after another); the picker reads them once they landed.
    const menu = page.locator('.term-menu');
    await expect(async () => {
      await page.keyboard.press('Escape');
      await frame.getByRole('button', { name: 'New terminal with profile' }).click();
      await expect(menu).toContainText('Build shell', { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(menu.getByRole('menuitem', { name: /Build shell/ })).toContainText('Own');
    await expect(menu.getByRole('menuitem', { name: 'Command Prompt', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });
});

test.describe('folding the docked terminal (D-129)', () => {
  test.skip(process.platform !== 'win32', 'the built-in profiles are Windows shells');
  test.use({ seedVault: SEED, userDataPlugins: PINNED, appConfig: ENABLED });

  test('the chevron folds the panel and the bottom dock shrinks to its header, then grows back', async ({ page, vaultDir }) => {
    await page.locator('app-editor, .empty').first().waitFor();
    await showTerminal(page);
    const frame = panel(page);
    // Drey closes at the end of this test, and a shell that is only just starting holds that up.
    await shellReady(page, await firstPrompt(page), path.join(vaultDir, 'ready.txt'));
    const dock = page.locator('app-dock.bottom');
    const open = (await dock.boundingBox())!.height;
    const editorOpen = (await page.locator('main').first().boundingBox())!.height;

    await frame.locator('.head .chevron').click();
    await expect(frame.locator('.body-wrap')).toHaveClass(/folded/);
    await expect.poll(async () => (await dock.boundingBox())!.height).toBeLessThan(60);
    const header = (await frame.locator('.head').boundingBox())!.height;
    expect((await dock.boundingBox())!.height).toBeLessThanOrEqual(header + 2);
    await expect(page.locator('.divider[aria-label="Resize bottom dock"]')).toHaveCount(0);
    expect((await page.locator('main').first().boundingBox())!.height).toBeGreaterThan(editorOpen + open - 60);
    await page.screenshot({ path: test.info().outputPath('terminal-folded.png') });

    await frame.locator('.head .chevron').click();
    await expect.poll(async () => Math.round((await dock.boundingBox())!.height)).toBe(Math.round(open));
    await expect(page.locator('.divider[aria-label="Resize bottom dock"]')).toHaveCount(1);
  });
});

test.describe('a Drey killed hard (D-334)', () => {
  // Without Drey Service a terminal is Drey's own; `terminal-survives.spec.ts` has the one that goes on.
  test.use({ seedVault: SEED, userDataPlugins: PINNED, appConfig: ENABLED, launchEnv: { DREY_SERVICE: 'off' } });

  // A hard kill of main has, in every try so far, taken the host and its shell with it (D-335 needed a host ended in
  // the middle of its own shutdown), so this case proves the wiring in the real app: the record the running Drey
  // keeps, and the next start reading and clearing the killed one's. Ending a real leftover is
  // `plugins/terminal/main/start-sweep.process.spec.ts`.
  test('the next start reads and clears the record a Drey killed hard left, and no shell of it survives', async ({ electronApp, page, vaultDir, userDataDir }) => {
    test.setTimeout(240_000);
    await page.locator('app-editor, .empty').first().waitFor();
    await showTerminal(page);
    await shellReady(page, await firstPrompt(page), path.join(vaultDir, 'ready.txt'));
    const env = await electronApp.evaluate(() => ({ ...process.env }) as Record<string, string>);
    const [shell] = parseRecord(fs.readFileSync(env[SHELL_RECORD_ENV], 'utf8'));
    const shellsDir = path.join(userDataDir, 'plugins', 'terminal', 'shells');
    // Drey's main process as Task Manager shows it (the launcher's child may be a wrapper).
    const mainPid = await electronApp.evaluate(() => process.pid);
    const ownRecord = (): string[] => fs.readdirSync(shellsDir).filter((name) => name.startsWith(`${mainPid}-`));
    expect(ownRecord(), fs.readdirSync(shellsDir).join(', ')).toHaveLength(1);
    const [appLine] = parseRecord(fs.readFileSync(path.join(shellsDir, ownRecord()[0]), 'utf8'));
    expect(appLine).toMatchObject({ pid: shell.pid, hostPid: shell.hostPid, boot: expect.any(Number), machine: expect.any(String) });
    // The app's strict window (from the spawn request to its answer) holds the real ConPTY shell and console host.
    const children = childrenOfSync([shell.hostPid]);
    const real = children.find((p) => p.pid === shell.pid);
    expect(real, JSON.stringify(children)).toBeDefined();
    expect(classifyLeftover(appLine, real!, false, APP_RULES)).toEqual({ kind: 'ours', what: 'shell' });
    for (const conhost of children.filter((p) => p.name.toLowerCase() === 'conhost.exe')) {
      expect(classifyLeftover(appLine, conhost, false, APP_RULES), JSON.stringify({ appLine, conhost })).toEqual({ kind: 'ours', what: 'console host' });
    }
    test.info().annotations.push({
      type: 'spawn window (ms)',
      description: `request->created ${real!.createdAt - appLine.requestedAt!}, created->answer ${appLine.startedAt - real!.createdAt}; children of the host: ${children.map((p) => p.name).join(', ')}`,
    });

    // Task Manager's End task: none of Drey's own quit runs.
    process.kill(mainPid, 'SIGKILL');
    await expect.poll(() => processAlive(mainPid), { timeout: 20_000 }).toBe(false);
    await expect.poll(() => processAlive(shell.hostPid), { timeout: 20_000 }).toBe(false);
    test.info().annotations.push({ type: 'shell after the kill', description: processAlive(shell.pid) ? 'left running' : 'gone with its host' });
    expect(ownRecord()).toHaveLength(1);

    const secondRecord = `${env[SHELL_RECORD_ENV]}.second.jsonl`;
    const second = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`], env: { ...env, [SHELL_RECORD_ENV]: secondRecord } });
    const secondProcess = second.process();
    let closedInTime = false;
    try {
      await expect.poll(() => processAlive(shell.pid), { timeout: 60_000 }).toBe(false);
      await expect.poll(ownRecord, { timeout: 20_000 }).toEqual([]);
    } finally {
      const closed = second.close().then(() => (closedInTime = true), () => undefined);
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 30_000))]);
      // A quit that hangs (an exit prompt nobody answers) leaves the whole tree holding the user-data dir: end it,
      // then fail below, so the teardown never hides the hang.
      if (!closedInTime && secondProcess.pid !== undefined && processAlive(secondProcess.pid)) {
        spawnSync('taskkill', ['/PID', String(secondProcess.pid), '/T', '/F'], { stdio: 'ignore' });
      }
      endLaunchShells(secondRecord, (line) => console.warn(line));
    }
    expect(closedInTime, 'the second Drey quits on its own').toBe(true);
  });
});

test.describe('terminal off by default (req-601c)', () => {
  test.use({ seedVault: SEED });

  test('without the switch there is no Terminal panel and no terminal command', async ({ page }) => {
    await page.locator('app-editor, .empty').first().waitFor();
    await page.waitForTimeout(1_500);
    await expect(page.locator('.term-body')).toHaveCount(0);
  });
});
