import { beforeEach, describe, expect, it, vi } from 'vitest';
import { idOfLaunch, SystemNotices, toastXml } from './system-notices';

const electron = vi.hoisted(() => ({
  log: [] as string[],
  activate: null as ((details: { arguments: string }) => void) | null,
  clicks: [] as (() => void)[],
}));

vi.mock('electron', () => ({
  Notification: class {
    static isSupported = (): boolean => true;
    static handleActivation = (callback: typeof electron.activate): void => {
      electron.log.push('listens');
      electron.activate = callback;
    };
    constructor(private readonly options: { id: string }) {}
    on(_event: string, listener: () => void): void {
      electron.clicks.push(listener);
    }
    show(): void {
      electron.log.push(`shows ${this.options.id}`);
    }
    close(): void {
      electron.log.push(`closes ${this.options.id}`);
    }
  },
}));

const ID = '0123456789abcdef';
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('SystemNotices', () => {
  beforeEach(() => {
    electron.log.length = 0;
    electron.clicks.length = 0;
  });

  it.each(['resolves', 'rejects'])('waits with the first notification until the registration %s', async (how) => {
    let end: () => void = () => undefined;
    const board = new SystemNotices(() => new Promise<void>((resolve, reject) => (end = how === 'resolves' ? resolve : () => reject(new Error('no')))), 'win32');
    board.prepare(() => undefined);
    board.show(ID, { title: 'A' });
    await settled();
    expect(electron.log).toEqual([]);
    end();
    await settled();
    expect(electron.log).toEqual(['listens', `shows ${ID}`]);
  });

  it('one that is closed before it is up never comes; one that is up is closed', async () => {
    const board = new SystemNotices(async () => undefined, 'win32');
    board.prepare(() => undefined);
    board.show(ID, { title: 'A' }).close();
    const second = board.show('fedcba9876543210', { title: 'B' });
    await settled();
    second.close();
    expect(electron.log).toEqual(['listens', 'shows fedcba9876543210', 'closes fedcba9876543210']);
  });

  it('tells which one was clicked, from the object and from what Windows gives back', async () => {
    const clicked = vi.fn();
    const board = new SystemNotices(async () => undefined, 'win32');
    board.prepare(clicked);
    board.show(ID, { title: 'A' });
    await settled();
    electron.clicks[0]!();
    electron.activate!({ arguments: `type=click&tag=${ID}` });
    electron.activate!({ arguments: 'something else' });
    expect(clicked.mock.calls).toEqual([[ID], [ID], [null]]);
  });

  it('the words of a notice stay words in the XML, and it makes no sound', () => {
    const text = toastXml(ID, { title: `<a b="c">&'\u0000\u0007`, body: '</text><audio src="x"/>' });
    expect(text).toBe(
      `<toast launch="type=click&amp;tag=${ID}"><visual><binding template="ToastGeneric"><text>&lt;a b=&quot;c&quot;&gt;&amp;&apos;</text><text>&lt;/text&gt;&lt;audio src=&quot;x&quot;/&gt;</text></binding></visual><audio silent="true"/></toast>`,
    );
    expect(idOfLaunch(`type=click&tag=${ID}`)).toBe(ID);
  });
});
