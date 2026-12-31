/**
 * `vault_word_create` and `vault_excel_create`: a new Word or Excel file from Markdown or rows. Every rule of the
 * changing tools holds, and the write itself refuses a path where something stands: nothing is ever replaced.
 */
import { resolveAssetRef } from '../asset-refs';
import { NoteChangedError } from '../note-changed';
import { isPicturePath, PICTURE_MAX_BYTES } from '../pictures';
import type { MadeOffice, NewCell, NewSheet, OfficeMaker } from '../office-files';
import { currentText } from './current-text';
import type { ScopedVault } from './scope';
import { fail, ok, plural, refuse, type McpToolResult, type ToolVault } from './types';
import { commit } from './write-commit';
import { refuseWrite, type WriteContext } from './write-context';

type Args = Record<string, unknown>;

interface At {
  readonly vault: ScopedVault;
  readonly path: string;
}

const MOST_TRIES = 50;

/** The place the call names, with the ending of the file. */
function placeOf(ctx: WriteContext, args: Args, ending: string): At | McpToolResult {
  const located = ctx.scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  return located.path.toLowerCase().endsWith(ending) ? located : { vault: located.vault, path: `${located.path.replace(/\.(?:docx?|xlsx?|md)$/i, '')}${ending}` };
}

/** Whether the folder takes a file. Without an ending: the deny list keeps a model's text out of binary files, and this one is written by Drey. */
const refusedPlace = (ctx: WriteContext, { vault, path }: At): Promise<McpToolResult | null> => refuseWrite(ctx, vault, path.replace(/\.[a-z]+$/, ''));

/** The vault for this one write: what `commit` agreed on as text is written as the bytes of the file. */
function writingBytes(vault: ToolVault, bytes: Uint8Array): ToolVault {
  const writeFile: ToolVault['writeFile'] = async (path, _shown, vaultId) => {
    if (!(await vault.createBytes!(path, vaultId ?? '', bytes))) {
      throw new NoteChangedError();
    }
    return 0;
  };
  return new Proxy(vault, {
    get(target, key) {
      const found: unknown = Reflect.get(target, key);
      return key === 'writeFile' ? writeFile : typeof found === 'function' ? found.bind(target) : found;
    },
  });
}

/** Writes the file at the first free name. `shown`: what the owner reads where he is asked. */
async function filed(ctx: WriteContext, { vault, path }: At, made: MadeOffice, shown: string): Promise<McpToolResult> {
  const deps = { ...ctx.deps, vault: writingBytes(ctx.deps.vault, made.bytes) };
  const [, stem, ending] = /^(.*)(\.[a-z]+)$/i.exec(path)!;
  for (let count = 1; count <= MOST_TRIES; count += 1) {
    const at = count === 1 ? path : `${stem}-${count}${ending}`;
    if (await ctx.deps.vault.entryExists(at, vault.id)) {
      continue;
    }
    const { given: _given, ...rest } = ctx;
    const done = await commit({ ...rest, deps }, vault, at, null, shown, 'overwrite');
    const left = made.left.length === 0 ? '' : ` Tell the user what is not in it as he may expect: ${made.left.join('; ')}.`;
    return typeof done === 'string' ? ok(`Created ${at}.${left}${done}`) : done;
  }
  return fail(`Error: there are too many files called ${path} already. Choose another name.`);
}

const titleOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.[a-z]+$/i, '');

/** The bytes of a picture the text names, by the same rules as a read of it, and only where it may be read. */
function pictures(ctx: WriteContext, vault: ScopedVault, note: string): (address: string) => Promise<Uint8Array | null> {
  return async (address) => {
    const found = resolveAssetRef(note, address);
    for (const path of found.kind === 'vault' ? found.candidates : []) {
      // It is copied, not shown to the model: whether this model may look at pictures does not matter.
      if (!isPicturePath(path) || !(await ctx.deps.vault.entryExists(path, vault.id)) || (await ctx.scope.copyRefusal(vault.id, path)) !== null) {
        continue;
      }
      const bytes = await ctx.deps.vault.readBytes?.(path, vault.id, PICTURE_MAX_BYTES).catch(() => null);
      if (bytes !== undefined && bytes !== null) {
        return bytes;
      }
    }
    return null;
  };
}

