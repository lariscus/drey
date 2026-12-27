import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, type ElectronApplication } from './drey';
import { OUT } from './fidelity-desk';

/** The window as it is on the screen, with the web page, which Playwright does not see. */
export async function shoot(app: ElectronApplication, name: string): Promise<void> {
  if (process.env['DREY_FIDELITY_SHOTS'] !== '1') {
    return;
  }
  await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
    win.focus();
    win.emit('focus');
    await new Promise((resolve) => setTimeout(resolve, 600));
  });
  const png = await app.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
    const win = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
    const { width, height } = win.getBounds();
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width, height } });
    return sources.find((one) => one.id === win.getMediaSourceId())?.thumbnail.toPNG().toString('base64') ?? null;
  });
  expect(png).not.toBeNull();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(png!, 'base64'));
}
