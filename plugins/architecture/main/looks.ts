import { changeFactsOf } from '../../../packages/code-facts/src';
import { checkChange, comparePage, isRefused, parseChange, placeOnPage, sentenceOf, type CheckedChange, type PlannedChange } from '../../../shared/architecture-change';
import { usersOfChange } from '../shared/affected';
import { pictureOf } from '../shared/choose';
import type { CodeMap } from '../shared/code-map';
import { pictureWith, servedBy, weightOn } from '../shared/functions/overlay';
import type { FunctionPicture } from '../shared/functions/function-picture';
import type { ChangeOn, ComponentLook, Doubts, Fault, FoundComponent, FunctionLook, Functions, Look, Place, PlaceRequest, Wanted } from '../shared/messages';
import { pagesNaming } from '../shared/page-places';
import type { Picture } from '../shared/picture';
import { subjectOf, subjectOfChange } from '../shared/subject';
import { FunctionPictures } from './functions/function-list';
import { Pages, titleOf } from './pages';
import type { ReadCode, Readings } from './readings';

/** A planned change is text from others: longer ones are not even read. */
const MOST_TEXT = 400_000;
const MOST_FOUND = 30;

/** The change a text holds; null when it does not keep the form. */
export function changeOf(text: unknown): PlannedChange | null {
  if (typeof text !== 'string' || text.length > MOST_TEXT) {
    return null;
  }
  const change = parseChange(text);
  return isRefused(change.findings) ? null : change;
}

/** Where a text does not keep the form; none = `changeOf` reads it. */
export function faultsOf(text: string): readonly Fault[] {
  const { findings } = parseChange(text.slice(0, MOST_TEXT + 1));
  return findings.filter(({ weight }) => weight === 'refused').map((one) => ({ line: one.line, says: sentenceOf(one) }));
}

/** A change after the check, with those who use exactly what changes. */
interface Checked extends CheckedChange {
  readonly otherUsers: number;
}

/** Answers what the view asks about the facts that are there. */
export class Looks {
  /** The change on screen, so that a click on a component does not compare everything again. */
  private last: { readonly key: string; readonly checked: Checked } | null = null;

  constructor(
    private readonly readings: Pick<Readings, 'code'>,
    private readonly functions: FunctionPictures = new FunctionPictures(),
  ) {}

  /** The functions that have a picture; null when no code was read, as nothing could be looked up. */
  async list(root: string): Promise<Functions | null> {
    const code = await this.readings.code(root);
    if (code === null) {
      return null;
    }
    const [functions, pages] = await Promise.all([this.functions.list(root, code), new Pages(root).all()]);
    const depth = ({ path }: { readonly path: string }): number => path.split('/').length;
    return { ...functions, pages: [...pages].sort((a, b) => depth(a) - depth(b)).map((page) => ({ path: page.path, title: titleOf(page) })) };
  }

  forget(): void {
    this.functions.forget();
    this.last = null;
  }

  /**
   * The picture of what is wanted, with the change on it; null for all but a change when there are no facts, or when they
   * do not have it. Of a change alone it is the function that has most to do with it, else the components it names.
   */
  async look(root: string, wanted: Wanted, change: string | null = wanted.kind === 'change' ? wanted.text : null): Promise<Look | null> {
    const code = await this.readings.code(root);
    // Looked at anew: the pages may have changed since.
    this.last = null;
    const checked = change === null ? null : await this.checked(root, change, code);
    if (wanted.kind === 'change') {
      return (code === null ? null : await this.touchedMost(root, code, checked!)) ?? changeLook(code, checked!);
    }
    if (code === null) {
      return null;
    }
    const beside = checked === null ? null : { checked, otherUsers: checked.otherUsers, notAffected: [], inPicture: null, alsoServes: [], elsewhere: [], lines: linesOf(code, checked) };
    if (wanted.kind === 'system') {
      const picture = await this.functions.system(root, code);
      return picture === null ? null : { kind: 'system', picture, change: beside };
    }
    if (wanted.kind === 'function') {
      const picture = await this.functions.picture(root, code, wanted.id);
      return picture === null ? null : checked === null ? { kind: 'function', picture, change: null } : functionLook(picture, checked, await this.functions.all(root, code), code);
    }
    const { map } = code;
    return map.has(wanted.id) ? { kind: 'components', picture: pictureOf(map, subjectOf(map, wanted.id)), title: map.labelOf(wanted.id), change: beside } : null;
  }

  private async touchedMost(root: string, code: ReadCode, checked: Checked): Promise<FunctionLook | null> {
    const all = await this.functions.all(root, code);
    const weighed = all.map((picture) => ({ picture, weight: weightOn(checked, picture) })).filter(({ weight }) => weight > 0);
    const most = weighed.sort((a, b) => b.weight - a.weight)[0];
    return most === undefined ? null : functionLook(most.picture, checked, all, code);
  }

