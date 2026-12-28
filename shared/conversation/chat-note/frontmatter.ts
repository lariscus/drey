/**
 * The chat note's frontmatter, read line by line for exactly the fields it carries (ADR-0048) — no `yaml`, so
 * the format stays loadable from a plugin renderer.
 */
import type { ChatNoteFrontmatter } from './types.js';
import { frontmatterBlock } from '../../frontmatter-end';
import { pluginModelOf } from '../../config/plugin-model-name';
import { OWN_TABS_SOURCE } from '../../web-tab-tools';

const EMPTY_FRONTMATTER: ChatNoteFrontmatter = {
  kind: null,
  provider: null,
  model: null,
  session: null,
  title: null,
  created: null,
  updated: null,
  note: null,
};

/*
 * Chat notes are WRITTEN with LF (chat-store serialises before writing)
 * but a hand-edited file may carry CRLF — parsing normalises first, so
 * offsets stay consistent within the normalised text.
 */
export function normalizeEol(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n/g, '\n') : text;
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Line-based frontmatter reader for exactly the fields a chat note
 * carries. No `yaml` import — this module must stay loadable from a
 * plugin renderer (type-only app-shared imports only). A hand-edited or
 * exotic value degrades to null/empty rather than failing the parse.
 */
export function readChatNoteFrontmatter(noteText: string): ChatNoteFrontmatter {
  const normalized = normalizeEol(noteText);
  const yaml = frontmatterBlock(normalized)?.yaml;
  if (yaml === undefined) {
    return { ...EMPTY_FRONTMATTER };
  }
  const fields: Record<string, string> = {};
  for (const line of yaml.split('\n')) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*):(.*)$/.exec(line);
    if (match) {
      fields[match[1]] = stripQuotes(match[2]);
    }
  }
  const scalar = (key: string): string | null => {
    const value = fields[key];
    // Absent, empty, or an explicit YAML null (`null` / `~`) reads null.
    return value === undefined || value === '' || value === 'null' || value === '~'
      ? null
      : value;
  };
  return {
    kind: scalar('kind'),
    provider: scalar('provider'),
    model: scalar('model'),
    session: scalar('session'),
    title: scalar('title'),
    created: scalar('created'),
    updated: scalar('updated'),
    note: scalar('note'),
    ...(scalar('readPrivate') === 'true' ? { readPrivate: true as const } : {}),
    ...('readForeign' in fields ? { readForeign: foreignIn(fields['readForeign']!) } : {}),
    ...(scalar('effort') === null ? {} : { effort: scalar('effort')! }),
    ...(scalar('profile') === null ? {} : { profile: scalar('profile')! }),
    ...pickedModelIn(scalar),
    ...(scalar('about') === null ? {} : { about: scalar('about')! }),
  };
}

/** Without its provider a model of one says nothing: at another the name means another model. */
function pickedModelIn(scalar: (key: string) => string | null): Pick<ChatNoteFrontmatter, 'pickedModel'> {
  const [id, provider] = [scalar('pickedModel'), scalar('pickedProvider')];
  if (id === null || (provider === null && pluginModelOf(id) === null)) {
    return {};
  }
  return { pickedModel: provider === null ? { id } : { id, provider, baseUrl: scalar('pickedAddress') ?? '' } };
}

/** What `readForeign:` holds: Drey writes one line of quoted names. Any other writing still says that something was read. */
function foreignIn(value: string): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    const names = Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === 'string' && name.trim() !== '') : [];
    return names.length > 0 ? names : UNSAID;
  } catch {
    return UNSAID;
  }
}

/** A source whose name the record does not hold any more. */
const EARLIER_SOURCE = 'read earlier';
/** What it was nobody can say, so it counts as the owner's own tabs too. */
const UNSAID: readonly string[] = [EARLIER_SOURCE, OWN_TABS_SOURCE];
