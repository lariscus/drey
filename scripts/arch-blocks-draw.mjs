/** Draws a parsed `.blocks` picture as SVG: nested boxes in rows, the neighbours dashed above and below. */
const COLOURS = {
  part: ['#FFFFFF', '#9AA5B1'],
  entry: ['#E3F0FC', '#5B9BD5'],
  contract: ['#D5DDE5', '#7B8794'],
  guard: ['#FFF1D6', '#D9A03F'],
  store: ['#E6F6EC', '#5BA77A'],
  across: ['#F1EBFA', '#9A7FC7'],
  group: ['#F3F6F9', '#7B8794'],
  frame: ['#FFFFFF', '#3E4C59'],
  neighbour: ['#F8FAFC', '#9AA5B1'],
};
const INK = '#1F2933';
const QUIET = '#52606D';
const LINK = '#2F6FAB';
const WIDTH = 960;
const MARGIN = 8;
const PAD = 14;
const GAP = 12;
const HEAD = 34;
const ARROW = 30;
const NAME = 15;
const TEXT = 13;
const LINE = 18;
/** The mean width of a letter, as a share of its size. The font of the reader's machine is not known here. */
const LETTER = 0.52;

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (text) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]);
const round = (n) => Math.round(n * 10) / 10;

function wrap(text, width) {
  const letters = Math.floor(width / (TEXT * LETTER));
  const lines = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (lines.length && `${lines.at(-1)} ${word}`.length <= letters) lines.push(`${lines.pop()} ${word}`);
    else lines.push(word);
  }
  return lines;
}

/** The block with its size and the sizes of everything inside; a row is as high as its highest block. */
function sized(box, w) {
  if (!box.rows.length) {
    if (box.name.length * NAME * LETTER > w - PAD) throw new Error(`line ${box.line}: "${box.name}" does not fit into its block`);
    const lines = wrap(box.does, w - 20);
    return { ...box, w, lines, h: 44 + lines.length * LINE };
  }
  const rows = box.rows.map((row) => {
    const free = w - 2 * PAD - GAP * (row.length - 1);
    const shares = row.reduce((sum, inner) => sum + inner.width, 0);
    const blocks = row.map((inner) => sized(inner, (free * inner.width) / shares));
    const h = Math.max(...blocks.map((inner) => inner.h));
    return blocks.map((inner) => ({ ...inner, h }));
  });
  return { ...box, w, rows, h: HEAD + PAD + rows.reduce((sum, row) => sum + row[0].h, 0) + GAP * (rows.length - 1) };
}

const text = (x, y, size, attributes, content) => `<text x="${round(x)}" y="${round(y)}" font-size="${size}"${attributes}>${content}</text>`;

const nameOf = (box) => `${esc(box.name)}${box.page ? ` <tspan fill="${LINK}">&#9656;</tspan>` : ''}`;

function leaf(box, x, y) {
  const middle = x + box.w / 2;
  const top = y + (box.h - 20 - box.lines.length * LINE) / 2 + NAME;
  return [
    text(middle, top, NAME, ' text-anchor="middle" font-weight="600"', nameOf(box)),
    ...box.lines.map((line, i) => text(middle, top + (i + 1) * LINE, TEXT, ` text-anchor="middle" fill="${QUIET}"`, esc(line))),
  ];
}

function group(box, x, y, depth) {
  const does = box.does ? `<tspan font-size="${TEXT}" font-weight="400" fill="${QUIET}" dx="10">${esc(box.does)}</tspan>` : '';
  const out = [text(x + PAD, y + 23, depth ? NAME : 17, ' font-weight="700"', nameOf(box) + does)];
  let top = y + HEAD;
  for (const row of box.rows) {
    let left = x + PAD;
    for (const inner of row) {
      out.push(...drawn(inner, left, top, depth + 1));
      left += inner.w + GAP;
    }
    top += row[0].h + GAP;
  }
  return out;
}

function drawn(box, x, y, depth, look = box.kind ?? (depth ? (box.rows.length ? 'group' : 'part') : 'frame')) {
  const [fill, line] = COLOURS[look];
  const dash = look === 'neighbour' ? ' stroke-dasharray="5 4"' : '';
  const rect = `<rect x="${round(x)}" y="${round(y)}" width="${round(box.w)}" height="${round(box.h)}" rx="6" fill="${fill}" stroke="${line}" stroke-width="1.4"${dash}/>`;
  const inside = box.rows.length ? group(box, x, y, depth) : leaf(box, x, y);
  return box.page ? [`<a href="${esc(box.page)}">`, rect, ...inside, '</a>'] : [rect, ...inside];
}

/** The neighbours on one side, each with its arrow; `up` are those above the frame. */
function strip(boxes, y, up) {
  if (!boxes.length) return { h: 0, out: [] };
  const w = (WIDTH - GAP * (boxes.length - 1)) / boxes.length;
  const blocks = boxes.map((box) => sized(box, w));
  const h = Math.max(...blocks.map((box) => box.h));
  const top = up ? y : y + ARROW;
  const tail = up ? y + h : y;
  const out = blocks.flatMap((box, i) => {
    const x = MARGIN + i * (w + GAP);
    const arrow = `<path d="M${round(x + w / 2)} ${round(tail + 3)}V${round(tail + ARROW - 4)}" stroke="${QUIET}" stroke-width="1.6" marker-end="url(#arrow)"/>`;
    return [...drawn({ ...box, h }, x, top, 1, 'neighbour'), arrow];
  });
  return { h: h + ARROW, out };
}

/** The picture as SVG text, one element per line so that a change reads well in a diff. */
export function drawBlocks({ above, frame, below }) {
  const over = strip(above, MARGIN, true);
  const box = sized(frame, WIDTH);
  const top = MARGIN + over.h;
  const under = strip(below, top + box.h, false);
  const w = WIDTH + 2 * MARGIN;
  const h = round(top + box.h + under.h + MARGIN);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" font-family="Segoe UI, Helvetica, Arial, sans-serif" fill="${INK}">`,
    `<title>${esc(frame.name)}: building blocks</title>`,
    `<defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" fill="${QUIET}"/></marker></defs>`,
    `<rect width="${w}" height="${h}" fill="#FFFFFF"/>`,
    ...over.out,
    ...drawn(box, MARGIN, top, 0),
    ...under.out,
    '</svg>',
    '',
  ].join('\n');
}
