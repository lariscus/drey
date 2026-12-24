import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TAG_ROLES,
  TAG_PREFIX_DESCRIPTION_MAX,
  normalizePrefixDescription,
  normalizeRolePrefix,
  normalizeTagRoles,
  resolveTagRole,
} from './tag-roles';
import { TAG_AUTO_PALETTE, resolveTagStyle } from './tag-style';

const roles = DEFAULT_TAG_ROLES;

describe('resolveTagRole (req-595)', () => {
  it('reads a meeting with any text after the prefix', () => {
    expect(resolveTagRole('m/weekly-sync', roles)).toEqual({ role: 'meeting', meeting: 'weekly-sync' });
    expect(resolveTagRole('m/board/2026', roles)).toEqual({ role: 'meeting', meeting: 'board/2026' });
    expect(resolveTagRole('m', roles)).toEqual({ role: 'meeting', meeting: null });
  });

  it('reads an internal person, a person at a company and the bare role', () => {
    expect(resolveTagRole('p/lukas', roles)).toEqual({ role: 'person', name: 'lukas', company: null, internal: true });
    expect(resolveTagRole('p/acme/jana-weber', roles)).toEqual({
      role: 'person',
      name: 'jana-weber',
      company: 'acme',
      internal: false,
    });
    expect(resolveTagRole('p', roles)).toEqual({ role: 'person', name: null, company: null, internal: false });
  });

  it('reads a #p tag deeper than company/name as no role at all', () => {
    expect(resolveTagRole('p/acme/sales/jana', roles)).toBeNull();
  });

  it('reads a nested topic whole', () => {
    expect(resolveTagRole('t/drey/plugins', roles)).toEqual({ role: 'topic', topic: 'drey/plugins' });
  });

  it('matches the first segment whole, never a string start', () => {
    expect(resolveTagRole('pm/x', roles)).toBeNull();
    expect(resolveTagRole('proj/x', roles)).toBeNull();
  });

  it('follows a renamed prefix and drops the old one', () => {
    const renamed = normalizeTagRoles([{ role: 'person', prefix: 'person', color: '#9a6a9e' }]);
    expect(resolveTagRole('person/lukas', renamed)).toMatchObject({ role: 'person', name: 'lukas' });
    expect(resolveTagRole('p/lukas', renamed)).toBeNull();
  });
});

describe('normalizeRolePrefix', () => {
  it('takes one segment, lower-cased, without # or trailing /', () => {
    expect(normalizeRolePrefix(' #Person/ ')).toBe('person');
  });

  it('refuses nesting, task, an empty or a non-tag value', () => {
    expect(normalizeRolePrefix('p/acme')).toBeNull();
    expect(normalizeRolePrefix('task')).toBeNull();
    expect(normalizeRolePrefix('')).toBeNull();
    expect(normalizeRolePrefix('9p')).toBeNull();
  });
});

describe('normalizePrefixDescription', () => {
  it('keeps one trimmed line and drops an empty one', () => {
    expect(normalizePrefixDescription('  Customer\n projects ')).toBe('Customer projects');
    expect(normalizePrefixDescription('   ')).toBeUndefined();
    expect(normalizePrefixDescription(42)).toBeUndefined();
    expect(normalizePrefixDescription('x'.repeat(500))).toHaveLength(TAG_PREFIX_DESCRIPTION_MAX);
  });
});

describe('normalizeTagRoles', () => {
  it('gives the defaults m, p, t when nothing is stored', () => {
    expect(normalizeTagRoles(undefined)).toEqual(DEFAULT_TAG_ROLES);
  });

  it('keeps a stored prefix, colour and description per role', () => {
    const out = normalizeTagRoles([{ role: 'meeting', prefix: 'mtg', color: '#4F9A90', description: ' Calls ' }]);
    expect(out[0]).toEqual({ role: 'meeting', prefix: 'mtg', color: '#4f9a90', description: 'Calls' });
    expect(out[1]).toEqual(DEFAULT_TAG_ROLES[1]);
  });

  it('falls back to the default for an invalid prefix or colour', () => {
    const out = normalizeTagRoles([{ role: 'topic', prefix: 'a/b', color: 'red' }]);
    expect(out[2]).toEqual(DEFAULT_TAG_ROLES[2]);
  });

  it('resets every prefix when two roles collide', () => {
    const out = normalizeTagRoles([
      { role: 'meeting', prefix: 'x', color: '#c98a3c' },
      { role: 'person', prefix: 'x', color: '#9a6a9e' },
    ]);
    expect(out.map((r) => r.prefix)).toEqual(['m', 'p', 't']);
  });
});

describe('resolveTagStyle with roles', () => {
  const person = '#9a6a9e';

  it('colours a well-formed role tag in the role colour, with its description', () => {
    const described = normalizeTagRoles([{ role: 'person', prefix: 'p', color: person, description: 'People' }]);
    expect(resolveTagStyle('p/acme/jana', [], described)).toEqual({
      color: person,
      origin: 'configured',
      description: 'People',
    });
  });

  it('ignores a free row that holds a role prefix', () => {
    expect(resolveTagStyle('p/lukas', [{ prefix: 'p', color: '#ff0000' }], roles).color).toBe(person);
  });

  it('lets a longer free prefix under a role win', () => {
    expect(resolveTagStyle('p/acme/jana', [{ prefix: 'p/acme', color: '#00ff00' }], roles).color).toBe('#00ff00');
  });

  it('never gives a too-deep #p tag the Person colour', () => {
    const style = resolveTagStyle('p/acme/sales/jana', [], roles);
    expect(style.origin).toBe('auto');
    expect(TAG_AUTO_PALETTE).toContain(style.color);
    expect(resolveTagStyle('p/acme/sales/jana', [{ prefix: 'p/acme/sales', color: '#0000ff' }], roles).color).toBe(
      '#0000ff',
    );
  });
});
