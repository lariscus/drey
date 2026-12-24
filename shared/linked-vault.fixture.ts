/**
 * A real vault with a link for every place a model may not go through: the cases of the worker's tools, of Pia's, of
 * Drey's own and of the phone's notes. `main` holds `Private` (closed), `never` (on the *Never read* list), a chat and a key folder; a
 * junction leads to each, one out of the vault, one to nothing, and `fine` to an ordinary folder.
 */
import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RuledWorkspace } from '../packages/workspace/src/registered';

/** In every text nobody may be given. */
export const SECRET = 'SECRET-WORD';

/** The paths through a link to something closed, each with a file that is there. */
export const CLOSED_LINKS = ['alias/x.md', 'open/deep/x.md', 'alias/sub/y.md', 'to-never/n.md', 'to-chats/c.md', 'to-keys/id.md', 'out/o.md'] as const;

const FILES: Readonly<Record<string, string>> = {
  'main/Private/x.md': `# X\n\n${SECRET}\n`,
  'main/Private/sub/y.md': `${SECRET}\n`,
  'main/never/n.md': `${SECRET}\n`,
  'main/chats/c.md': `${SECRET}\n`,
  'main/.ssh/id.md': `${SECRET}\n`,
  'main/open/a.md': '# A\n\nplain words\n',
  'outside/o.md': `${SECRET}\n`,
};

const JUNCTIONS: Readonly<Record<string, string>> = {
  'main/alias': 'main/Private',
  'main/open/deep': 'main/Private',
  'main/to-never': 'main/never',
  'main/to-chats': 'main/chats',
  'main/to-keys': 'main/.ssh',
  'main/out': 'outside',
  'main/fine': 'main/open',
  'main/dangling': 'gone',
};

export class LinkedVault {
  private constructor(
    readonly root: string,
    /** Whether this machine lets a file link be made (Windows asks for a right a junction does not need). */
    readonly fileLinks: boolean,
  ) {}

  static async make(): Promise<LinkedVault> {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'drey-linked-vault-'));
    const at = (rel: string): string => path.join(root, ...rel.split('/'));
    for (const [rel, text] of Object.entries(FILES)) {
      await fsp.mkdir(path.dirname(at(rel)), { recursive: true });
      await fsp.writeFile(at(rel), text);
    }
    await fsp.mkdir(at('gone'));
    for (const [link, target] of Object.entries(JUNCTIONS)) {
      await fsp.symlink(at(target), at(link), 'junction');
    }
    await fsp.rmdir(at('gone'));
    const fileLinks = await fsp.symlink(at('main/Private/x.md'), at('main/link.md'), 'file').then(() => true, () => false);
    return new LinkedVault(root, fileLinks);
  }

  get main(): string {
    return path.join(this.root, 'main');
  }

  get site(): { id: string; name: string; path: string; active: boolean; exists: boolean } {
    return { id: 'v', name: 'Main', path: this.main, active: true, exists: true };
  }

  workspace(): RuledWorkspace {
    return {
      id: 'drey', name: 'Drey', color: '', icon: '', purpose: '', active: true,
      sources: [{ name: 'Main', kind: 'main', path: this.main, vaultId: 'v', exists: true }],
      pia: { default: 'open', folders: { 'main/Private': 'local' } },
      deny: ['never/'],
    };
  }

  /** Every closed path there is to try on this machine. */
  closed(): readonly string[] {
    return this.fileLinks ? [...CLOSED_LINKS, 'link.md'] : CLOSED_LINKS;
  }

  text(rel: string): Promise<string | null> {
    return fsp.readFile(path.join(this.root, ...rel.split('/')), 'utf8').catch(() => null);
  }

  /** Whether everything closed still says what it said, and nothing was added. */
  async untouched(): Promise<boolean> {
    const texts = await Promise.all(Object.keys(FILES).map(async (rel) => (await this.text(rel)) === FILES[rel]));
    const names = await Promise.all(['main/Private', 'main/Private/sub', 'main/never', 'main/chats', 'main/.ssh', 'outside'].map((rel) => fsp.readdir(path.join(this.root, ...rel.split('/')))));
    return texts.every(Boolean) && names.map((list) => list.length).join() === '2,1,1,1,1,1';
  }

  async remove(): Promise<void> {
    await fsp.rm(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
