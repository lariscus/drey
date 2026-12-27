import { reloadApp, test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { arrangeDocks, sizeWindow } from './fixtures/fidelity-desk';
import { openMenu } from './fixtures/menu';
import { shoot } from './fixtures/window-shot';

/**
 * A site asks one of the owner's tabs for a certificate. Chromium takes the choice from the store of the computer, which
 * no test may touch, so the question of Electron is put by the test, with invented certificates.
 */
const CERTIFICATES = [
  { subjectName: 'Robin Keller', issuerName: 'Norderwiek Test Office', fingerprint: 'sha256/a', validExpiry: 1_861_920_000 },
  { subjectName: 'Robin Keller, Harbour Club', issuerName: 'Harbour Test Office', fingerprint: 'sha256/b', validExpiry: 1_830_297_600 },
];

/** Puts Electron's question about the page in the tab; what is sent stands in `sent` later. */
const siteAsks = (app: ElectronApplication, site: string): Promise<void> =>
  app.evaluate(({ app: one, session, webContents }, { from, list }) => {
    const store = session.fromPartition('persist:webtab');
    const page = webContents.getAllWebContents().find((contents) => contents.session === store);
    const kept = globalThis as unknown as { sent?: string[] };
    kept.sent ??= [];
    one.emit('select-client-certificate', { preventDefault: () => undefined }, page, from, list, (given?: { subjectName: string }) => kept.sent!.push(`${from} ${given?.subjectName ?? 'none'}`));
  }, { from: site, list: CERTIFICATES });
const sent = (app: ElectronApplication): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { sent: string[] }).sent);

test.use({ appConfig: { appearance: { theme: 'dark' } } });

async function openPage(page: Page, app: ElectronApplication): Promise<void> {
  await sizeWindow(app);
  await arrangeDocks(page, { left: ['Files'], shown: ['Files'], collapsed: [], flexes: {} });
  await reloadApp(page);
  await app.evaluate(({ session }) => session.fromPartition('persist:webtab').protocol.handle('https', () => new Response('<!doctype html><title>Ferry club</title><body style="font:16px Georgia;padding:40px"><h1>Ferry club</h1>', { headers: { 'content-type': 'text/html' } })));
  await openMenu(page, 'File');
  await page.locator('app-menu-button .mb-sub .row', { hasText: 'New browser tab' }).click();
  await page.locator('.drey-browser-toolbar input').fill('https://members.ferries.example/');
  await page.locator('.drey-browser-toolbar input').press('Enter');
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((one) => one.getTitle() === 'Ferry club'))).toBe(true);
}

test('a certificate goes only to the site he chose it for, and an Enter sends none', async ({ page, electronApp }) => {
  await openPage(page, electronApp);
  const question = page.getByRole('dialog', { name: 'Send a certificate?' });
  await siteAsks(electronApp, 'members.ferries.example:443');
  await expect(question).toContainText('https://members.ferries.example:443');
  await expect(question.getByRole('button', { name: 'Send none' })).toBeFocused();
  await expect(question.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await shoot(electronApp, 'certificate-question');
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await siteAsks(electronApp, 'members.ferries.example:443');
  expect(await sent(electronApp)).toEqual(['members.ferries.example:443 none', 'members.ferries.example:443 none']);

  await siteAsks(electronApp, 'members.ferries.example:8443');
  await question.getByRole('radio', { name: /Harbour Club/ }).check();
  await question.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(async () => (await sent(electronApp)).at(-1)).toBe('members.ferries.example:8443 Robin Keller, Harbour Club');

  // A picture or a frame asks from elsewhere; the tab goes on before he answers.
  await siteAsks(electronApp, 'pictures.example:443');
  await expect(question).toContainText('The tab shows https://members.ferries.example:443.');
  await shoot(electronApp, 'certificate-question-other-site');
  await electronApp.evaluate(({ session, webContents }) => webContents.getAllWebContents().find((one) => one.session === session.fromPartition('persist:webtab'))!.loadURL('https://members.ferries.example/next'));
  await expect(question).toHaveCount(0);
  expect((await sent(electronApp)).at(-1)).toBe('pictures.example:443 none');

  // A window that is loaded anew shows the question that stands open.
  await siteAsks(electronApp, 'other.example:443');
  await expect(question).toContainText('https://other.example:443');
  await reloadApp(page);
  await expect(question).toContainText('https://other.example:443');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await sent(electronApp)).at(-1)).toBe('other.example:443 none');
});
