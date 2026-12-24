import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ExternalFileGate, type ExternalFileRoutes } from './external-open';
import { NODE_CLAIMED_READ_FS, type ClaimedReadFs } from './claimed-read';
import { decodeClaimedText, MAX_CLAIMED_TEXT_BYTES } from '../shared/external-open';
import type { DocumentRouteSaveResult } from '../shared/plugin-api';

/**
 * SDK 1.179 (req-999): a file a plugin's route claims AND marks read-only is read whatever
 * its extension, as text only, off the read deny list, through one handle on its real path; every other way in keeps
 * ADR-0054's four extensions. Real temp files; links are junctions (no rights needed on Windows).
 */

type SaveFile = (request: { path: string; body: string; force: boolean }) => Promise<DocumentRouteSaveResult>;

describe('the read gate on a claimed file of another kind (SDK 1.179)', () => {
  let dir: string;
  let gate: ExternalFileGate;

  const write = (relative: string, content: string | Uint8Array): string => {
    const abs = path.join(dir, relative);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };

  /** The route claims `owned`; `readOnly` says whether it also marks them read-only. */
  const routes = (owned: readonly string[], readOnly: boolean, saveFile: SaveFile = async () => ({ content: '', modifiedMs: 0 }), root: string | null = null): ExternalFileRoutes => {
    const claims = (absolutePath: string): boolean => owned.some((file) => path.resolve(file).toLowerCase() === path.resolve(absolutePath).toLowerCase());
    return {
      fileRouteFor: (absolutePath) => (claims(absolutePath) ? { route: { saveFile }, label: 'Crew' } : null),
      fileTitleOf: () => null,
      readOnlyFileOf: (absolutePath) => readOnly && claims(absolutePath),
      readOnlyRootOf: () => root,
    };
  };

  beforeEach(() => {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-claimed-')));
    gate = new ExternalFileGate(() => [], () => undefined);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reads a claimed read-only source file as text and says it is read-only', async () => {
    const xaml = write('repo/src/MainWindow.xaml', '<Window x:Class="MoonGarden.MainWindow" />\n');
    gate.useDocumentRoutes(routes([xaml], true));
    await expect(gate.read(xaml)).resolves.toEqual(
      expect.objectContaining({ content: '<Window x:Class="MoonGarden.MainWindow" />\n', routed: true, readOnly: true }),
    );
  });

  it('never widens without the claim and the mark: unclaimed, claimed but writable, or from the OS', async () => {
    const cs = write('repo/src/App.cs', 'class App {}\n');
    await expect(gate.read(cs)).rejects.toThrow(/cannot be read/);
    gate.useDocumentRoutes(routes([cs], false));
    await expect(gate.read(cs)).rejects.toThrow(/cannot be read/);
    const launched = new ExternalFileGate(() => [], () => undefined);
    launched.enqueue([cs]);
    launched.takePending();
    await expect(launched.read(cs)).rejects.toThrow(/cannot be read/);
  });

  it('refuses a NUL byte, an unknown encoding and a file over 5 MB; reads a large valid one under the cap', async () => {
    const nul = write('repo/bin/blob.dat', new Uint8Array([0x41, 0x00, 0x42]));
    const latin = write('repo/old.ini', new Uint8Array([0x47, 0x72, 0xfc, 0x6e])); // "Grün" in cp1252
    const big = write('repo/big.json', 'x'.repeat(MAX_CLAIMED_TEXT_BYTES + 1));
    const large = write('repo/large.json', `${'é'.repeat((MAX_CLAIMED_TEXT_BYTES - 2) / 2)}\n`);
    gate.useDocumentRoutes(routes([nul, latin, big, large], true));
    await expect(gate.read(nul)).rejects.toThrow('This file is not text, so Drey does not show it.');
    await expect(gate.read(latin)).rejects.toThrow('This file is in an encoding Drey does not show.');
    await expect(gate.read(big)).rejects.toThrow('This file is larger than 5 MB, so Drey does not show it.');
    const read = await gate.read(large);
    expect(read.content.length).toBe((MAX_CLAIMED_TEXT_BYTES - 2) / 2 + 1);
  });

  it('shows a UTF-16 file with its byte order mark (older Visual Studio files)', async () => {
    const le = write('repo/App.rc', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Grün\r\n', 'utf16le')]));
    const be = write('repo/App.vbproj', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('Grün\n', 'utf16le').swap16()]));
    gate.useDocumentRoutes(routes([le, be], true));
    await expect(gate.read(le)).resolves.toEqual(expect.objectContaining({ content: 'Grün\r\n', readOnly: true }));
    await expect(gate.read(be)).resolves.toEqual(expect.objectContaining({ content: 'Grün\n' }));
  });

  it('refuses a claimed file on the read deny list, by its name or by where a link points', async () => {
    const names = ['.env', 'id_rsa', 'server.pem', '.npmrc', 'secrets.json', '.ssh/config', 'appsettings/.env.local'];
    const files = names.map((name) => write(`repo/${name}`, 'TOKEN=1\n'));
    write('home/.aws/notes.txt', 'key\n');
    fs.symlinkSync(path.join(dir, 'home', '.aws'), path.join(dir, 'repo', 'docs'), 'junction');
    const viaLink = path.join(dir, 'repo', 'docs', 'notes.txt');
    gate.useDocumentRoutes(routes([...files, viaLink, path.join(dir, 'home', '.aws', 'notes.txt')], true));
    for (const file of [...files, viaLink]) {
      await expect(gate.read(file)).rejects.toThrow('This file is on the read deny list, so Drey does not show it.');
    }
  });

  it('reads a claimed Markdown file the same way: text, at most 5 MB, off the deny list', async () => {
    const md = write('repo/docs/old.md', '# Old\n');
    const secret = write('repo/docs/secrets.md', '# keys\n');
    gate.useDocumentRoutes(routes([md, secret], true));
    await expect(gate.read(md)).resolves.toEqual(expect.objectContaining({ content: '# Old\n', routed: true, readOnly: true }));
    await expect(gate.read(secret)).rejects.toThrow(/read deny list/);
  });

  it('refuses a save of a read-only file itself, even when the route would write it', async () => {
    const cs = write('repo/src/App.cs', 'class App {}\n');
    const saveFile = vi.fn(async (request: { path: string; body: string }): Promise<DocumentRouteSaveResult> => {
      fs.writeFileSync(request.path, request.body);
      return { content: request.body, modifiedMs: 1 };
    });
    gate.useDocumentRoutes(routes([cs], true, saveFile));
    await expect(gate.save({ path: cs, body: 'changed\n' })).rejects.toThrow('This file opens to read only. Change it in its own program.');
    expect(saveFile).not.toHaveBeenCalled();
    expect(fs.readFileSync(cs, 'utf-8')).toBe('class App {}\n');
  });

  it('serves nothing when a folder above the file is swapped for a junction between the check and the read', async () => {
    const xaml = write('repo/src/MainWindow.xaml', '<Window />\n');
    write('home/MainWindow.xaml', 'private\n');
    const swapping: ClaimedReadFs = {
      ...NODE_CLAIMED_READ_FS,
      open: async (file) => {
        fs.renameSync(path.join(dir, 'repo', 'src'), path.join(dir, 'repo', 'src-old'));
        fs.symlinkSync(path.join(dir, 'home'), path.join(dir, 'repo', 'src'), 'junction');
        return NODE_CLAIMED_READ_FS.open(file);
      },
    };
    const swapped = new ExternalFileGate(() => [], () => undefined, undefined, swapping);
    swapped.useDocumentRoutes(routes([xaml], true));
    await expect(swapped.read(xaml)).rejects.toThrow('This file was moved or replaced while it opened. Open it again.');
  });

  it('refuses a claimed folder, and a path whose real path the route does not claim', async () => {
    const folder = path.join(dir, 'repo', 'folder.xaml');
    fs.mkdirSync(folder, { recursive: true });
    write('home/x.xaml', '<x />\n');
    fs.symlinkSync(path.join(dir, 'home'), path.join(dir, 'repo', 'linked'), 'junction');
    const viaLink = path.join(dir, 'repo', 'linked', 'x.xaml');
    gate.useDocumentRoutes(routes([folder, viaLink], true));
    await expect(gate.read(folder)).rejects.toThrow();
    await expect(gate.read(viaLink)).rejects.toThrow('This file was moved or replaced while it opened. Open it again.');
  });

  it('reads no other spelling of a claimed path: a trailing dot, a device prefix, a stream', async () => {
    const xaml = write('repo/src/MainWindow.xaml', '<Window />\n');
    gate.useDocumentRoutes(routes([xaml], true));
    for (const variant of [`${xaml}.`, `\\\\?\\${xaml}`, `${xaml}:evil`, `${xaml}::$DATA`]) {
      await expect(gate.read(variant)).rejects.toThrow();
    }
  });

  it('refuses a hard link: a second name of a file elsewhere (a secret under an ordinary name)', async () => {
    const secret = write('home/.ssh/id_ed25519', 'key\n');
    const named = path.join(dir, 'home', 'notes.txt');
    fs.linkSync(secret, named);
    gate.useDocumentRoutes(routes([named], true));
    await expect(gate.read(named)).rejects.toThrow('This file is a hard link to another file, so Drey does not show it.');
  });

  it('judges the deny list relative to the claim root: a checkout under a folder named like a denied one stays readable', async () => {
    const xaml = write('.aws/work/repo/src/App.xaml', '<App />\n');
    const env = write('.aws/work/repo/.env', 'TOKEN=1\n');
    const root = path.join(dir, '.aws', 'work', 'repo');
    gate.useDocumentRoutes(routes([xaml, env], true, undefined, root));
    await expect(gate.read(xaml)).resolves.toEqual(expect.objectContaining({ content: '<App />\n' }));
    await expect(gate.read(env)).rejects.toThrow(/read deny list/);
    const rootless = new ExternalFileGate(() => [], () => undefined);
    rootless.useDocumentRoutes(routes([xaml], true));
    await expect(rootless.read(xaml)).rejects.toThrow(/read deny list/);
  });

  it('reads at most the cap and one byte from the handle', async () => {
    const big = write('repo/big.json', 'x'.repeat(64));
    const asked: number[] = [];
    const counting: ClaimedReadFs = {
      ...NODE_CLAIMED_READ_FS,
      open: async (file) => {
        const handle = await NODE_CLAIMED_READ_FS.open(file);
        return {
          ...handle,
          // The file grows after fstat: only the cap and one byte are read, and that is refused.
          stat: async () => Object.assign(await handle.stat(), { size: 8n }),
          read: async (max) => {
            asked.push(max);
            return handle.read(max);
          },
        };
      },
    };
    const small = new ExternalFileGate(() => [], () => undefined, 16, counting);
    small.useDocumentRoutes(routes([big], true));
    await expect(small.read(big)).rejects.toThrow(/larger than/);
    expect(asked).toEqual([17]);
  });

  it('remembers what it served read-only, also after the claim ends', async () => {
    const xaml = write('repo/src/MainWindow.xaml', '<Window />\n');
    let claimed = true;
    const live: ExternalFileRoutes = { ...routes([xaml], true), readOnlyFileOf: () => claimed };
    gate.useDocumentRoutes(live);
    expect(gate.servedReadOnly(xaml)).toBe(false);
    await gate.read(xaml);
    claimed = false;
    expect(gate.servedReadOnly(xaml)).toBe(true);
    expect(gate.servedReadOnly(xaml.toUpperCase())).toBe(process.platform === 'win32');
  });
});

describe('decodeClaimedText', () => {
  it('passes UTF-8 with or without a BOM and UTF-16 with one; refuses NUL, other encodings and size', () => {
    const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
    expect(decodeClaimedText(encode('namespace A; // Grün\n'))).toEqual({ text: 'namespace A; // Grün\n' });
    expect(decodeClaimedText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toEqual({ text: 'A' });
    expect(decodeClaimedText(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toEqual({ text: 'A' });
    expect(decodeClaimedText(new Uint8Array([0xff, 0xfe, 0x00, 0x00]))).toEqual({ refused: 'not-text' });
    expect(decodeClaimedText(new Uint8Array([0x41, 0x00]))).toEqual({ refused: 'not-text' });
    expect(decodeClaimedText(new Uint8Array([0xc3]))).toEqual({ refused: 'encoding' });
    expect(decodeClaimedText(encode('12345'), 4)).toEqual({ refused: 'too-large' });
  });
});
