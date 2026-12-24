/**
 * Generates a synthetic vault for performance measurements (D-161).
 *
 * Deterministic: the same arguments write the same bytes (a seeded
 * generator, fixed dates). English content: daily notes, project and
 * meeting notes, people, reference pages, inline `#tags` (nested ones too),
 * `#task` lines, `[[wikilinks]]` between notes, embedded images, a few
 * large log notes, templates and chat notes in the default folders.
 *
 * Usage:
 *   node scripts/perf/gen-vault.mjs --out <dir> [--notes 8000] [--seed 42]
 *        [--images <n>] [--git] [--commits 12] [--force]
 *
 * `--out` must lie outside the repository and must be empty or missing
 * (`--force` empties it first). `--git` runs `git init` and writes a
 * history: the first commit holds most notes, later commits add the rest
 * and edit some, with fixed author dates.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function parseArgs(argv) {
  const args = { notes: 8000, seed: 42, images: -1, git: false, commits: 12, force: false, out: '' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const next = () => argv[++i];
    if (key === '--out') args.out = next();
    else if (key === '--notes') args.notes = Number(next());
    else if (key === '--seed') args.seed = Number(next());
    else if (key === '--images') args.images = Number(next());
    else if (key === '--commits') args.commits = Number(next());
    else if (key === '--git') args.git = true;
    else if (key === '--force') args.force = true;
    else throw new Error(`unknown argument ${key}`);
  }
  if (args.out === '') throw new Error('--out <dir> is required');
  if (!Number.isInteger(args.notes) || args.notes < 50) throw new Error('--notes must be an integer >= 50');
  if (args.images < 0) args.images = Math.round(args.notes / 25);
  return args;
}

const args = parseArgs(process.argv.slice(2));
const OUT = path.resolve(args.out);
const relToRepo = path.relative(REPO_ROOT, OUT);
if (!relToRepo.startsWith('..') && !path.isAbsolute(relToRepo)) {
  throw new Error(`--out must lie outside the repository (${REPO_ROOT})`);
}
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length > 0) {
  if (!args.force) throw new Error(`${OUT} is not empty (pass --force to empty it)`);
  fs.rmSync(OUT, { recursive: true, force: true, maxRetries: 5 });
}
fs.mkdirSync(OUT, { recursive: true });

// -- Seeded randomness --------------------------------------------------------

let state = args.seed >>> 0 || 1;
const rnd = () => {
  // mulberry32
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (min, max) => min + Math.floor(rnd() * (max - min + 1));
const pick = (list) => list[Math.floor(rnd() * list.length)];
const chance = (p) => rnd() < p;

// -- Vocabulary ---------------------------------------------------------------

const NOUNS = 'budget contract customer release roadmap invoice schedule meeting review design prototype server backup migration report survey workshop vendor license proposal timeline milestone dashboard feedback deadline estimate interview onboarding audit policy draft summary decision question risk dependency test deployment incident ticket outline agenda garden kitchen renovation insurance doctor appointment holiday flight hotel receipt warranty repair bicycle library course lecture exercise recipe'.split(' ');
const VERBS = 'review send update prepare check discuss finish draft schedule confirm order clean book call write plan compare fix measure collect archive share'.split(' ');
const ADJ = 'quarterly open final small urgent detailed rough new old shared internal external weekly monthly second remaining important optional'.split(' ');
const PEOPLE = ['Alice Moreau', 'Ben Carter', 'Chloe Nakamura', 'David Osei', 'Emma Lindqvist', 'Felix Romero', 'Grace Kim', 'Hugo Weber', 'Iris Novak', 'Jonas Berg', 'Kara Singh', 'Leo Rossi', 'Mia Laurent', 'Noah Fischer', 'Olivia Park', 'Paul Meyer', 'Quinn Adams', 'Rosa Duarte', 'Sam Okafor', 'Tara Walsh'];
const AREAS = {
  work: ['project-atlas', 'project-beacon', 'project-cobalt', 'hiring', 'operations', 'finance'],
  home: ['garden', 'kitchen', 'renovation', 'insurance', 'car'],
  learning: ['courses', 'books', 'languages'],
  health: ['appointments', 'training'],
  travel: ['2024-japan', '2025-portugal', 'weekend-trips'],
};
const TAGS = ['work', 'work/atlas', 'work/beacon', 'work/cobalt', 'work/hiring', 'home', 'home/garden', 'home/repair', 'finance', 'finance/tax', 'health', 'travel', 'reading', 'idea', 'meeting', 'decision', 'question', 'followup', 'waiting', 'someday', 'review', 'urgent', 'people', 'learning', 'recipe', 'admin'];

function sentence() {
  const shape = int(0, 4);
  const n = () => pick(NOUNS);
  const a = () => pick(ADJ);
  const v = () => pick(VERBS);
  let s;
  if (shape === 0) s = `We need to ${v()} the ${a()} ${n()} before the ${n()} is ready`;
  else if (shape === 1) s = `${pick(PEOPLE).split(' ')[0]} said the ${n()} depends on the ${a()} ${n()} and the ${n()}`;
  else if (shape === 2) s = `The ${a()} ${n()} looks fine, but the ${n()} still needs a ${a()} ${n()}`;
  else if (shape === 3) s = `After the ${n()} we agreed to ${v()} the ${n()} and to ${v()} the ${a()} ${n()} next week`;
  else s = `Notes on the ${n()}: the ${a()} part works, the ${n()} part does not yet`;
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

function paragraph(sentences, tagChance, linkTargets) {
  const parts = [];
  for (let i = 0; i < sentences; i++) {
    let s = sentence();
    if (chance(tagChance)) s = s.replace(/\.$/, ` #${pick(TAGS)}.`);
    if (linkTargets.length > 0 && chance(0.08)) s = s.replace(/\.$/, `, see [[${pick(linkTargets)}]].`);
    parts.push(s);
  }
  return parts.join(' ');
}

function taskLine(dateIso) {
  const done = chance(0.35) ? 'x' : ' ';
  const due = chance(0.3) ? ` 📅 ${dateIso}` : '';
  const extra = chance(0.4) ? ` #${pick(TAGS)}` : '';
  return `- [${done}] ${pick(VERBS)} the ${pick(ADJ)} ${pick(NOUNS)}${extra} #task${due}`;
}

// -- Note plan ----------------------------------------------------------------

const DAY = 86_400_000;
const START = Date.UTC(2019, 0, 1);
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Every note: its vault-relative path, title (the wikilink target) and kind. */
const plan = [];
const titles = new Set();
const uniqueTitle = (base) => {
  let title = base;
  for (let i = 2; titles.has(title.toLowerCase()); i++) title = `${base} ${i}`;
  titles.add(title.toLowerCase());
  return title;
};

