import { describe, expect, it, vi } from 'vitest';
import type { WebContents } from 'electron';
import { PagePermissions, type PermissionAsk } from './page-permissions';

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
