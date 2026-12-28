import { describe, expect, it } from 'vitest';
import { keepOwnComputerDirect } from './own-computer-direct';

const PROXY = { NODE_USE_ENV_PROXY: '1', HTTP_PROXY: 'http://proxy.test:8080' };

function after(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  keepOwnComputerDirect(env);
  return env;
}

describe('a request to a server of Drey on this computer', () => {
  it('passes by a proxy the environment names, and what he excepts himself stays', () => {
    expect(after({ ...PROXY })).toMatchObject({ NO_PROXY: '127.0.0.1,localhost,::1,[::1]' });
    expect(after({ http_proxy: 'http://proxy.test:8080', no_proxy: '.lan, localhost' })).toMatchObject({ no_proxy: '.lan,localhost,127.0.0.1,::1,[::1]', NO_PROXY: '.lan,localhost,127.0.0.1,::1,[::1]' });
  });

  it('changes nothing where no proxy is named, or where none is used at all', () => {
    expect(after({ NO_PROXY: '.lan' })).toEqual({ NO_PROXY: '.lan' });
    expect(after({ ...PROXY, NO_PROXY: '*' })).toEqual({ ...PROXY, NO_PROXY: '*' });
  });

  it('counts a star only where it stands alone, as `fetch` does', () => {
    expect(after({ ...PROXY, NO_PROXY: '*,.lan' })['NO_PROXY']).toBe('*,.lan,127.0.0.1,localhost,::1,[::1]');
  });

  it('says it once', () => {
    const env = after({ ...PROXY });
    expect(after({ ...env })).toEqual(env);
  });
});
