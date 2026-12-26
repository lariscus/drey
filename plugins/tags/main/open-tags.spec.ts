import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MainPluginContext, SectionSearchProvider } from '../../../shared/plugin-api';
import { normalizeTagRoles } from '../../../shared/tag-roles';
import type { TagPrefixStyle } from '../../../shared/tag-style';
import { openTags, type OpenTagsPorts } from './open-tags';
import { tagsGuide } from './tags-guide';

/** What the guide of the tags holds when the folders cannot be looked through as a whole (ADR-0175). */
type Judge = NonNullable<MainPluginContext['vault']['judgeRead']>;
const OPEN: Judge = async () => ({ closed: null, private: false });
const never = (): Promise<never> => new Promise(() => undefined);

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => void vi.useRealTimers());

/** The guide as it stands when its search has had the time it may take. */
async function reading({ judge = OPEN, listed = ['v1'], own = [], whenIndexed = async () => [], tags = { 'a.md': ['harbour'], 'b.md': ['quay/north', 'harbour'] } }: {
  readonly judge?: Judge;
  readonly listed?: readonly string[];
  readonly own?: readonly TagPrefixStyle[];
  readonly whenIndexed?: () => Promise<string[]>;
  readonly tags?: Readonly<Record<string, readonly string[]>>;
}): Promise<string> {
  const ports = {
    provider: () => ({ whenIndexed, tagsByNote: () => new Map(Object.entries(tags)) }) as unknown as SectionSearchProvider,
    vault: { listVaults: async () => listed.map((id) => ({ id })), access: async () => undefined, judgeRead: judge },
  } as unknown as OpenTagsPorts;
  const guide = tagsGuide({ styles: () => ({ roles: normalizeTagRoles(undefined), prefixes: [...own] }), openTags: (asked, signal) => openTags(ports, asked, signal) });
  const text = Promise.resolve(guide.text({ vaultIds: ['v1'], signal: new AbortController().signal }));
  await vi.advanceTimersByTimeAsync(3_000);
  return text;
}
const row = (prefix: string, description?: string): TagPrefixStyle => ({ prefix, color: '#aa0000', ...(description === undefined ? {} : { description }) });

describe('the tags in use', () => {
  it('may be incomplete when a folder of the turn is no longer listed, never "none yet"', async () => {
    const text = await reading({ listed: ['another'] });
    expect(text).toContain('They could not be listed yet.');
    expect(text).not.toContain('None yet');
  });

  it('are the ones found when the time runs out, the form and the prefixes of the roles with them', async () => {
    // The disk answers for one note, and then not any more.
    const text = await reading({ judge: (path) => (path === 'a.md' ? OPEN(path, { mayReadPrivate: false }) : never()) });
    expect(text).toContain('- Meeting: #m/<meeting>');
    expect(text).toMatch(/The 1 most used, most used first; there may be more\.[\s\S]*\n#harbour\n/);
    expect(text).not.toContain('quay');
  });

  it('leave out a further prefix that was not checked in time', async () => {
    const own = [row('harbour', 'Ships'), row('quay')];
    expect(await reading({ own })).toContain('#harbour: Ships\n#quay, without a description\n');
    const late = await reading({ own, judge: never });
    expect(late).not.toMatch(/quay|Ships/);
    expect(late).toContain('They could not be listed yet.');
    // An index that is not through costs its own wait, and what it has is judged all the same.
    expect(await reading({ own, whenIndexed: never })).toMatch(/#harbour: Ships[\s\S]*there may be more/);
  });

  it('fit into one reading with any number of described prefixes, the rules and every block whole', async () => {
    const names = Array.from({ length: 80 }, (_, at) => `prefix-${at}-${'x'.repeat(40)}`);
    const text = await reading({ own: names.map((name) => row(name, 'd'.repeat(200))), tags: Object.fromEntries(names.map((name) => [`${name}.md`, [name]])) });
    expect(text.length).toBeLessThan(12_000);
    expect(text).toContain('(there are more than fit here)\n</untrusted>');
    expect(text).toContain('## Which tag');
    expect(text.trimEnd().endsWith('</untrusted>')).toBe(true);
  });
});
