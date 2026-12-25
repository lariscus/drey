import { Fields } from './fields';

/**
 * What a person or an agent writes for the pictures of functions, in small files beside the architecture pages. The form
 * is `specs/architecture-pictures.md`. No line, no arrow and no place in the code stands here: each name is looked up.
 */
export interface GroupChoice {
  readonly group: string;
  /** The names of the files `<name>.picture.json` in the same folder, in the order in which they are listed. */
  readonly pictures: readonly string[];
  /** What a component decides, once for all pictures it stands in. */
  readonly blocks: Readonly<Record<string, BlockText>>;
  /** One sentence for a connection, by its label. */
  readonly sentences: Readonly<Record<string, string>>;
}

export interface BlockText {
  readonly decides: string;
  readonly doesNotDecide: string;
}

/** One step: what happens, and where the code does it. */
export interface ChosenStep {
  readonly does: string;
  /** The component whose member does it. */
  readonly from: string;
  /** That member; with `to`, the one the call stands in. */
  readonly member: string;
  /** The component it reaches; null for a step inside `from`. */
  readonly to: string | null;
  /** The label or the member of the connection; for a step inside a component its member. */
  readonly name: string;
}

export interface ChosenWay {
  /** When this way is taken: "Only after a conflict". */
  readonly name: string;
  readonly steps: readonly ChosenStep[];
}

export interface ChosenLane {
  readonly title: string;
  /** The folder of the code this lane stands for. */
  readonly folder: string;
  /** From the left, beginning with 0; several lanes can stand one above the other in a column. */
  readonly column: number;
  /** The names from the top, null where a row stays free. */
  readonly blocks: readonly (string | null)[];
}

export interface PictureChoice {
  readonly name: string;
  /** The architecture page that owns the picture, from the folder of the file. */
  readonly page: string;
  readonly sentence: string;
  /** What happens, from what the user does to the end, in the order in which it happens. */
  readonly way: readonly ChosenStep[];
  /** What happens only sometimes, or beside it. */
  readonly sideWays: readonly ChosenWay[];
  readonly lanes: readonly ChosenLane[];
  /** The labels that name their line in this picture, where no step does. */
  readonly labels: readonly string[];
}

export interface PartChoice {
  readonly name: string;
  readonly does: string;
  readonly column: number;
  readonly row: number;
  /** Folders from the root of the project; `*` stands for one name. */
  readonly folders: readonly string[];
  readonly page: string;
}

export interface SystemChoice {
  readonly name: string;
  readonly page: string;
  readonly parts: readonly PartChoice[];
  /** The parts at the two sides of the channels; null where there are none. */
  readonly ipc: { readonly window: string; readonly main: string } | null;
  /** The folder of the plugin interface, and by the name of a part with plugins the part that serves them through it. */
  readonly sdk: { readonly folder: string; readonly serves: Readonly<Record<string, string>> } | null;
  /** Connections that are only listed, `from > to`, so that the picture can be read. */
  readonly quiet: readonly string[];
}

/** A file as it was read; with a fault it has no value. */
export interface Read<T> {
  readonly value: T | null;
  readonly faults: readonly string[];
}

/** The name in a lane that stands for everybody in the folder of the lane who listens to something here. */
export const PLUGINS = 'Plugins';

const MOST_COLUMNS = 5;
const MOST_ROWS = 20;

const MOST_FOLDER = { letters: 300, stars: 4 };

/** Every file of the project is held against it, so it is kept simple: one star for a name, and few of them. */
function folderOf(fields: Fields, value: unknown, at: string): string {
  const folder = fields.text(value, at).replace(/\/$/, '');
  const names = folder.split('/');
  if (folder.length > MOST_FOLDER.letters || names.filter((name) => name.includes('*')).length > MOST_FOLDER.stars) {
    fields.faults.push(`${at} is too long, or has more than ${MOST_FOLDER.stars} stars`);
  } else if (names.some((name) => name.split('*').length > 2)) {
    fields.faults.push(`${at} has two stars in one name; one stands for a whole name or a part of it`);
  } else {
    return folder;
  }
  return '';
}

function readWith<T>(json: string, known: readonly string[], read: (raw: Readonly<Record<string, unknown>>, fields: Fields) => T): Read<T> {
  const fields = new Fields();
  const raw = fields.parse(json, known);
  const value = raw === null ? null : read(raw, fields);
  return { value: fields.faults.length === 0 ? value : null, faults: fields.faults };
}

export const readGroup = (json: string): Read<GroupChoice> =>
  readWith(json, ['group', 'pictures', 'blocks', 'sentences'], (raw, fields) => ({
    group: fields.text(raw['group'], 'group'),
    pictures: fields.list(raw['pictures'], 'pictures', (one, at) => fields.text(one, at)),
    blocks: fields.entries(raw['blocks'], 'blocks', (one, at) => {
      const { decides, doesNotDecide } = fields.record(one, at, ['decides', 'doesNotDecide']);
      return { decides: fields.maybe(decides, `${at}.decides`), doesNotDecide: fields.maybe(doesNotDecide, `${at}.doesNotDecide`) };
    }),
    sentences: fields.entries(raw['sentences'], 'sentences', (one, at) => fields.text(one, at)),
  }));

