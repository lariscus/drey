/**
 * One comment's fields between YAML and Drey (ADR-0113): how a list item reads as a comment, in which order a new
 * comment's fields are written, and MRSF's limits on them. `MrsfSidecar` is the document around it.
 */
import { isMap, isScalar, isSeq, type YAMLMap } from 'yaml';
import { MRSF_SELECTED_TEXT_MAX, MRSF_TEXT_MAX, type MrsfComment, type MrsfPlace, type MrsfWording } from './mrsf-types';

/** The order MRSF's examples write a comment's fields in; others follow in insertion order. */
const FIELD_ORDER: readonly (keyof MrsfComment)[] = [
  'id',
  'author',
  'timestamp',
  'text',
  'type',
  'severity',
  'resolved',
  'reply_to',
  'commit',
  'line',
  'end_line',
  'start_column',
  'end_column',
  'selected_text',
  'selected_text_hash',
  'anchored_text',
  'x_drey_proposed',
  'x_drey_insert',
  'x_drey_before',
  'x_drey_after',
  'x_drey_places',
  'x_drey_wordings',
  'x_drey_outcome',
  'x_drey_handed',
  'x_drey_written',
  'x_drey_changes',
  'x_drey_previous',
];

/** The fields that say where a comment points; a promoted reply inherits them (MRSF §9.1). */
export const TARGETING: readonly (keyof MrsfComment)[] = ['line', 'end_line', 'start_column', 'end_column', 'selected_text'];

/** Its optional text fields. */
export const STRING_FIELDS = new Set<string>([
  'type',
  'severity',
  'reply_to',
  'selected_text',
  'anchored_text',
  'selected_text_hash',
  'commit',
  'x_drey_proposed',
  'x_drey_before',
  'x_drey_after',
  'x_drey_written',
  'x_drey_previous',
]);
export const INT_FIELDS = new Set<string>(['line', 'end_line', 'start_column', 'end_column', 'x_drey_changes']);

export function scalarString(value: unknown): string | undefined {
  const raw = isScalar(value) ? value.value : value;
  if (typeof raw === 'string') {
    return raw;
  }
  return typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : undefined;
}

export function readComment(item: YAMLMap): MrsfComment | null {
  const id = scalarString(item.get('id'));
  const text = scalarString(item.get('text'));
  if (id === undefined || id === '' || text === undefined) {
    return null;
  }
  const out: Record<string, unknown> = {
    id,
    text,
    author: scalarString(item.get('author')) ?? '',
    timestamp: scalarString(item.get('timestamp')) ?? '',
    resolved: item.get('resolved') === true,
  };
  for (const key of STRING_FIELDS) {
    const value = scalarString(item.get(key));
    if (value !== undefined) {
      out[key] = value;
    }
  }
  for (const key of INT_FIELDS) {
    const value = item.get(key);
    if (typeof value === 'number' && Number.isInteger(value)) {
      out[key] = value;
    }
  }
  if (item.get('x_drey_insert') === 'after') {
    out['x_drey_insert'] = 'after';
  }
  const places = readPlaces(item.get('x_drey_places'));
  if (places.length > 0) {
    out['x_drey_places'] = places;
  }
  const wordings = readWordings(item.get('x_drey_wordings'));
  if (wordings.length > 0) {
    out['x_drey_wordings'] = wordings;
  }
  const outcome = item.get('x_drey_outcome');
  if (outcome === 'accepted' || outcome === 'rejected' || outcome === 'superseded') {
    out['x_drey_outcome'] = outcome;
  }
  if (item.get('x_drey_handed') === true) {
    out['x_drey_handed'] = true;
  }
  return out as unknown as MrsfComment;
}

/** `x_drey_places` as Drey reads it (req-830): a list of mappings; an entry without a proposed text is left out. */
const readPlaces = (node: unknown): MrsfPlace[] => entriesOf(node).flatMap((entry) => readPlace(entry) ?? []);

/** `x_drey_wordings`: an entry without a label or a new text is left out. */
const readWordings = (node: unknown): MrsfWording[] =>
  entriesOf(node).flatMap((entry) => {
    const [place, label] = [readPlace(entry), scalarString(entry.get('label'))];
    return place === null || label === undefined ? [] : [{ label, ...place }];
  });

const entriesOf = (node: unknown): YAMLMap[] => (isSeq(node) ? node.items.filter((entry): entry is YAMLMap => isMap(entry)) : []);

function readPlace(entry: YAMLMap): MrsfPlace | null {
  const proposed = scalarString(entry.get('x_drey_proposed'));
  if (proposed === undefined) {
    return null;
  }
  const place: Record<string, unknown> = { x_drey_proposed: proposed };
  for (const key of ['selected_text', 'anchored_text', 'x_drey_before', 'x_drey_after']) {
    const value = scalarString(entry.get(key));
    if (value !== undefined) {
      place[key] = value;
    }
  }
  for (const key of INT_FIELDS) {
    const value = entry.get(key);
    if (typeof value === 'number' && Number.isInteger(value)) {
      place[key] = value;
    }
  }
  if (entry.get('x_drey_insert') === 'after') {
    place['x_drey_insert'] = 'after';
  }
  return place as unknown as MrsfPlace;
}

export function orderedFields(comment: MrsfComment): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of FIELD_ORDER) {
    if (comment[key] !== undefined) {
      out[key] = comment[key];
    }
  }
  return out;
}

/** `text` is cut to the spec's limit; a `selected_text` over its limit is not stored — on the comment and on each of its places. */
export function clampTexts<T extends Partial<Record<keyof MrsfComment, unknown>>>(fields: T): T {
  const out: Record<string, unknown> = { ...fields };
  if (typeof out['text'] === 'string' && out['text'].length > MRSF_TEXT_MAX) {
    out['text'] = out['text'].slice(0, MRSF_TEXT_MAX);
  }
  if (typeof out['selected_text'] === 'string' && out['selected_text'].length > MRSF_SELECTED_TEXT_MAX) {
    delete out['selected_text'];
  }
  for (const key of ['x_drey_places', 'x_drey_wordings'].filter((one) => Array.isArray(out[one]))) {
    out[key] = (out[key] as MrsfPlace[]).map((place) => {
      if (typeof place.selected_text !== 'string' || place.selected_text.length <= MRSF_SELECTED_TEXT_MAX) {
        return place;
      }
      const { selected_text: _tooLong, ...kept } = place;
      return kept;
    });
  }
  return out as T;
}
