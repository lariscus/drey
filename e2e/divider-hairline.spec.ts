import { PNG } from 'pngjs';
import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * D-333: a separator is one device pixel wide at every display scale. At 125 % a
 * 1 CSS px box with a background at a fractional position snapped its two edges on their own and
 * painted 2 device pixels; a border is floored to whole device pixels. The spec shoots the
 * window at the display scale, reads the pixels across each line and counts the ones that have
 * the separator colour: exactly one. The right dock's edge is moved over five consecutive widths
 * (the fractions repeat every 4 px at 125 %, every 2 px at 150 %).
 */

// The fractional scales are where a 1 px box snapped to two device pixels; at 100 % it cannot.
const SCALES = [1.25, 1.5] as const;
const WINDOW = { width: 1600, height: 900 };
const DOCK_WIDTHS = [600, 601, 602, 603, 604];

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

type Orientation = 'column' | 'row';

/** Where a line is, in CSS px: its orientation and the leading edge of its 1 px. */
interface Line {
  readonly name: string;
  readonly orientation: Orientation;
  readonly at: number;
  /** The scan crosses the line here, in CSS px along the line. */
  readonly along: number;
}

async function sizeWindow(app: ElectronApplication, page: Page): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents.getURL().startsWith('app://')) {
        win.unmaximize();
        win.setContentSize(size.width, size.height);
      }
    }
  }, WINDOW);
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(WINDOW.width);
}

/** The separator token as the page resolves it. */
async function separatorColour(page: Page): Promise<Rgb> {
  const text = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.color = 'var(--divider-faint)';
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(text);
  if (!m) {
    throw new Error(`cannot read --divider-faint: ${text}`);
  }
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
}

/** Where each line is now, read from the elements that carry it (CSS px); a line whose element is not there is named in `missing`. */
function measureLines(page: Page): Promise<{ lines: Line[]; missing: string[] }> {
  return page.evaluate(() => {
    const lines: Line[] = [];
    const missing: string[] = [];
    const add = (name: string, selector: string, place: (r: DOMRect) => Omit<Line, 'name'>): void => {
      const el = document.querySelector(selector);
      if (el) {
        lines.push({ name, ...place(el.getBoundingClientRect()) });
      } else {
        missing.push(name + ' (' + selector + ')');
      }
    };
    add('right dock divider', '.divider-x[aria-label="Resize right dock"]', (r) => ({ orientation: 'column', at: r.left, along: r.top + r.height / 2 }));
    add('rail inner edge', 'app-rail', (r) => ({ orientation: 'column', at: r.right - 1, along: r.top + r.height / 2 }));
    add('status bar top', 'app-status-bar', (r) => ({ orientation: 'row', at: r.top, along: r.left + r.width * 0.6 }));
    add('title bar foot', 'app-titlebar', (r) => ({ orientation: 'row', at: r.bottom - 1, along: r.left + r.width / 2 }));
    add('tab band foot', 'app-band-bar', (r) => ({ orientation: 'row', at: r.bottom - 1, along: r.right - 40 }));
    add('right dock strip foot', 'app-dock[side="right"] app-dock-strip', (r) => ({ orientation: 'row', at: r.bottom - 1, along: r.right - 8 }));
    return { lines, missing };
  });
}

/** Decodes the whole window and counts the pixels of the separator colour in a strip across the line. */
async function pixelsOfSeparator(page: Page, line: Line, colour: Rgb, scale: number): Promise<number[]> {
  const png = PNG.sync.read(await page.screenshot());
  expect(png.width).toBe(Math.round(WINDOW.width * scale));
  const centre = Math.round(line.at * scale);
  const across = Math.round(line.along * scale);
  const hits: number[] = [];
  for (let d = -8; d <= 9; d += 1) {
    const x = line.orientation === 'column' ? centre + d : across;
    const y = line.orientation === 'column' ? across : centre + d;
    if (x < 0 || y < 0 || x >= png.width || y >= png.height) {
      continue;
    }
    const i = (png.width * y + x) * 4;
    if (png.data[i] === colour.r && png.data[i + 1] === colour.g && png.data[i + 2] === colour.b) {
      hits.push(d);
    }
  }
  return hits;
}

async function setRightDockWidth(page: Page, width: number): Promise<void> {
  const edge = page.locator('.divider-x[aria-label="Resize right dock"]');
  const box = await edge.boundingBox();
  if (!box) {
    throw new Error('no right dock edge');
  }
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(WINDOW.width - width, from.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await page.locator('app-dock[side="right"]').boundingBox())?.width ?? 0)).toBe(width);
  // Rest the pointer on the plain editor: a hovered handle takes the hover colour.
  await page.mouse.move(WINDOW.width / 2, WINDOW.height / 2);
}

for (const scale of SCALES) {
  test.describe(`separators at display scale ${scale}`, () => {
    test.use({
      seedVault: { 'Welcome.md': '# Welcome\n\nA note that keeps the editor open.\n' },
      launchArgs: [`--force-device-scale-factor=${scale}`],
    });

    test('every separator is one device pixel wide, at several dock widths', async ({ page, electronApp }) => {
      await sizeWindow(electronApp, page);
      await page.locator('app-files-panel .node.file', { hasText: 'Welcome.md' }).click();
      await expectActiveNote(page, 'Welcome.md');
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(scale);
      const colour = await separatorColour(page);

      for (const width of DOCK_WIDTHS) {
        await setRightDockWidth(page, width);
        const { lines, missing } = await measureLines(page);
        expect.soft(missing, 'every separator is on the page').toEqual([]);
        for (const line of lines) {
          const hits = await pixelsOfSeparator(page, line, colour, scale);
          expect.soft(hits, `${line.name} at ${scale}x, right dock ${width} px, line at ${line.at}`).toHaveLength(1);
        }
      }
    });
  });
}
