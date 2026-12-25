import { isRefused, parseChange, sentenceOf, type PlannedChange } from '../../../shared/architecture-change';
import { pictureOf } from '../shared/choose';
import type { CodeMap } from '../shared/code-map';
import type { ComponentLook, Doubts, Fault, FoundComponent, Functions, Look, Wanted } from '../shared/messages';
import { subjectOf, subjectOfChange } from '../shared/subject';
import { FunctionPictures } from './functions/function-list';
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

/** Answers what the view asks about the facts that are there. */
export class Looks {
  constructor(
    private readonly readings: Pick<Readings, 'code'>,
    private readonly functions: FunctionPictures = new FunctionPictures(),
  ) {}

  /** The functions that have a picture; null when no code was read, as nothing could be looked up. */
  async list(root: string): Promise<Functions | null> {
    const code = await this.readings.code(root);
    return code === null ? null : this.functions.list(root, code);
  }

  forget(): void {
    this.functions.forget();
  }

  /** The picture of what is wanted; null for all but a change when there are no facts, or when they do not have it. */
  async look(root: string, wanted: Wanted): Promise<Look | null> {
    const code = await this.readings.code(root);
    if (wanted.kind === 'system') {
      const picture = code === null ? null : await this.functions.system(root, code);
      return picture === null ? null : { kind: 'system', picture };
    }
    if (wanted.kind === 'function') {
      const picture = code === null ? null : await this.functions.picture(root, code, wanted.id);
      return picture === null ? null : { kind: 'function', picture };
    }
    return this.components(code?.map ?? null, wanted);
  }

  private components(map: CodeMap | null, wanted: Extract<Wanted, { readonly kind: 'component' | 'change' }>): ComponentLook | null {
    if (wanted.kind === 'component') {
      const isThere = map !== null && map.has(wanted.id);
      return isThere ? { kind: 'components', picture: pictureOf(map, subjectOf(map, wanted.id)), title: map.get(wanted.id).name } : null;
    }
    const change = changeOf(wanted.text);
    if (change === null) {
      throw new Error('This text is no planned change.');
    }
    return { kind: 'components', picture: pictureOf(map, subjectOfChange(map, change)), title: change.title };
  }

  async search(root: string, letters: string): Promise<readonly FoundComponent[]> {
    const code = await this.readings.code(root);
    return (code?.map.search(letters.trim(), MOST_FOUND) ?? []).map(({ id, name, file }) => ({ id, name, file }));
  }

  async doubts(root: string, id: string): Promise<Doubts | null> {
    const code = await this.readings.code(root);
    return code === null ? null : doubtsOf(code, id);
  }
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