const total = args.notes;
const dailyCount = Math.round(total * 0.35);
for (let i = 0; i < dailyCount; i++) {
  const day = isoDay(START + i * DAY);
  plan.push({ kind: 'daily', title: uniqueTitle(day), dir: `daily/${day.slice(0, 4)}/${day.slice(5, 7)}`, date: day });
}
for (const person of PEOPLE) {
  plan.push({ kind: 'person', title: uniqueTitle(person), dir: 'people', date: isoDay(START) });
}
const largeCount = Math.max(2, Math.round(total * 0.0015));
for (let i = 0; i < largeCount; i++) {
  plan.push({ kind: 'large', title: uniqueTitle(`Running log ${i + 1}`), dir: 'logs', date: isoDay(START + i * 30 * DAY) });
}
while (plan.length < total) {
  const areaName = pick(Object.keys(AREAS));
  const sub = pick(AREAS[areaName]);
  const r = rnd();
  const day = isoDay(START + int(0, 6 * 365) * DAY);
  if (r < 0.35) {
    plan.push({ kind: 'meeting', title: uniqueTitle(`${day} ${pick(ADJ)} ${pick(NOUNS)} meeting`), dir: `${areaName}/${sub}/meetings/${day.slice(0, 4)}`, date: day });
  } else if (r < 0.75) {
    const depth = int(0, 2);
    const extra = Array.from({ length: depth }, () => pick(NOUNS) + 's').join('/');
    plan.push({ kind: 'project', title: uniqueTitle(`${pick(ADJ)} ${pick(NOUNS)} ${pick(NOUNS)}`), dir: `${areaName}/${sub}${extra ? '/' + extra : ''}`, date: day });
  } else {
    plan.push({ kind: 'reference', title: uniqueTitle(`${pick(NOUNS)} ${pick(['guide', 'checklist', 'notes', 'overview', 'howto'])}`), dir: `reference/${pick(NOUNS)}s`, date: day });
  }
}
for (const note of plan) {
  note.rel = `${note.dir}/${note.title}.md`;
}

