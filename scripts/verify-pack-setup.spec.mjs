import { describe, expect, it } from 'vitest';
import { normalizeAppConfig } from '../shared/app-config';
import { packAppConfig, packEnv } from './verify-pack-setup.mjs';

describe('verify:pack contacts nothing', () => {
  it('switches the update check off in a way the app takes', () => {
    expect(normalizeAppConfig(packAppConfig()).updates.checkOnStartup).toBe(false);
  });

  it('gives the app no Drey Service and a home inside its own user data', () => {
    const env = packEnv({ USERPROFILE: '/owner', HOME: '/owner', ELECTRON_RUN_AS_NODE: '1', PATH: '/bin' }, '/tmp/data');
    expect(env.DREY_SERVICE).toBe('off');
    expect(env.USERPROFILE).toBe(env.HOME);
    expect(env.HOME.replace(/\\/g, '/')).toBe('/tmp/data/home');
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(env.PATH).toBe('/bin');
  });
});
