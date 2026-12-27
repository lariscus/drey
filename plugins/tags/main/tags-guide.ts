/**
 * The guide `tags` (ADR-0175): how the owner writes tags, with the prefixes as they are set in Settings, Tags at the
 * moment of reading, and the tags he uses. Prompt text. The prefixes are words the settings page checked against the
 * grammar; his descriptions and the tag names are his, so they stand in a marked block. A role's prefix is always
 * named. A further prefix can be the name of a private matter, so it is named only when `openTags` found it.
 */
import { untrustedBlock } from '../../../shared/llm';
import type { PluginGuide, TagRoleId, TagRoleStyle, TagStyles } from '../../../shared/plugin-api';
import type { OpenTags, TagsAsked } from './open-tags';

/** Longest list of what the owner wrote about his prefixes. */
const WORDS_MAX_CHARS = 3_000;
const MORE_WORDS = '(there are more than fit here)';

const WHAT = `# Tags

A tag is a word with # in the text of a note, such as #harbour or #project/relaunch. It is the only way to mark what a text is about: no folders, no \`tags\` list in frontmatter, no register to enter it in.

## Form

- # and a letter, then letters, digits, _ and -. No spaces, dots or other signs: #winter-mode. Letters of any language count.
- Upper and lower case are the same tag. Write lower case.
- / groups tags: #project/relaunch. No part is empty. Whoever looks for #project also finds #project/relaunch.
- Before the # stands a space or the start of the line. A tag in code does not count.
- #task and everything below it is no tag: it marks a task.`;

const WHERE = `## Where a tag goes

A tag counts for the section it stands in, from one heading to the next, not for the whole note. Put it on a line of its own right below the heading of the section it is about, several on one line. If all of the note is about it, put it below the first heading: that is enough to find the note. Inside a sentence it is right where the word stands there anyway. A task takes the tags of its section, and a tag on its own line in it.`;

const WHICH = `## Which tag

1. Choose in this order. Take one that is in use: the same thing under two names is found only by half. Look at the list below, and search with vault_search, if you have it, for a tag you suspect. If the detail really helps to find it, add a level below one in use, such as #harbour/night below #harbour. Make a wholly new one only when nothing in use fits.
2. Is it a meeting, a person or a topic, use the prefix for it.
3. Few and telling: one to three for a section. A tag has to help to find it again later.
4. Look for tags whenever you write a text into a note or rework one, and set them in the sections you work on. None for a single correction, none in a section the request does not touch, none that says again what its note or section already bears.
5. Keep the tags that are there when you rework a text: never drop, rename or respell one. Never rename a tag through many notes: the owner does that in Settings, Tags, which changes all of them at once.`;

const SHAPES: Readonly<Record<TagRoleId, (prefix: string) => string>> = {
  meeting: (p) => `- Meeting: #${p}/<meeting>, such as #${p}/weekly. Deeper is allowed: #${p}/website/weekly.`,
  person: (p) => `- Person: #${p}/<name> for a colleague of the owner's, #${p}/<company>/<name> for somebody from outside, such as #${p}/anna and #${p}/acme/ben. Never deeper: that would be no person.`,
  topic: (p) => `- Topic: #${p}/<topic>, such as #${p}/pricing. Deeper is allowed: #${p}/pricing/discounts.`,
};

/** The lines that fit into {@link WORDS_MAX_CHARS}. */
function fitting(lines: readonly string[]): string {
  let left = WORDS_MAX_CHARS - MORE_WORDS.length;
  const kept = lines.filter((line) => (left -= line.length + 1) >= 0);
  return [...kept, ...(kept.length < lines.length ? [MORE_WORDS] : [])].join('\n');
}

function prefixes({ prefixes: own, roles }: TagPrefixes): string {
  const described = [...roles, ...own].flatMap(({ prefix, description }) => (description === undefined ? [] : [`#${prefix}: ${description}`]));
  const bare = own.flatMap(({ prefix, description }) => (description === undefined ? [`#${prefix}, without a description`] : []));
  const words = [...described, ...bare];
  return [
    `## The prefixes with a meaning

The owner chooses these prefixes in Settings, Tags, and can change them at any time. They are now:

${roles.map(({ role, prefix }: TagRoleStyle) => SHAPES[role](prefix)).join('\n')}

A tag without one of them is an ordinary tag and just as good.`,
    ...(words.length === 0 ? [] : [`What the owner wrote about his prefixes, and further prefixes of his own:\n${untrustedBlock('vault', 'Settings, Tags', fitting(words))}`]),
  ].join('\n\n');
}

function inUse({ tags, partial }: OpenTags, reaches: boolean): string {
  const title = '## Tags in use';
  if (!reaches) {
    return `${title}\n\nThis conversation reaches no folder, so none are listed. Take the ones you see in the text you have.`;
  }
  if (tags.length === 0) {
    return `${title}\n\n${partial ? 'They could not be listed yet. Search for a tag before you make a new one.' : 'None yet in the folders you may read.'}`;
  }
  const head = partial ? `The ${tags.length} most used, most used first; there may be more` : 'All of them, most used first';
  return `${title}\n\n${head}. Tags that stand only in private or closed folders, or in text from others, are left out.\n${untrustedBlock('vault', 'tags of the notes', tags.map((tag) => `#${tag}`).join(' '))}`;
}

/** The tag prefixes as they are set now. */
export type TagPrefixes = Required<Pick<TagStyles, 'prefixes' | 'roles'>>;

export interface TagsGuidePorts {
  readonly styles: () => TagPrefixes;
  readonly openTags: (asked: TagsAsked, signal: AbortSignal) => Promise<OpenTags>;
}

export function tagsGuide({ styles, openTags }: TagsGuidePorts): PluginGuide {
  return {
    id: 'tags',
    when: 'how the owner writes #tags, his prefixes for meetings, people and topics, and the tags in use',
    text: async ({ vaultIds, signal }) => {
      const { roles, prefixes: own } = styles();
      const used = await openTags({ vaultIds, prefixes: own.map(({ prefix }) => prefix) }, signal);
      return [WHAT, prefixes({ roles, prefixes: own.filter(({ prefix }) => used.prefixes.has(prefix)) }), WHERE, WHICH, inUse(used, vaultIds.length > 0)].join('\n\n');
    },
  };
}

