/**
 * Pure reading of a `.blocks` file: the text a building block picture is drawn from. No IO.
 *
 *   above: Owner: writes, searches | Crew: a system of its own
 *   Drey
 *     Plugins [entry] > building-blocks/plugins/README.md: features that can be switched off
 *     --
 *     Core
 *       Read point [guard]: decides what a model may see
 *       Vault layer [store] *2: every file access
 *   below: Vault folders: the owner's Markdown files
 *
 * - The one line without indentation is the block the picture opens. Two spaces deeper means inside it.
 * - Lines of the same depth stand beside each other; `--` starts the next row. `(stacked)` after a name puts
 *   everything inside that block below each other.
 * - `[kind]` is the colour (KINDS), `*2` a double width, `> path` the page that opens the block one level
 *   deeper, relative to the file. What follows `: ` says what the block does.
 * - `above:` and `below:` are the neighbours, separated by `|`: above uses the block, below is used by it.
 */
export const KINDS = ['part', 'entry', 'contract', 'guard', 'store', 'across'];

function boxOf(text, line) {
  const fail = (why) => {
    throw new Error(`line ${line}: ${why}: "${text.trim()}"`);
  };
  const [, head, does = ''] = /^(.*?)(?::\s+(.*))?$/.exec(text.trim());
  let name = head;
  const take = (pattern) => {
    const found = pattern.exec(name);
    if (found) name = name.replace(pattern, ' ').trim();
    return found?.[1];
  };
  const page = take(/\s>\s*(\S+)\s*$/);
  const stacked = take(/\s(\(stacked\))(?=\s|$)/) !== undefined;
  const width = Number(take(/\s\*(\d+)(?=\s|$)/) ?? 1);
  const kind = take(/\s\[(\w*)\](?=\s|$)/);
  if (!name || /[[\]>*:()]/.test(name)) fail('cannot read this block');
  if (kind !== undefined && !KINDS.includes(kind)) fail(`the kind is one of ${KINDS.join(', ')}`);
  if (width < 1) fail('a width is at least 1');
  return { name, does: does.trim(), kind, width, stacked, page, line, rows: [] };
}

/** Puts a block into its parent: beside the last one, or in a row of its own. */
function place(parent, box) {
  if (!parent.rows.length || parent.stacked) parent.rows.push([]);
  parent.rows.at(-1).push(box);
}

/** The picture as `{ above, frame, below }`; a block is `{ name, does, kind, width, stacked, page, line, rows }`. */
export function parseBlocks(source) {
  const picture = { above: [], frame: null, below: [] };
  const open = [];
  source.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    if (!raw.trim()) return;
    const side = /^(above|below):\s*(.*)$/.exec(raw);
    if (side) {
      picture[side[1]] = side[2].split('|').map((text) => boxOf(text, line));
      return;
    }
    const depth = raw.search(/\S/) / 2;
    if (depth === 0) {
      if (picture.frame) throw new Error(`line ${line}: a picture opens one block, "${picture.frame.name}" is already open`);
      picture.frame = open[0] = boxOf(raw, line);
      return;
    }
    const parent = open[depth - 1];
    if (!Number.isInteger(depth) || !parent) throw new Error(`line ${line}: two spaces per level, one level deeper at most`);
    open.length = depth;
    if (raw.trim() !== '--') place(parent, (open[depth] = boxOf(raw, line)));
    else if (parent.rows.at(-1)?.length) parent.rows.push([]);
    else throw new Error(`line ${line}: no row stands before this "--"`);
  });
  if (!picture.frame) throw new Error('line 1: the picture opens no block');
  return picture;
}

/** Every block of a picture, the neighbours included. */
export function blocksOf({ above, frame, below }) {
  const inside = (box) => [box, ...box.rows.flat().flatMap(inside)];
  return [...above, ...inside(frame), ...below];
}
