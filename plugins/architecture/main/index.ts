import path from 'node:path';
import { CodeFactsProgram, codeFactsIn } from '../../../packages/code-facts/src';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import type { PlaceRequest, Taken, Wanted } from '../shared/messages';
import { faultsOf, Looks } from './looks';
import { Projects } from './projects';
import { Readings } from './readings';

/** The reader of code lies beside the plugins; in an installed Drey outside of the archive, where a program can read it. */
const READER = path.resolve(__dirname, '..', '..', '..', 'code-facts').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');

/** So many names are looked for at once. */
const MOST_NAMES = 12;

let readings: Readings | null = null;

const record = (value: unknown): Readonly<Record<string, unknown>> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});

function textOf(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('A text was expected.');
  }
  return value;
}

function wantedOf(value: unknown): Wanted {
  const { kind, id, text } = record(value);
  if (kind === 'change') {
    return { kind, text: textOf(text) };
  }
  if (kind === 'system') {
    return { kind };
  }
  return kind === 'function' ? { kind, id: textOf(id) } : { kind: 'component', id: textOf(id) };
}

function soughtOf({ names, about, change, page }: Readonly<Record<string, unknown>>): Omit<PlaceRequest, 'root'> {
  const texts = (value: unknown): readonly string[] => (Array.isArray(value) ? value.slice(0, MOST_NAMES).map(textOf) : []);
  return { names: texts(names), about: texts(about), change: textOf(change), page: page == null ? null : textOf(page) };
}

/** A change out of a file or from another plugin. Its content is data: it chooses no folder and no program. */
async function take(projects: Projects, payload: unknown): Promise<Taken> {
  const { text, root, vaultId } = record(payload);
  if (typeof text !== 'string' || text.trim() === '') {
    return { refused: 'no_text' };
  }
  const faults = faultsOf(text);
  if (faults.length > 0) {
    return { refused: 'form', faults };
  }
  if (vaultId !== undefined) {
    const own = await projects.ofFolder(vaultId);
    return own === undefined ? { refused: 'no_repository' } : { project: own };
  }
  const project = root === undefined ? (await projects.list())[0] : await projects.find(root);
  return project === undefined ? { refused: 'other_project' } : { project };
}

const plugin: MainPluginModule = {
  /** Only takes requests: nothing is read and nothing started before the view asks. */
  activate(ctx: MainPluginContext) {
    const projects = new Projects(() => ctx.vault.listVaults(), (line) => ctx.log(line));
    const kept = new Readings(new CodeFactsProgram(codeFactsIn(READER)), path.join(ctx.app.userRoot, ctx.pluginId, 'data'), (line) => ctx.log(line));
    readings = kept;
    const looks = new Looks(kept);
    const handle = (name: string, answer: (root: string, given: Readonly<Record<string, unknown>>) => unknown): void =>
      ctx.ipc.handle(name, async (payload) => answer(await projects.rootOf(record(payload)['root']), record(payload)));

    ctx.ipc.handle('projects', () => projects.list());
    ctx.ipc.handle('take', (payload) => take(projects, payload));
    ctx.ipc.handle('stop', () => kept.stop());
    ctx.ipc.handle('sleep', async () => {
      await kept.stop();
      kept.forget();
      looks.forget();
    });
    handle('state', (root) => kept.state(root));
    handle('read', (root) => kept.read(root));
    handle('look', (root, { wanted, change }) => looks.look(root, wantedOf(wanted), change == null ? null : textOf(change)));
    handle('place', (root, given) => looks.place({ root, ...soughtOf(given) }));
    handle('functions', (root) => looks.list(root));
    handle('search', (root, { letters }) => looks.search(root, textOf(letters)));
    handle('doubts', (root, { id }) => looks.doubts(root, textOf(id)));
  },
  async deactivate() {
    await readings?.stop();
    readings = null;
  },
};

export default plugin;
