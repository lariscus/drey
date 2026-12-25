import path from 'node:path';
import type { SystemChoice } from '../../shared/functions/choice';
import { stepsOf, type FunctionPicture } from '../../shared/functions/function-picture';
import { Shapes } from '../../shared/functions/shapes';
import { inFolders, type SystemPicture } from '../../shared/functions/system-picture';
import type { FunctionGroup, FunctionRow, Functions } from '../../shared/messages';
import type { ReadCode } from '../readings';
import { pageOf, readChoices, type Choices, type ChosenGroup } from './choice-files';
import { drawFunction } from './draw-function';
import { SystemDrawer } from './draw-system';

/** The pages are not looked for here. */
type Listed = Omit<Functions, 'pages'>;

interface Drawn {
  readonly list: Listed;
  readonly pictures: ReadonlyMap<string, FunctionPicture>;
  /** Null when nobody wrote which parts the project has. */
  readonly system: SystemPicture | null;
}

/** The functions of a project that somebody wrote a picture for, each looked up in the facts of the same commit. */
export class FunctionPictures {
  private last: { readonly root: string; readonly commit: string; readonly drawn: Promise<Drawn> } | null = null;

  constructor(private readonly choicesOf: (root: string, commit: string) => Promise<Choices> = readChoices) {}

  async list(root: string, code: ReadCode): Promise<Listed> {
    return (await this.drawn(root, code)).list;
  }

  async picture(root: string, code: ReadCode, id: string): Promise<FunctionPicture | null> {
    return (await this.drawn(root, code)).pictures.get(id) ?? null;
  }

  async all(root: string, code: ReadCode): Promise<readonly FunctionPicture[]> {
    return [...(await this.drawn(root, code)).pictures.values()];
  }

  async system(root: string, code: ReadCode): Promise<SystemPicture | null> {
    return (await this.drawn(root, code)).system;
  }

  forget(): void {
    this.last = null;
  }

  /** The facts of a commit never change, and neither do its files. */
  private drawn(root: string, code: ReadCode): Promise<Drawn> {
    if (this.last?.root !== root || this.last.commit !== code.commit) {
      const drawn = this.choicesOf(root, code.commit).then((choices) => drawAll(choices, code));
      this.last = { root, commit: code.commit, drawn };
      const drop = (): void => (this.last?.drawn === drawn ? this.forget() : undefined);
      // What git did not say it may say the next time.
      drawn.then(({ list }) => (list.isUnknown === true ? drop() : undefined), drop);
    }
    return this.last.drawn;
  }
}

function drawAll(choices: Choices, code: ReadCode): Drawn {
  const pictures = new Map<string, FunctionPicture>();
  const read = { facts: code.facts, map: code.map, shapes: new Shapes(code.facts) };
  const groups = choices.groups.map((group) => {
    for (const { file, choice } of group.pictures) {
      if (group.choice.value !== null && choice?.value) {
        const page = pageOf(choices, file, choice.value.page);
        pictures.set(file, drawFunction(read, { id: file, group: group.choice.value, choice: choice.value, page, pageText: choices.pages.get(page ?? '') ?? '' }));
      }
    }
    return groupOf(group, pictures);
  });
  const { system, strays, unread, tooLong = [], isUnknown } = choices;
  const whole = system?.choice.value;
  const systemWrong = system === null ? [] : [...system.choice.faults, ...(system.choice.value === null ? [] : wrongIn(system.choice.value, choices.files))].map((fault) => `${system.file}: ${fault}`);
  const wrong = [...(isUnknown === true ? ['Git did not give all files of this commit, so there can be more functions than are listed here'] : []), ...systemWrong, ...strays.map((file) => `${file} is named by no .pictures.json in its folder`), ...tooLong.map((file) => `${file} is too long to be read, so no step leads to its place there`), ...(unread === 0 ? [] : [`${unread} more files were not read`])];
  return { list: { system: system?.choice.value?.name ?? null, groups, wrong, ...(isUnknown === true ? { isUnknown } : {}) }, pictures, system: whole == null ? null : new SystemDrawer(code.facts, whole, choices.files).draw([...pictures.values()]) };
}

function groupOf({ file, choice, pictures }: ChosenGroup, drawn: ReadonlyMap<string, FunctionPicture>): FunctionGroup {
  const own = pictures.flatMap((one) => drawn.get(one.file) ?? []);
  const blocks = new Set(own.flatMap((one) => one.blocks.map(({ name }) => name)));
  const labels = new Set(own.flatMap((one) => one.connections.map(({ label }) => label)));
  // Only once every picture was drawn: a component of a damaged one would else count as unknown.
  const isWhole = own.length === pictures.length;
  const unused = (names: object, used: ReadonlySet<string>): readonly string[] => (isWhole ? Object.keys(names).filter((name) => !used.has(name)) : []);
  const { value, faults } = choice;
  return {
    file,
    name: value?.group ?? path.posix.basename(file),
    rows: pictures.map((one): FunctionRow => rowOf(one, drawn.get(one.file))),
    wrong: [
      ...faults,
      ...unused(value?.blocks ?? {}, blocks).map((name) => `blocks.${name}: no picture of this group shows it`),
      ...unused(value?.sentences ?? {}, labels).map((name) => `sentences.${name}: no connection has this label`),
    ],
  };
}

function rowOf({ file, choice }: ChosenGroup['pictures'][number], picture: FunctionPicture | undefined): FunctionRow {
  const steps = picture === undefined ? [] : stepsOf(picture);
  return {
    id: file,
    name: picture?.name ?? path.posix.basename(file),
    sentence: picture?.sentence ?? '',
    open: steps.filter(({ proof }) => proof === 'open').length,
    partly: steps.filter(({ proof }) => proof === 'partly').length,
    wrong: choice === null ? ['The commit does not have this file'] : choice.faults,
  };
}

/** What the file of the system names and the project does not have. */
function wrongIn({ page, parts, ipc, sdk, quiet }: SystemChoice, files: ReadonlySet<string>): readonly string[] {
  const names = new Set(parts.map(({ name }) => name));
  const all = [...files];
  const holdsFiles = (folder: string): boolean => {
    const test = inFolders([folder]);
    return all.some((file) => test.test(file));
  };
  const named = [...(ipc === null ? [] : [ipc.window, ipc.main]), ...(sdk === null ? [] : Object.entries(sdk.serves).flat()), ...quiet.flatMap((pair) => pair.split(' > '))];
  return [
    ...[...new Set([page, ...parts.map((part) => part.page)])].filter((one) => !files.has(one)).map((one) => `there is no page ${one}`),
    ...[...parts.flatMap(({ folders }) => folders), ...(sdk === null ? [] : [sdk.folder])].filter((folder) => !holdsFiles(folder)).map((folder) => `${folder} holds no file`),
    ...[...new Set(named)].filter((name) => !names.has(name)).map((name) => `${name} is none of its parts`),
  ];
}
