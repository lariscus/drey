import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';
import { ENABLED, SEED, panel } from './fixtures/terminal-panel';

/**
 * `terminal.typeCommand`: another plugin puts a command at the prompt of a new terminal, and nothing runs until the
 * owner presses Enter. Real shells; the other plugin is a few lines of this spec.
 */

const ASKING = `
export default {
  activate(api) {
    window.askTerminal = (id, payload) => api.commands.has(id) ? new Promise((answer) => api.commands.run(id, { ...payload, answer })) : Promise.resolve('no terminal');
  },
};
`;
const PLUGIN = {
  'plugin.json': JSON.stringify({ id: 'asking', name: 'Asking', version: '1.0.0', requires: { sdk: '1.226' }, description: 'Written by the spec', renderer: 'renderer/index.js' }),
  'renderer/index.js': ASKING,
};

type Asking = { askTerminal?: (id: string, payload: { command: string; cwd: string }) => Promise<string | null> };

async function ask(page: Page, id: string, command: string, cwd: string): Promise<string | null> {
  await page.waitForFunction(() => (window as unknown as Asking).askTerminal !== undefined);
  return page.evaluate(([name, payload]) => (window as unknown as Required<Asking>).askTerminal(name, payload), [id, { command, cwd }] as const);
}

/** The built-in shells of this system. The login shell is one that says when it reads a line: `sh` and the old bash of macOS do not. */
const SHELLS: readonly { profile: string; command: string; env?: Record<string, string> }[] =
  process.platform === 'win32'
    ? [
        { profile: 'windows-powershell', command: 'Set-Content -Path made.txt -Value "it ran"' },
        { profile: 'cmd', command: 'echo "it ran"> made.txt' },
      ]
    : [{ profile: 'login-shell', command: 'echo "it ran" > made.txt', env: { SHELL: process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash' } }];

for (const { profile, command, env } of SHELLS) {
  test.describe(`a command to type into ${profile}`, () => {
    test.use({
      launchEnv: env ?? {},
      seedVault: { ...SEED, 'repo/readme.md': '# Repo\n' },
      userDataPlugins: { asking: PLUGIN, terminal: { 'config.json': JSON.stringify({ defaultProfile: profile }) } },
      appConfig: { plugins: { ...ENABLED.plugins, enabled: ['terminal', 'asking'] } },
    });

    test('stands at the prompt of a new terminal and runs only at Enter', async ({ page, vaultDir, cspViolations }) => {
      test.setTimeout(120_000);
      await page.locator('app-editor, .empty').first().waitFor();
      const repo = path.join(vaultDir, 'repo');
      const made = path.join(repo, 'made.txt');

      expect(await ask(page, 'terminal.canTypeCommand', command, repo)).toBeNull();
      expect(await ask(page, 'terminal.typeCommand', `${command}\r`, repo)).toBe('The command has more than one line.');
      expect(await ask(page, 'terminal.typeCommand', command, path.join(vaultDir, 'gone'))).toBe('The start folder no longer exists.');
      await expect(panel(page).locator('.term-tab')).toHaveCount(0);

      expect(await ask(page, 'terminal.typeCommand', command, repo)).toBeNull();
      await expect(panel(page).locator('.term-tab')).toHaveCount(1);
      // Long enough for a command that was run to have written its file.
      await page.waitForTimeout(3_000);
      expect(fs.existsSync(made)).toBe(false);
      await page.screenshot({ path: test.info().outputPath(`typed-${profile}.png`) });
      await page.keyboard.press('Enter');
      await expect.poll(() => fs.existsSync(made) && fs.readFileSync(made, 'utf8'), { timeout: 15_000 }).toContain('it ran');

      expect(await ask(page, 'terminal.typeCommand', command, repo)).toBeNull();
      await expect(panel(page).locator('.term-tab')).toHaveCount(2);
      expect(cspViolations).toEqual([]);
    });
  });
}

test.describe('a command to type while the Terminal is off', () => {
  test.use({ seedVault: SEED, userDataPlugins: { asking: PLUGIN }, appConfig: { plugins: { disabled: ['sample', 'terminal'], enabled: ['asking'] } } });

  test('is not offered', async ({ page, vaultDir }) => {
    expect(await ask(page, 'terminal.typeCommand', 'dir', vaultDir)).toBe('no terminal');
  });
});
