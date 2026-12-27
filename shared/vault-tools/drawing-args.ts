/** The changes of a drawing as a model wrote them. */
import type { DrawingChange } from '../drawing/drawing-change';

const MOST_CHANGES = 60;
const MOST_NAME = 300;

type Fields = Readonly<Record<string, unknown>>;

/** An id or a name; models write ids as numbers too. */
const word = (fields: Fields, key: string): string | undefined => {
  const value = fields[key];
  return typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
};

function changeOf(fields: Fields): DrawingChange | string {
  const [id, name, from, to] = [word(fields, 'id'), word(fields, 'name'), word(fields, 'from'), word(fields, 'to')];
  const [near, as] = [word(fields, 'near'), word(fields, 'as')];
  if ((name?.length ?? 0) > MOST_NAME) {
    return `a name has at most ${MOST_NAME} characters`;
  }
  switch (fields['do']) {
    case 'rename':
      return id === undefined || name === undefined ? 'rename needs `id` and `name`' : { do: 'rename', id, name };
    case 'add':
      return name === undefined ? 'add needs `name`' : { do: 'add', name, ...(near === undefined ? {} : { near }), ...(as === undefined ? {} : { as }) };
    case 'connect':
      return from === undefined || to === undefined ? 'connect needs `from` and `to`' : { do: 'connect', from, to, ...(name === undefined ? {} : { name }) };
    case 'remove':
      return id === undefined ? 'remove needs `id`' : { do: 'remove', id };
    default:
      return '`do` is "rename", "add", "connect" or "remove"';
  }
}

export function drawingChanges(raw: unknown): readonly DrawingChange[] | { readonly error: string } {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MOST_CHANGES) {
    return { error: `Error: vault_drawing_change needs \`changes\`: a list of 1 to ${MOST_CHANGES} changes.` };
  }
  const changes: DrawingChange[] = [];
  for (const [at, entry] of raw.entries()) {
    const change = entry !== null && typeof entry === 'object' ? changeOf(entry as Fields) : 'it is no object';
    if (typeof change === 'string') {
      return { error: `Error: change ${at + 1}: ${change}. Nothing was changed.` };
    }
    changes.push(change);
  }
  return changes;
}
