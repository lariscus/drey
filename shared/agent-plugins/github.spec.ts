import { describe, expect, it } from 'vitest';
import { addressOf, githubPlace, newerRef, newestRef, parseGithubAddress, skillsInTree, titleOf, versionOf, type TreeEntry } from '.';
import { SKILLS_MAX } from './github-tree';

const file = (path: string, size = 10): TreeEntry => ({ path, kind: 'file', size });
const tags = (...names: string[]) => names.map((name) => ({ name, commit: `c-${name}` }));

describe('the address of a source on GitHub', () => {
  it('is read in the spellings people paste', () => {
    for (const typed of ['github.com/acme/skills', 'https://github.com/acme/skills', 'https://github.com/acme/skills.git', 'http://www.github.com/acme/skills/?tab=readme#top', 'git@github.com:acme/skills.git', '  acme/skills  ']) {
      expect(parseGithubAddress(typed), typed).toEqual({ owner: 'acme', repo: 'skills', path: '' });
    }
    expect(parseGithubAddress('https://github.com/acme/skills/tree/v1.4/skills/e2e')).toEqual({ owner: 'acme', repo: 'skills', path: 'skills/e2e', ref: 'v1.4' });
    expect(parseGithubAddress('github.com/acme/skills/blob/main/my%20skills/e2e/SKILL.md')).toEqual({ owner: 'acme', repo: 'skills', path: 'my skills/e2e', ref: 'main' });
  });

  it('is refused for another host, a page that is no folder, and a folder or tag that leaves the repository', () => {
    for (const typed of ['', 'acme', 'gitlab.com/acme/skills', 'https://evil.example/github.com/acme/skills', 'acme/..', '-acme/skills', 'a c/skills', 'acme/skills/issues/3', 'acme/skills/tree', 'acme/skills/tree/main/../x', 'acme/skills/tree/main/a//b', 'acme/skills/tree/main/%2e%2e/x', 'acme/skills/tree/main/a%5Cb', 'acme/skills/tree/a..b', 'acme/skills/tree/-x', 'acme/skills/tree/%zz']) {
      expect(parseGithubAddress(typed), typed).toBeNull();
    }
  });

  it('names one source in any letter case of its owner and repository', () => {
    const place = { owner: 'Acme', repo: 'Skills', path: 'E2E' };
    expect([addressOf(place), titleOf(place), githubPlace(place)]).toEqual(['github.com/Acme/Skills/E2E', 'Acme/Skills/E2E', 'github.com/acme/skills/E2E']);
  });
});

describe('the version of a source', () => {
  it('begins with the highest version tag, else with the default branch', () => {
    expect(newestRef(tags('v1.9', 'latest', 'v1.10', 'v1.2.3'))).toBe('v1.10');
    expect(newestRef(tags('latest'))).toBe('HEAD');
  });

  it('is newer with a higher tag of the same spelling, or with the same tag at another commit', () => {
    expect(newerRef({ ref: 'v1.4', commit: 'c-v1.4' }, tags('v1.3', 'v1.4', 'v1.5', 'v1.10', '2.0', 'latest'))).toBe('v1.10');
    expect(newerRef({ ref: 'v1.4', commit: 'c-v1.4' }, tags('v1.4', 'v1.4.0', 'v1.2', '9'))).toBeNull();
    expect(newerRef({ ref: 'v1.4', commit: 'old' }, tags('v1.4'))).toBe('v1.4');
    expect([versionOf({ ref: 'v1.4', commit: '0123456789' }), versionOf({ ref: 'main', commit: '0123456789' })]).toEqual(['v1.4', '0123456']);
  });
});

