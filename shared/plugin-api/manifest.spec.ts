import { PLUGIN_ID_PATTERN, pluginEnabled, validateManifest } from './manifest';

describe('validateManifest', () => {
  const valid = {
    id: 'meeting',
    name: 'Meeting import',
    version: '1.0.0',
    apiVersion: 1,
  };

  it('accepts a minimal manifest and fills only the present optionals', () => {
    const result = validateManifest(valid);
    expect('manifest' in result).toBe(true);
    if ('manifest' in result) {
      expect(result.manifest).toEqual(valid);
    }
  });

  it('accepts every optional field', () => {
    const result = validateManifest({
      ...valid,
      description: 'd',
      author: 'a',
      main: 'main/index.js',
      renderer: 'renderer/index.js',
      css: ['renderer/style.css'],
      manual: 'manual/manual.md',
      licenses: ['LICENSE'],
      requires: { sdk: '1.208', drey: '0.9.1' },
      textAreas: ['concept', 'board.send_back'],
      build: { commit: 'bdc71a31e+', date: '2026-12-23T08:52:38.000Z' },
    });
    expect(result).toMatchObject({ manifest: { manual: 'manual/manual.md', licenses: ['LICENSE'], build: { commit: 'bdc71a31e+', date: '2026-12-23T08:52:38.000Z' } } });
  });

  it('refuses a build that names no commit or no date', () => {
    for (const build of [null, 'bdc71a31e', {}, { commit: 'main', date: '2026-12-23' }, { commit: 'bdc71a31e', date: 'today' }]) {
      expect(validateManifest({ ...valid, build })).toEqual({ errors: [expect.stringContaining('"build" must name a "commit" and its "date" when present')] });
    }
  });

  it('rejects a non-object', () => {
    expect(validateManifest(null)).toEqual({ errors: ['manifest must be a JSON object'] });
    expect(validateManifest([valid])).toEqual({ errors: ['manifest must be a JSON object'] });
    expect(validateManifest('x')).toEqual({ errors: ['manifest must be a JSON object'] });
  });

  it('rejects ids that are not folder-safe', () => {
    for (const id of ['Meeting', 'a b', '', 'x'.repeat(65), '../escape', 'a/b']) {
      const result = validateManifest({ ...valid, id });
      expect('errors' in result && result.errors.some((e) => e.includes('"id"'))).toBe(true);
    }
    expect(validateManifest({ ...valid, id: 'a1-b' })).toMatchObject({ manifest: { id: 'a1-b' } });
  });

  it("review of D-312: refuses the id of the base's own conversation host", () => {
    expect(validateManifest({ ...valid, id: 'conversation' })).toEqual({ errors: [expect.stringContaining('"id" "conversation" is the base\'s own and taken by no plugin')] });
  });

  it('reports every problem at once, not just the first', () => {
    const result = validateManifest({ id: 'Bad Id', apiVersion: 0 });
    expect('errors' in result).toBe(true);
    if ('errors' in result) {
      expect(result.errors.length).toBeGreaterThanOrEqual(3); // id, name, version, apiVersion
    }
  });

  it('rejects a non-positive or fractional apiVersion', () => {
    expect('errors' in validateManifest({ ...valid, apiVersion: 1.5 })).toBe(true);
    expect('errors' in validateManifest({ ...valid, apiVersion: 0 })).toBe(true);
    expect('errors' in validateManifest({ ...valid, apiVersion: -1 })).toBe(true);
    expect('errors' in validateManifest({ ...valid, apiVersion: '1' })).toBe(true);
    expect('errors' in validateManifest({ ...valid, apiVersion: 1 })).toBe(false);
  });

  it('rejects empty entry points and css entries', () => {
    const result = validateManifest({ ...valid, renderer: '  ', css: ['ok.css', ''] });
    expect('errors' in result).toBe(true);
    if ('errors' in result) {
      expect(result.errors.some((e) => e.includes('"renderer"'))).toBe(true);
      expect(result.errors.some((e) => e.includes('"css"'))).toBe(true);
    }
  });

  it('accepts the permissions of an old manifest and drops them, whatever they are', () => {
    expect(validateManifest({ ...valid, permissions: ['documents', 'root'] })).toEqual({ manifest: valid });
    expect(validateManifest({ ...valid, permissions: 'all' })).toEqual({ manifest: valid });
  });

  it('takes the major from the lowest SDK version it names (SDK 1.208)', () => {
    const { apiVersion, ...rest } = valid;
    const requires = { sdk: '2.13', drey: '0.9' };
    expect(validateManifest({ ...rest, requires })).toEqual({ manifest: { ...rest, apiVersion: 2, requires } });
    expect(validateManifest({ ...valid, requires: { sdk: `${apiVersion}.4` } })).toMatchObject({ manifest: { apiVersion } });
    expect(validateManifest({ ...valid, requires })).toEqual({ errors: ['"apiVersion" 1 and "requires.sdk" "2.13" name different majors: leave "apiVersion" out'] });
    expect(validateManifest(rest)).toEqual({ errors: [expect.stringMatching(/^"apiVersion" must be a positive integer such as 1.*got undefined/)] });
  });

  it('refuses versions it could misread', () => {
    const rest = { id: valid.id, name: valid.name, version: valid.version };
    for (const sdk of [undefined, 1.2, '1', '1.2.3', '>=1.2', '0.4', '']) {
      const result = validateManifest({ ...rest, requires: { sdk } });
      expect('errors' in result && result.errors).toEqual([expect.stringContaining('"requires.sdk"')]);
    }
    for (const drey of [0.9, '1', '>=0.9', '']) {
      const result = validateManifest({ ...rest, requires: { sdk: '1.2', drey } });
      expect('errors' in result && result.errors).toEqual([expect.stringContaining('"requires.drey"')]);
    }
    expect('errors' in validateManifest({ ...rest, requires: null })).toBe(true);
  });

  it('refuses a text area that is no beginning of a key', () => {
    for (const textAreas of ['concept', ['concept.'], [''], ['Concept'], ['a..b'], [3]]) {
      expect(validateManifest({ ...valid, textAreas })).toEqual({ errors: [expect.stringContaining('"textAreas"')] });
    }
  });

  it('has an id pattern that excludes path separators and dot-segment escapes', () => {
    expect(PLUGIN_ID_PATTERN.test('..')).toBe(false);
    expect(PLUGIN_ID_PATTERN.test('a..b')).toBe(false); // no dots at all — no dot-segment games
    expect(PLUGIN_ID_PATTERN.test('a/b')).toBe(false);
    expect(PLUGIN_ID_PATTERN.test('a\\b')).toBe(false);
    expect(PLUGIN_ID_PATTERN.test('meeting')).toBe(true);
  });
});

describe('defaultEnabled (SDK 1.102, req-601c)', () => {
  const base = { id: 'terminal', name: 'Terminal', version: '1', apiVersion: 1 };

  it('takes a boolean and refuses anything else', () => {
    const ok = validateManifest({ ...base, defaultEnabled: false });
    expect('manifest' in ok && ok.manifest.defaultEnabled).toBe(false);
    expect(validateManifest({ ...base, defaultEnabled: 'no' })).toEqual({ errors: [expect.stringContaining('"defaultEnabled" must be a boolean')] });
  });

  it('runs a plugin off by default only when the owner switched it on, and disabled wins', () => {
    const off = { id: 'terminal', defaultEnabled: false };
    expect(pluginEnabled(off, { disabled: [], enabled: [] })).toBe(false);
    expect(pluginEnabled(off, { disabled: [], enabled: ['terminal'] })).toBe(true);
    expect(pluginEnabled(off, { disabled: ['terminal'], enabled: ['terminal'] })).toBe(false);
    expect(pluginEnabled({ id: 'tags' }, { disabled: [], enabled: [] })).toBe(true);
  });
});