// -- Images -------------------------------------------------------------------

/** A valid PNG header and chunk frame around seeded filler bytes (not a viewable picture, only its size and name matter). */
function imageBytes(size) {
  const buf = Buffer.alloc(size);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  for (let i = 8; i < size; i += 4) buf.writeUInt32LE((rnd() * 4294967296) >>> 0, Math.min(i, size - 4));
  return buf;
}
const images = [];
for (let i = 0; i < args.images; i++) {
  const owner = plan[int(dailyCount, plan.length - 1)];
  const name = `${slug(pick(NOUNS))}-${String(i).padStart(4, '0')}.png`;
  images.push({ rel: `${owner.dir}/attachments/${name}`, name, size: chance(0.05) ? int(800_000, 2_000_000) : int(20_000, 180_000), owner });
}
const imagesByOwner = new Map();
for (const image of images) {
  const list = imagesByOwner.get(image.owner) ?? [];
  list.push(image);
  imagesByOwner.set(image.owner, list);
}

// -- Bodies -------------------------------------------------------------------

const allTitles = plan.map((n) => n.title);
const linkPool = () => {
  const out = [];
  for (let i = 0; i < 6; i++) out.push(pick(allTitles));
  return out;
};

function body(note) {
  const links = linkPool();
  const lines = [];
  const embeds = (imagesByOwner.get(note) ?? []).map((image) => `![[${image.name}]]`);
  if (note.kind === 'daily') {
    lines.push(`# ${note.title}`, '');
    for (let i = int(1, 4); i > 0; i--) lines.push(taskLine(note.date));
    lines.push('', paragraph(int(2, 6), 0.25, links), '');
    if (chance(0.4)) lines.push(`Met [[${pick(PEOPLE)}]] about [[${pick(allTitles)}]].`, '');
  } else if (note.kind === 'person') {
    lines.push(`# ${note.title}`, '', `#people`, '', paragraph(4, 0.1, links), '', '## Open points', '');
    for (let i = 0; i < 3; i++) lines.push(taskLine(note.date));
  } else if (note.kind === 'large') {
    lines.push(`# ${note.title}`, '');
    const sections = int(250, 900);
    for (let s = 0; s < sections; s++) {
      lines.push(`## ${isoDay(Date.parse(note.date) + s * DAY)} ${pick(NOUNS)}`, '', paragraph(int(3, 8), 0.2, links), '');
      if (chance(0.15)) lines.push(taskLine(note.date), '');
    }
  } else {
    const fm = chance(0.2) ? ['---', `created: ${note.date}`, `status: ${pick(['draft', 'active', 'done'])}`, '---', ''] : [];
    lines.push(...fm, `# ${note.title}`, '');
    if (chance(0.6)) lines.push(`#${pick(TAGS)} #${pick(TAGS)}`, '');
    const sections = note.kind === 'reference' ? int(2, 6) : int(1, 4);
    for (let s = 0; s < sections; s++) {
      lines.push(`## ${pick(ADJ)} ${pick(NOUNS)}`, '', paragraph(int(2, 7), 0.15, links), '');
      if (note.kind === 'meeting' || chance(0.25)) {
        for (let i = int(1, 3); i > 0; i--) lines.push(taskLine(note.date));
        lines.push('');
      }
    }
    if (chance(0.5)) lines.push(`Related: [[${pick(allTitles)}]], [[${pick(allTitles)}]]`, '');
  }
  if (embeds.length > 0) lines.push(...embeds, '');
  return lines.join('\n');
}