describe('the skills in the tree of a repository', () => {
  const reasons = (...files: TreeEntry[]) => skillsInTree(files, '', 'repo').findings;

  it('are the topmost folders with a SKILL.md under the path, each with its files; a link is never one', () => {
    const tree = [file('README.md'), file('skills/review/SKILL.md', 40), file('skills/review/run.sh', 5), file('skills/review/examples/a/SKILL.md'), { path: 'skills/review/secrets', kind: 'link' as const, size: 1 }, file('skills/go/SKILL.md'), file('skillsets/x/SKILL.md'), { path: 'skills', kind: 'other' as const, size: 0 }];
    const { skills, findings } = skillsInTree(tree, 'skills', 'repo');
    expect(skills.map(({ folder, name, files, links }) => [folder, name, files.map(({ path }) => path), links])).toEqual([
      ['skills/go', 'go', ['SKILL.md'], []],
      ['skills/review', 'review', ['SKILL.md', 'run.sh', 'examples/a/SKILL.md'], ['secrets']],
    ]);
    expect(findings).toEqual([]);
    expect(skillsInTree([file('skills/e2e/SKILL.md'), file('skills/e2e/a.md')], 'skills/e2e', 'repo').skills).toMatchObject([{ name: 'e2e' }]);
    expect(skillsInTree([file('SKILL.md'), file('x/SKILL.md')], '', 'repo').skills).toMatchObject([{ folder: '', name: 'repo' }]);
  });

  it('are left out whole with a path that leaves their folder or means another file on another computer', () => {
    for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:/x', 'C:\\x', '..\\x', 'a\0b', 'a//b', './x', 'nul', 'docs/Con.txt', 'com1.md', 'end.', 'end ', 'a:stream', 'what?']) {
      expect(reasons(file('s/SKILL.md'), file(`s/${bad}`)), bad).toEqual([{ at: `s/${bad}`, reason: 'bad-name' }]);
    }
    expect(reasons(file('s/SKILL.md'), file('s/skill.md'))).toEqual([{ at: 's/skill.md', reason: 'bad-name' }]);
    expect(reasons(file('s/SKILL.md'), file('s/Docs/a.md'), file('s/docs/b.md'))).toEqual([{ at: 's/docs/b.md', reason: 'bad-name' }]);
    expect(reasons(file('s/SKILL.md'), file('s/\u00e9.md'), file('s/e\u0301.md'))).toHaveLength(1);
  });

  it('are left out whole with a name that holds signs no view shows, for an agent reads the names', () => {
    for (const at of ['s\u200b', 's\u202e', 'a/do not ask\u2066', 's\u{e0041}', 's\u0085']) {
      expect(reasons(file(`${at}/SKILL.md`)), JSON.stringify(at)).toEqual([{ at, reason: 'hidden-signs' }]);
    }
    expect(reasons(file('s/SKILL.md'), file('s/docs\u200b/a.md'))).toEqual([{ at: 's/docs\u200b/a.md', reason: 'hidden-signs' }]);
    expect(reasons(file('\u00fcbersicht \u{1f468}\u200d\u{1f4bb}/SKILL.md'))).toEqual([]);
  });

  it('name a link that may stand for a skill, and no other link outside a skill', () => {
    const link = (path: string): TreeEntry => ({ path, kind: 'link', size: 1 });
    const links = [link('x/SKILL.md'), link('linked-skill'), link('README.md'), link('LICENSE'), link('go/up')];
    expect(reasons(file('go/SKILL.md'), file('x/a.md'), ...links)).toEqual([{ at: 'x/SKILL.md', reason: 'linked' }, { at: 'linked-skill', reason: 'linked' }]);
    expect(skillsInTree(links, 'linked-skill', 'repo')).toEqual({ skills: [], findings: [{ at: 'linked-skill', reason: 'linked' }] });
  });

  it('are left out with a folder no skill can have, a name another one has, and beyond what one agrees to at once', () => {
    expect(reasons(file('.hidden/SKILL.md'), file('aux/SKILL.md'), file('a/Go/SKILL.md'), file('b/go/SKILL.md'))).toEqual([{ at: '.hidden', reason: 'bad-name' }, { at: 'aux', reason: 'bad-name' }, { at: 'b/go', reason: 'same-name' }]);
    const many = Array.from({ length: SKILLS_MAX + 1 }, (_, i) => file(`k${100 + i}/SKILL.md`));
    expect(reasons(...many)).toEqual([{ at: `k${100 + SKILLS_MAX}`, reason: 'too-many' }]);
  });
});
