import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { launchEnvironment, type LaunchPlaces } from './launch-env';

const PLACES: LaunchPlaces = { home: 'H:/home', gitCeiling: 'R:/repo', shellRecord: 'T:/shells/1.jsonl', extraPluginDir: null };

describe('the environment of a launch', () => {
  it('runs in the home it was given and takes out what would start another program or the dev window', () => {
    const env = launchEnvironment({ USERPROFILE: 'C:/me', ELECTRON_RUN_AS_NODE: '1', DREY_RENDERER_URL: 'http://localhost:4200', DREY_LIVE_HOME: 'L:/live' }, PLACES, {});
    expect(env).toMatchObject({ USERPROFILE: 'H:/home', HOME: 'H:/home', DREY_RENDERER_URL: '', DREY_SERVICE_TRAY: 'off', DREY_SERVICE_REVIVAL: 'off' });
    expect(Object.keys(env)).not.toEqual(expect.arrayContaining(['ELECTRON_RUN_AS_NODE']));
    expect(Object.keys(env)).not.toEqual(expect.arrayContaining(['DREY_LIVE_HOME']));
  });

  it('keeps a git ceiling that is set and adds its own', () => {
    expect(launchEnvironment({}, PLACES, {})['GIT_CEILING_DIRECTORIES']).toBe('R:/repo');
    expect(launchEnvironment({ GIT_CEILING_DIRECTORIES: 'X:/a' }, PLACES, {})['GIT_CEILING_DIRECTORIES']).toBe(`X:/a${path.delimiter}R:/repo`);
  });

  it('names the plugin folder only when there is one', () => {
    expect('DREY_EXTRA_PLUGIN_DIR' in launchEnvironment({}, PLACES, {})).toBe(false);
    expect(launchEnvironment({}, { ...PLACES, extraPluginDir: 'P:/plugins' }, {})['DREY_EXTRA_PLUGIN_DIR']).toBe('P:/plugins');
  });

  it("puts the caller's own variables on top, and takes one out for null", () => {
    const env = launchEnvironment({ MY_SERVICE: 'live', KEPT: 'yes' }, PLACES, { MY_SERVICE: null, DREY_SERVICE_TRAY: 'on' });
    expect('MY_SERVICE' in env).toBe(false);
    expect(env).toMatchObject({ KEPT: 'yes', DREY_SERVICE_TRAY: 'on' });
  });
});
