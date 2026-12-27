/**
 * Whether what crossed the IPC is a list of operations on comments: main writes them into the owner's files, so it
 * takes no field it does not know and none of another type. Pure.
 */
import { INT_FIELDS, STRING_FIELDS } from './mrsf-fields';
import type { SidecarOp } from './sidecar-op';

type Fields = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isWhole = (value: unknown): boolean => typeof value === 'number' && Number.isInteger(value);
const OUTCOMES: readonly unknown[] = ['accepted', 'rejected', 'superseded'];
const REQUIRED = new Set(['author', 'timestamp', 'text']);
const LISTS = new Set(['x_drey_places', 'x_drey_wordings']);

function isPlace(value: unknown): boolean {
  return isRecord(value) && isText(value['x_drey_proposed']) && Object.entries(value).every(([key, field]) => !LISTS.has(key) && fits(key, field));
}

function isWording(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const { label, ...place } = value;
  return isText(label) && isPlace(place);
}

/** Whether `value` can stand in the comment field `key`; an unknown field fits nothing. */
function fits(key: string, value: unknown): boolean {
  if (REQUIRED.has(key) || STRING_FIELDS.has(key)) {
    return isText(value);
  }
  if (INT_FIELDS.has(key)) {
    return isWhole(value);
  }
  switch (key) {
    case 'resolved':
    case 'x_drey_handed':
      return typeof value === 'boolean';
    case 'x_drey_insert':
      return value === 'after';
    case 'x_drey_outcome':
      return OUTCOMES.includes(value);
    case 'x_drey_places':
      return Array.isArray(value) && value.every(isPlace);
    case 'x_drey_wordings':
      return Array.isArray(value) && value.every(isWording);
    default:
      return false;
  }
}

const isId = (value: unknown): boolean => isText(value) && value !== '';

function isComment(value: unknown): boolean {
  if (!isRecord(value) || !isId(value['id']) || typeof value['resolved'] !== 'boolean' || ![...REQUIRED].every((key) => isText(value[key]))) {
    return false;
  }
  return Object.entries(value).every(([key, field]) => key === 'id' || field === undefined || fits(key, field));
}

/** A patch or what it saw: known fields, `null` for one that is absent or goes. */
const isPatch = (value: unknown): boolean => isRecord(value) && Object.entries(value).every(([key, field]) => field === null || field === undefined || fits(key, field));

function isOp(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const { kind, seen } = value;
  if (kind === 'add') {
    return isComment(value['comment']);
  }
  if (kind === 'remove') {
    return isId(value['id']) && isText(seen);
  }
  return kind === 'update' && isId(value['id']) && isPatch(value['patch']) && isPatch(value['was']) && (seen === undefined || isText(seen));
}

/** `value` as operations on comments; throws when any part of it is none. */
export function readSidecarOps(value: unknown): readonly SidecarOp[] {
  if (!Array.isArray(value) || !value.every(isOp)) {
    throw new Error('This is not a change of comments, so nothing was written.');
  }
  return value as readonly SidecarOp[];
}
