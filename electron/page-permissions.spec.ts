import { describe, expect, it, vi } from 'vitest';
import type { WebContents } from 'electron';
import { PagePermissions, refuseAll, type PermissionAsk } from './page-permissions';

const APP = 'app://app';
const ask = (over: Partial<PermissionAsk>): PermissionAsk => ({ permission: 'media', from: `${APP}/index.html`, mainPage: true, media: ['audio'], address: '', ...over });

describe('the microphone', () => {
  it('is for the main window’s own page, while somebody dictates, and without a camera', () => {
    const rules = new PagePermissions(APP, () => null);
    expect(rules.allows(ask({}))).toBe(false);
    rules.listen(true);
    expect(rules.allows(ask({}))).toBe(true);
    expect(rules.allows(ask({ mainPage: false }))).toBe(false);
    expect(rules.allows(ask({ from: 'plugin://drawio/index.html' }))).toBe(false);
    expect(rules.allows(ask({ from: 'app://application/index.html' }))).toBe(false);
    expect(rules.allows(ask({ media: ['audio', 'video'] }))).toBe(false);
    expect(rules.allows(ask({ media: [] }))).toBe(false);
    rules.listen(false);
    expect(rules.allows(ask({}))).toBe(false);
  });

  it('is closed again when the page goes that asked for it', () => {
    const rules = new PagePermissions(APP, () => null);
    const gone = new Map<string, () => void>();
    rules.follow({ on: vi.fn((event: string, act: () => void) => gone.set(event, act)) } as unknown as WebContents);
    for (const event of ['did-navigate', 'render-process-gone', 'destroyed']) {
      rules.listen(true);
      gone.get(event)!();
      expect(rules.allows(ask({})), event).toBe(false);
    }
  });
});

describe('everything else', () => {
  const rules = new PagePermissions(APP, () => null);

  it.each(['clipboard-sanitized-write', 'clipboard-read', 'notifications', 'fullscreen'])('%s stays with Drey’s own pages', (permission) => {
    expect(rules.allows(ask({ permission }))).toBe(true);
    expect(rules.allows(ask({ permission, from: 'plugin://drawio/index.html', mainPage: false }))).toBe(true);
    expect(rules.allows(ask({ permission, from: 'https://example.org/', mainPage: false }))).toBe(false);
  });

  it.each(['geolocation', 'display-capture', 'midi', 'hid', 'usb', 'serial', 'pointerLock', 'idle-detection'])('%s is refused', (permission) => {
    expect(rules.allows(ask({ permission }))).toBe(false);
  });

  it('opens a letter in another program and nothing else', () => {
    expect(rules.allows(ask({ permission: 'openExternal', address: 'mailto:a@example.org' }))).toBe(true);
    expect(rules.allows(ask({ permission: 'openExternal', address: 'ms-settings:privacy' }))).toBe(false);
  });
});

/** What Chromium asks of a session, by the two ways it has. */
function asked(guard: (session: Parameters<PagePermissions['guard']>[0]) => void) {
  type Request = (contents: unknown, permission: string, answer: (yes: boolean) => void, details: object) => void;
  type Check = (contents: unknown, permission: string, origin: string, details: object) => boolean;
  let [request, check] = [null, null] as [Request | null, Check | null];
  guard({ setPermissionRequestHandler: (handler: unknown) => void (request = handler as Request), setPermissionCheckHandler: (handler: unknown) => void (check = handler as Check) } as never);
  return (contents: unknown, permission: string, isMainFrame = true, from = `${APP}/index.html`): boolean[] => {
    const answer = vi.fn();
    request!(contents, permission, answer, { requestingUrl: from, isMainFrame, mediaTypes: ['audio'] });
    return [answer.mock.calls[0]![0] as boolean, check!(contents, permission, from, { isMainFrame, mediaType: 'audio' })];
  };
}

describe('the session', () => {
  it('lets only the main window’s own page at the microphone, not another window and not a frame in it', () => {
    const [main, other] = [{}, {}] as [WebContents, WebContents];
    const rules = new PagePermissions(APP, () => main);
    const ask = asked((session) => rules.guard(session));
    expect(ask(main, 'media')).toEqual([false, false]);
    rules.listen(true);
    expect(ask(main, 'media')).toEqual([true, true]);
    expect(ask(main, 'media', false)).toEqual([false, false]);
    expect(ask(other, 'media')).toEqual([false, false]);
    expect(ask(null, 'media')).toEqual([false, false]);
  });

  it('of the window of Drey Service refuses everything', () => {
    const ask = asked(refuseAll);
    expect(['media', 'notifications', 'clipboard-read'].map((permission) => ask({}, permission, true, 'file:///index.html'))).toEqual([[false, false], [false, false], [false, false]]);
  });
});