  /** The page that speaks of something, with the words of the change on screen in it. */
  async place({ root, names, about, change, page: chosen }: PlaceRequest): Promise<Place> {
    const { pages: planned, pagesNotCompared, findings, change: { pages: steps } } = await this.checked(root, change, await this.readings.code(root));
    const now = await new Pages(root).all();
    const hits = (page: CheckedChange['pages'][number]): number => names.filter((name) => placeOnPage(page, [name]) !== null).length;
    const own = names.length === 0 ? planned : planned.filter((page) => placeOnPage(page, about) !== null).sort((a, b) => hits(b) - hits(a));
    const rest = names.length === 0 ? [] : pagesNaming(now.filter(({ path }) => !planned.some((page) => page.path === path)), about, names);
    // A page that is to be new is no page yet: it is named by its path.
    const lost = pagesNotCompared.filter((path) => names.length === 0 || rest.some((page) => page.path === path));
    const others = rest.map((file) => ({ path: file.path, title: titleOf(file) })).filter(({ path }) => !lost.includes(path));
    const pages = [...own.map(({ path, title }) => ({ path, title })), ...lost.map((path) => ({ path, title: titleOf({ path, text: now.find((page) => page.path === path)?.text ?? '' }) })), ...others];
    const best = (pages.find(({ path }) => path === chosen) ?? pages[0])?.path;
    if (best !== undefined && lost.includes(best)) {
      const lines = new Set(steps.filter(({ page }) => page === best).map(({ line }) => line));
      const why = findings.filter(({ line, weight }) => weight !== 'noted' && lines.has(line)).map(sentenceOf);
      return { hasPages: now.length > 0, pages, page: null, notCompared: { path: best, why } };
    }
    const text = rest.find(({ path }) => path === best)?.text;
    return { notCompared: null, hasPages: now.length > 0, pages, page: text === undefined ? (own.find(({ path }) => path === best) ?? null) : comparePage(best!, text, text) };
  }

  private async checked(root: string, text: string, code: ReadCode | null): Promise<Checked> {
    const key = JSON.stringify([root, code?.commit ?? null, text]);
    if (this.last?.key !== key) {
      const change = changeOf(text);
      if (change === null) {
        throw new Error('This text is no planned change.');
      }
      const { pageOf, all } = await new Pages(root).forChange(change);
      const checked = checkChange(change, code === null ? { unread: 'not read' } : changeFactsOf(code.facts, code.unread), pageOf, all);
      const { affected, others } = code === null ? { affected: [], others: 0 } : usersOfChange(code.map, checked);
      this.last = { key, checked: { ...checked, affected, otherUsers: others } };
    }
    return this.last.checked;
  }

  async search(root: string, letters: string): Promise<readonly FoundComponent[]> {
    const code = await this.readings.code(root);
    return code === null ? [] : code.map.search(letters.trim(), MOST_FOUND).map(({ id, file }) => ({ id, name: code.map.labelOf(id), file }));
  }

  async doubts(root: string, id: string): Promise<Doubts | null> {
    const code = await this.readings.code(root);
    return code === null ? null : doubtsOf(code, id);
  }
}

/** The function with the change on it. */
function functionLook(own: FunctionPicture, checked: Checked, all: readonly FunctionPicture[], code: ReadCode): FunctionLook {
  const { picture, notAffected, elsewhere } = pictureWith(own, checked);
  const alsoServes = all.filter((other) => other.id !== own.id && servedBy(checked, other.connections) > 0).map(({ id, name }) => ({ id, name }));
  return { kind: 'function', picture, change: { checked, otherUsers: checked.otherUsers, notAffected, inPicture: own.blocks.length, alsoServes, elsewhere, lines: linesOf(code, checked) } };
}

/** The components the change names, with what lies next to them. */
function changeLook(code: ReadCode | null, checked: Checked): ComponentLook {
  const map: CodeMap | null = code?.map ?? null;
  const picture = pictureOf(map, subjectOfChange(map, checked.change));
  const change: ChangeOn = { checked, otherUsers: checked.otherUsers, notAffected: map === null ? null : untouched(picture, checked), inPicture: drawn(picture), alsoServes: [], elsewhere: [], lines: linesOf(code, checked) };
  return { kind: 'components', picture, title: checked.change.title, change };
}

function linesOf(code: ReadCode | null, { affected }: CheckedChange): ChangeOn['lines'] {
  const keys = affected.flatMap(({ file, names }) => names.map((name) => `${file}::${name}`));
  return code === null ? {} : Object.fromEntries(keys.flatMap((key) => (Object.hasOwn(code.facts.places, key) ? [[key, code.facts.places[key]!.line]] : [])));
}

const drawn = ({ middle, left, right }: Picture): number => [...middle, ...left, ...right].filter(({ standing }) => standing === 'code').length;

/** What the change uses and leaves as it is. Whoever uses something that changes may well be affected, so it is not among them. */
function untouched({ right, links }: Picture, { affected, unsure = [] }: CheckedChange): readonly string[] {
  const files = new Set([...affected, ...unsure].map(({ file }) => file));
  const touched = new Set(links.filter(({ ways }) => ways.some(({ mark }) => mark !== null)).flatMap(({ from, to }) => [from, to]));
  return right.filter(({ id, file }) => !touched.has(id) && file !== null && !files.has(file)).map(({ label }) => label);
}

function doubtsOf({ facts, map }: ReadCode, id: string): Doubts | null {
  if (!Object.hasOwn(facts.declarations, id)) {
    return null;
  }
  const names = Object.keys(facts.declarations[id]!.members).map((member) => member.replace(/^\?/, ''));
  const own = new Set(names.filter((member) => /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(member)));
  const { file } = map.get(id);
  const calls = Object.entries(facts.gaps.calls).filter(([member]) => own.has(member));
  return { calls: calls.reduce((sum, [, places]) => sum + places.filter((place) => place.file !== file).length, 0), template: facts.gaps.templates.includes(id) };
}
