import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { test, expect } from './fixtures/drey';
import { workerPort } from './fixtures/worker-port';

/**
 * req-604: a line that reports how something ended takes the muted outcome ink -- Settings → Assistant's
 * Connection row after *Test connection*: green-ish (`--ink-success`) when the endpoint answered, rose
 * (`--ink-error`) when it did not, same size and weight as the quiet description it replaces. Both
 * modes. Each launch runs under a temp home of its own (`fixtures/drey.ts`); the endpoint is a local
 * mock with thirteen models, the failing one a port nobody listens on.
 *
 * With `DREY_FIDELITY_SHOTS=1` the row is shot per mode and outcome into `test-results/outcome-inks/`
 * (or `DREY_SHOTS_DIR`).
 */

const OK_PORT = workerPort(27361); // its own: a mock server outlives its spec in the worker (assistant-stop serves 27341)
const DEAD_PORT = workerPort(27362);
const SHOTS = process.env['DREY_SHOTS_DIR'] ?? path.resolve(__dirname, '..', 'test-results', 'outcome-inks');

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url ?? '').endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: Array.from({ length: 13 }, (_, i) => ({ id: `model-${i + 1}` })) }));
    return;
  }
  res.writeHead(404);
  res.end();
});
// Playwright loads a spec module more than once per worker; the first listener serves them all.
server.on('error', (err) => {
  if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
});
server.listen(OK_PORT, '127.0.0.1');
test.afterAll(() => server.close());

const CASES = [
  { outcome: 'success', port: OK_PORT, cls: 'status-ok', token: '--ink-success' },
  { outcome: 'failure', port: DEAD_PORT, cls: 'status-error', token: '--ink-error' },
] as const;

// One theme: the light set of these tokens is checked without a launch by shared/theme-contrast.spec.ts.
for (const theme of ['dark'] as const) {
  for (const c of CASES) {
    test.describe(`outcome ink, ${c.outcome}, ${theme} (req-604)`, () => {
      test.use({
        appConfig: {
          plugins: { disabled: ['sample', 'tickets'] },
          appearance: { theme },
          llm: { enabled: true, provider: 'lmstudio', baseUrl: `http://127.0.0.1:${c.port}/v1`, apiKey: null, model: 'model-1' },
        },
      });

      test('the Connection row reports in its ink', async ({ page, electronApp }) => {
        // Wide enough that the row's line reads as one line, as on the owner's screen.
        await electronApp.evaluate(({ BrowserWindow }) => {
          for (const win of BrowserWindow.getAllWindows()) {
            if (win.webContents.getURL().startsWith('app://')) win.setContentSize(2400, 1000);
          }
        });
        await expect.poll(() => page.evaluate(() => document.documentElement.dataset['theme'] ?? '')).toBe(theme);
        await page.keyboard.press('Control+,');
        await page.locator('app-settings .category', { hasText: /^\s*Assistant\s*$/ }).first().click();
        const row = page.locator('[data-setting-key="llm.test"]');
        // The row's name labels the button (`for`), so its accessible name is *Connection*.
        await row.locator('#llm-test').click();
        const line = row.locator('.sc-desc');
        await expect(line).toHaveClass(new RegExp(c.cls));
        if (c.outcome === 'success') {
          await expect(line).toContainText('13');
        }
        const drawn = await line.evaluate((el, token) => {
          const probe = document.createElement('span');
          probe.style.color = `var(${token})`;
          document.body.append(probe);
          const want = getComputedStyle(probe).color;
          probe.remove();
          const s = getComputedStyle(el);
          const name = el.parentElement?.querySelector('.sc-name') as HTMLElement;
          const n = getComputedStyle(name);
          return { color: s.color, want, size: s.fontSize, weight: s.fontWeight, nameSize: n.fontSize, nameWeight: n.fontWeight };
        }, c.token);
        expect(drawn.color).toBe(drawn.want);
        expect(drawn.size).toBe(drawn.nameSize);
        expect(drawn.weight).toBe(drawn.nameWeight);
        if (process.env['DREY_FIDELITY_SHOTS']) {
          fs.mkdirSync(SHOTS, { recursive: true });
          await row.screenshot({ path: path.join(SHOTS, `connection-${c.outcome}-${theme}.png`) });
        }
      });
    });
  }
}
