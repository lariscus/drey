import { describe, expect, it } from 'vitest';
import {
  ClipboardFormats,
  PREFERRED_DROP_EFFECT_TYPE,
  URI_LIST_TYPE,
  WindowsFileListClipboard,
  windowsFileListFormats,
} from './windows-file-list-clipboard';

describe('WindowsFileListClipboard (req-765)', () => {
  it('writes the paths as a file URI list, one per line, encoded so Chromium decodes them back', () => {
    const formats = windowsFileListFormats([
      'C:\\Vault\\eins.txt',
      'C:\\Vault\\zwei ü 漢.md',
      'C:\\Vault\\a b#c%d&e.txt',
      '\\\\server\\share\\Ordner',
    ]);
    const lines = String(formats[URI_LIST_TYPE]).split('\r\n');
    expect(lines).toEqual([
      'file:///C:/Vault/eins.txt',
      'file:///C:/Vault/zwei%20%C3%BC%20%E6%BC%A2.md',
      'file:///C:/Vault/a%20b%23c%25d&e.txt',
      'file://server/share/Ordner',
    ]);
  });

  it('marks the paste as a copy: Preferred DropEffect is the 32-bit DROPEFFECT_COPY', async () => {
    const effect = windowsFileListFormats(['C:\\a.txt'])[PREFERRED_DROP_EFFECT_TYPE];
    expect(effect).toBeInstanceOf(Blob);
    expect([...new Uint8Array(await (effect as Blob).arrayBuffer())]).toEqual([1, 0, 0, 0]);
  });

  it('hands the whole item to the sink in one write', async () => {
    const writes: ClipboardFormats[] = [];
    const clipboard = new WindowsFileListClipboard({ write: (f) => (writes.push(f), Promise.resolve()) });
    expect(clipboard.supported).toBe(true);
    await clipboard.writeFileList(['C:\\a.txt', 'C:\\b']);
    expect(writes).toHaveLength(1);
    expect(Object.keys(writes[0]).sort()).toEqual([PREFERRED_DROP_EFFECT_TYPE, URI_LIST_TYPE].sort());
  });

  it('passes a refused write on as a rejection', async () => {
    const clipboard = new WindowsFileListClipboard({ write: () => Promise.reject(new Error('busy')) });
    await expect(clipboard.writeFileList(['C:\\a.txt'])).rejects.toThrow('busy');
  });
});