// -- Write --------------------------------------------------------------------

function write(rel, content) {
  const full = path.join(OUT, ...rel.split('/'));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

const t0 = Date.now();
let noteBytes = 0;
let taskCount = 0;
let linkCount = 0;
const bodies = new Map();
for (const note of plan) {
  const text = body(note);
  bodies.set(note, text);
  noteBytes += Buffer.byteLength(text);
  taskCount += (text.match(/#task/g) ?? []).length;
  linkCount += (text.match(/\[\[/g) ?? []).length;
}
let imageBytesTotal = 0;
for (const image of images) imageBytesTotal += image.size;

const extras = {
  'templates/Meeting.md': '# {{title}}\n\n## Agenda\n\n- \n\n## Actions\n\n- [ ] #task\n',
  'templates/Project.md': '# {{title}}\n\n#work\n\n## Goal\n\n## Next steps\n\n- [ ] #task\n',
  'templates/Daily.md': '# {{date}}\n\n- [ ] #task\n',
};
for (let i = 0; i < 6; i++) {
  extras[`chats/${isoDay(START + 2000 * DAY + i * DAY)} Chat ${i + 1}.md`] = `# Chat ${i + 1}\n\n**You:** ${sentence()}\n\n**Assistant:** ${sentence()} ${sentence()}\n`;
}

function writeNotes(selected) {
  for (const note of selected) write(note.rel, bodies.get(note));
}
function writeImages(selected) {
  for (const image of selected) write(image.rel, imageBytes(image.size));
}
function writeExtras() {
  for (const [rel, content] of Object.entries(extras)) write(rel, content);
}

function git(argsList, env = {}) {
  execFileSync('git', argsList, { cwd: OUT, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } });
}

if (!args.git) {
  writeNotes(plan);
  writeImages(images);
  writeExtras();
} else {
  git(['init', '--quiet', '--initial-branch=main']);
  git(['config', 'user.name', 'Perf Vault']);
  git(['config', 'user.email', 'perf@drey.invalid']);
  git(['config', 'core.autocrlf', 'false']);
  const commits = Math.max(2, args.commits);
  const firstShare = Math.floor(plan.length * 0.7);
  const rest = plan.slice(firstShare);
  const chunk = Math.ceil(rest.length / (commits - 1));
  const commit = (index, message) => {
    const date = new Date(START + index * 30 * DAY).toISOString();
    git(['add', '--all']);
    git(['commit', '--quiet', '--no-verify', '-m', message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  };
  writeNotes(plan.slice(0, firstShare));
  writeImages(images.filter((image) => plan.indexOf(image.owner) < firstShare));
  writeExtras();
  commit(0, 'Initial import');
  for (let c = 1; c < commits; c++) {
    const added = rest.slice((c - 1) * chunk, c * chunk);
    writeNotes(added);
    writeImages(images.filter((image) => added.includes(image.owner)));
    // Edit a few earlier notes: append a line.
    for (let e = 0; e < 25; e++) {
      const note = plan[int(0, firstShare - 1)];
      const text = `${bodies.get(note)}\nUpdate ${c}: ${sentence()}\n`;
      bodies.set(note, text);
      write(note.rel, text);
    }
    commit(c, `Notes batch ${c}`);
  }
}

const summary = {
  out: OUT,
  seed: args.seed,
  notes: plan.length + Object.keys(extras).length,
  noteMB: +(noteBytes / 1048576).toFixed(1),
  largeNotes: largeCount,
  tasks: taskCount,
  wikilinks: linkCount,
  images: images.length,
  imageMB: +(imageBytesTotal / 1048576).toFixed(1),
  folders: new Set(plan.map((n) => n.dir)).size,
  git: args.git,
  seconds: +((Date.now() - t0) / 1000).toFixed(1),
};
console.log(JSON.stringify(summary));