/** The Markdown the call is about: its own, or that of the note it names. */
async function sourceOf(ctx: WriteContext, at: At, args: Args): Promise<{ readonly markdown: string; readonly note: string } | McpToolResult> {
  const own = typeof args['markdown'] === 'string' && args['markdown'].trim() !== '' ? args['markdown'] : null;
  if (args['from'] === undefined || args['from'] === '') {
    return own === null ? fail('Error: vault_word_create needs `from`, a note, or `markdown`, the text.') : { markdown: own, note: at.path };
  }
  const located = ctx.scope.locate(args['from'], args['vault']);
  if ('error' in located) {
    return fail(located.error.replace('`path`', '`from`'));
  }
  if (own !== null) {
    return { markdown: own, note: located.path };
  }
  const refused = await ctx.scope.readRefusal(located.vault.id, located.path);
  if (refused !== null) {
    return refuse(refused);
  }
  const file = /\.(?:md|markdown)$/i.test(located.path) ? await currentText(ctx.deps, located.vault.id, located.path) : null;
  // Judged again: the way to the file may have become a link after the first look.
  const moved = await ctx.scope.readRefusal(located.vault.id, located.path);
  if (moved !== null) {
    return refuse(moved);
  }
  return file === null ? fail(`Error: there is no note "${located.path}" in ${located.vault.name}. Check the path with vault_list.`) : { markdown: file.text, note: located.path };
}

export async function makeWord(ctx: WriteContext, maker: OfficeMaker, args: Args): Promise<McpToolResult> {
  const at = placeOf(ctx, args, '.docx');
  const refused = 'content' in at ? at : await refusedPlace(ctx, at);
  if (refused !== null || 'content' in at) {
    return refused!;
  }
  const source = await sourceOf(ctx, at, args);
  if ('content' in source) {
    return source;
  }
  const made = await maker.word({ markdown: source.markdown, title: titleOf(at.path), picture: pictures(ctx, at.vault, source.note) });
  return filed(ctx, at, made, source.markdown);
}

const isCell = (value: unknown): value is NewCell => value === null || ['string', 'number', 'boolean'].includes(typeof value);

/** The sheets as the model wrote them, or what is wrong with them. */
function sheetsOf(raw: unknown): readonly NewSheet[] | string {
  if (!Array.isArray(raw) || raw.length === 0) {
    return 'vault_excel_create needs `sheets`: [{"name": "Costs", "rows": [["Item", "Price"], ["Rent", 1200]]}]';
  }
  const sheets: NewSheet[] = [];
  for (const [index, one] of (raw as unknown[]).entries()) {
    const { name, rows, formats } = (one ?? {}) as { readonly name?: unknown; readonly rows?: unknown; readonly formats?: unknown };
    if (typeof name !== 'string' || !Array.isArray(rows) || !rows.every((row) => Array.isArray(row) && row.every(isCell))) {
      return `sheet ${index + 1} needs \`name\` and \`rows\`, each row a list of texts, numbers, true, false or null`;
    }
    sheets.push({ name, rows: rows as NewCell[][], ...(Array.isArray(formats) ? { formats: formats.map((format) => (typeof format === 'string' ? format : '')) } : {}) });
  }
  return sheets;
}

export async function makeExcel(ctx: WriteContext, maker: OfficeMaker, args: Args): Promise<McpToolResult> {
  const at = placeOf(ctx, args, '.xlsx');
  const refused = 'content' in at ? at : await refusedPlace(ctx, at);
  if (refused !== null || 'content' in at) {
    return refused!;
  }
  const sheets = sheetsOf(args['sheets']);
  if (typeof sheets === 'string') {
    return fail(`Error: ${sheets}. Nothing was written.`);
  }
  const made = maker.excel(sheets, titleOf(at.path));
  if ('mistake' in made) {
    return fail(`Error: ${made.mistake}. Nothing was written.`);
  }
  const shown = sheets.map(({ name, rows }) => [`# ${name}`, ...rows.map((row) => row.map((cell) => (cell === null ? '' : String(cell))).join(' | '))].join('\n')).join('\n\n');
  return filed(ctx, at, { ...made, left: made.left }, `${shown}\n(${sheets.map(({ name, rows }) => `${name}: ${plural(rows.length, 'row')}`).join(', ')})`);
}
