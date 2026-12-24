/**
 * The main side of the sample: CommonJS that loads the ES modules of the packages, as a plugin's main part does. Its
 * program has no DOM. Run by itself it prints what it did; `check-packages.mjs` compares the line.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { MainPluginContext, MainPluginModule } from '@drey/plugin-sdk';
import { validateManifest } from '@drey/plugin-sdk';
import { FileMemoryStore } from '@drey/companion';
import { FakeCompanionFiles } from '@drey/companion/testing';
import { createI18n, loadCatalog, silentMissingKey, type MessageKey } from '@drey/kernel/i18n';
import { isLinkedFileRefusal, LinkedFileRefusal } from '@drey/kernel/workspace/deny/linked-file';
import { NoteLocks } from '@drey/kernel/workspace/note-history/note-locks';
import { NoteLockUnavailableError } from '@drey/kernel/workspace/note-history/note-lock-unavailable';
import { WEB_SEARCH_TOOL_NAME } from '@drey/kernel/web-tools';
import { TEXTS } from './keys';

const own: MessageKey = 'sample.greeting';
const base: MessageKey = 'cards.plan.open';
// @ts-expect-error a key of a plugin the sample does not know: the packages carry no plugin's texts
const foreign: MessageKey = 'terminal.title';

async function lockError(dir: string): Promise<boolean> {
  const held = new NoteLocks(dir);
  const waiting = new NoteLocks(dir, { waitMs: 1 });
  return held.forName('note', () => waiting.forName('note', () => Promise.resolve(false)).catch((error: unknown) => error instanceof NoteLockUnavailableError));
}

async function run(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'drey-sample-'));
  try {
    const i18n = createI18n({ locale: 'en', catalog: { ...loadCatalog('en'), ...TEXTS }, onMissing: silentMissingKey });
    const files = new FakeCompanionFiles();
    const memory = new FileMemoryStore({ files, paths: { state: 'state.json', memory: 'memory.md', focus: 'focus.md' } });
    await memory.writeFocus('one thing');
    const manifest = validateManifest(JSON.parse(await readFile(path.join(__dirname, 'plugin.json'), 'utf8')));
    return JSON.stringify({
      text: i18n.t(own, { name: 'Drey' }),
      base: i18n.has(base) && !i18n.has(foreign),
      focus: await memory.read('focus'),
      manifest: 'manifest' in manifest,
      lock: await lockError(dir),
      refusal: isLinkedFileRefusal(new LinkedFileRefusal()),
      tool: WEB_SEARCH_TOOL_NAME,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const plugin: MainPluginModule = {
  activate: (ctx: MainPluginContext) => void ctx.log,
};
export default plugin;

if (require.main === module) void run().then((line) => process.stdout.write(`${line}\n`));
