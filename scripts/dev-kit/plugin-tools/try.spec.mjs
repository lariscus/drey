import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { preparePlaces, tryEnvironment, tryPlugin } from './try.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'try-spec-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('trying a plugin', () => {
  it("hands Drey a home of its own and nothing that leads to the user's", () => {
    const from = { PATH: 'p', USERPROFILE: 'C:/me', AppData: 'C:/me/roaming', DREY_LIVE_HOME: 'x', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: 'c' };
    const env = tryEnvironment(from, path.join(root, 'home'), 'dist');
    expect(env.PATH).toBe('p');
    expect(env.USERPROFILE).toBe(path.join(root, 'home'));
    expect(env.APPDATA.startsWith(root)).toBe(true);
    expect(env.DREY_EXTRA_PLUGIN_DIR).toBe('dist');
    expect(Object.keys(env).filter((name) => /LIVE|ANTHROPIC|CLAUDE|^AppData$/.test(name))).toEqual([]);
  });

  it("copies the project's notes into a new vault, opens the first and asks for no update", () => {
    const project = path.join(root, 'project');
    mkdirSync(path.join(project, 'try'), { recursive: true });
    for (const name of ['b.md', 'a.md']) writeFileSync(path.join(project, 'try', name), name);
    const places = preparePlaces(path.join(root, 'one'), project);
    expect(readFileSync(places.note, 'utf8')).toBe('a.md');
    expect(places.note.startsWith(path.join(root, 'one'))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(places.userData, 'app-config.json'), 'utf8')).updates.checkOnStartup).toBe(false);
    expect(existsSync(preparePlaces(path.join(root, 'two'), path.join(root, 'bare')).note)).toBe(true);
  });

  it('says what is missing before it makes anything', async () => {
    await expect(tryPlugin(root, ['dist'])).rejects.toThrow('npm run use:drey');
    await expect(tryPlugin(root, [])).rejects.toThrow('such as dist');
  });
});