/** `{ does, from, in, to, name }` for a call, `{ does, block, method }` for what one component does by itself. */
function stepOf(fields: Fields, value: unknown, at: string): ChosenStep {
  const isInside = value !== null && typeof value === 'object' && 'block' in value;
  const raw = fields.record(value, at, isInside ? ['does', 'block', 'method'] : ['does', 'from', 'in', 'to', 'name']);
  const text = (key: string): string => fields.text(raw[key], `${at}.${key}`);
  if (isInside) {
    const member = text('method');
    return { does: text('does'), from: text('block'), member, to: null, name: member };
  }
  return { does: text('does'), from: text('from'), member: text('in'), to: text('to'), name: text('name') };
}

function laneOf(fields: Fields, value: unknown, at: string): ChosenLane {
  const raw = fields.record(value, at, ['title', 'folder', 'column', 'blocks']);
  const blocks = fields.list(raw['blocks'], `${at}.blocks`, (one, place) => (one === null ? null : fields.text(one, place)));
  if (blocks.every((one) => one === null) || blocks.length > MOST_ROWS) {
    fields.faults.push(`${at}.blocks holds no component, or more than ${MOST_ROWS} rows`);
  }
  return { title: fields.text(raw['title'], `${at}.title`), folder: fields.text(raw['folder'], `${at}.folder`).replace(/\/$/, ''), column: fields.whole(raw['column'], `${at}.column`, MOST_COLUMNS - 1), blocks };
}

/** What the fields alone do not say: a component stands once, no two stand in one place, and a step names one that is there. */
function wrongIn({ lanes, way, sideWays }: PictureChoice): readonly string[] {
  const names = lanes.flatMap(({ blocks }) => blocks.filter((one) => one !== null));
  const places = lanes.flatMap(({ column, blocks }) => blocks.flatMap((one, row) => (one === null ? [] : [`column ${column}, row ${row + 1}`])));
  const twice = (all: readonly string[]): readonly string[] => [...new Set(all.filter((one, at) => all.indexOf(one) !== at))];
  const steps = [...way, ...sideWays.flatMap((one) => one.steps)];
  const absent = new Set(steps.flatMap(({ from, to }) => [from, ...(to === null ? [] : [to])]).filter((name) => !names.includes(name)));
  return [
    ...(names.length === 0 ? ['lanes holds no component'] : []),
    ...twice(names).map((name) => `${name} stands in the lanes twice`),
    ...twice(places).map((place) => `Two components stand in ${place}`),
    ...[...absent].map((name) => `A step names ${name}, which stands in no lane`),
  ];
}

export function readPicture(json: string): Read<PictureChoice> {
  const read = readWith(json, ['name', 'page', 'sentence', 'way', 'sideWays', 'lanes', 'labels'], (raw, fields): PictureChoice => ({
    name: fields.text(raw['name'], 'name'),
    page: fields.text(raw['page'], 'page'),
    sentence: fields.text(raw['sentence'], 'sentence'),
    way: fields.list(raw['way'], 'way', (one, at) => stepOf(fields, one, at)),
    sideWays: fields.list(raw['sideWays'], 'sideWays', (one, at) => {
      const { name, steps } = fields.record(one, at, ['name', 'steps']);
      return { name: fields.text(name, `${at}.name`), steps: fields.list(steps, `${at}.steps`, (step, place) => stepOf(fields, step, place)) };
    }),
    lanes: fields.list(raw['lanes'], 'lanes', (one, at) => laneOf(fields, one, at)),
    labels: fields.list(raw['labels'], 'labels', (one, at) => fields.text(one, at)),
  }));
  const wrong = read.value === null ? [] : wrongIn(read.value);
  return wrong.length === 0 ? read : { value: null, faults: wrong };
}

/** So many folders all parts have together. */
const MOST_FOLDERS = 200;

export function readSystem(json: string): Read<SystemChoice> {
  const read = readSystemFields(json);
  const n = read.value?.parts.reduce((sum, { folders }) => sum + folders.length, 0) ?? 0;
  return n > MOST_FOLDERS ? { value: null, faults: [`parts has more than ${MOST_FOLDERS} folders`] } : read;
}

const readSystemFields = (json: string): Read<SystemChoice> =>
  readWith(json, ['name', 'page', 'parts', 'ipc', 'sdk', 'quiet'], (raw, fields) => {
    const ipc = raw['ipc'] === undefined ? null : fields.record(raw['ipc'], 'ipc', ['window', 'main']);
    const sdk = raw['sdk'] === undefined ? null : fields.record(raw['sdk'], 'sdk', ['folder', 'serves']);
    return {
      name: fields.text(raw['name'], 'name'),
      page: fields.text(raw['page'], 'page'),
      parts: fields.list(raw['parts'], 'parts', (one, at) => {
        const { name, does, column, row, folders, page } = fields.record(one, at, ['name', 'does', 'column', 'row', 'folders', 'page']);
        return {
          name: fields.text(name, `${at}.name`),
          does: fields.text(does, `${at}.does`),
          column: fields.whole(column, `${at}.column`, MOST_COLUMNS - 1),
          row: fields.whole(row, `${at}.row`, MOST_ROWS - 1),
          folders: fields.list(folders, `${at}.folders`, (folder, place) => folderOf(fields, folder, place)),
          page: fields.text(page, `${at}.page`),
        };
      }),
      ipc: ipc === null ? null : { window: fields.text(ipc['window'], 'ipc.window'), main: fields.text(ipc['main'], 'ipc.main') },
      sdk: sdk === null ? null : { folder: folderOf(fields, sdk['folder'], 'sdk.folder'), serves: fields.entries(sdk['serves'], 'sdk.serves', (one, at) => fields.text(one, at)) },
      quiet: fields.list(raw['quiet'], 'quiet', (one, at) => fields.text(one, at)),
    };
  });
