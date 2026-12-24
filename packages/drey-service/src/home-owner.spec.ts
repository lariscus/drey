import { describe, expect, it } from 'vitest';
import { HOME_OWNER_KEY, homeGrants, type HomeClaim } from './home-owner';

const old = { id: 'old', homeKeys: ['folder', 'remote.port'] };
const eager = { id: 'eager', homeKeys: [] };

const grants = (config: Readonly<Record<string, unknown>>, claims: readonly HomeClaim[]) => homeGrants(config, claims, 'config.json in its folder');

describe('who has the home of the service', () => {
  it('the part the home remembers, whoever asks first', () => {
    const { owner, refused } = grants({ [HOME_OWNER_KEY]: 'old' }, [eager, old]);
    expect(owner).toBe('old');
    expect([...refused]).toEqual([['eager', '"eager" cannot have the home of Drey Service: it belongs to the part "old"']]);
  });

  it('nobody else while that part is not there', () => {
    expect(grants({ [HOME_OWNER_KEY]: 'old' }, [eager])).toMatchObject({ owner: null, refused: new Map([['eager', expect.stringContaining('"old"')]]) });
  });

  it('without a note: the one that knows the settings that lie there, not the first', () => {
    expect(grants({ 'remote.port': 7, 'service.enabled': true }, [eager, old])).toMatchObject({ owner: 'old' });
    const { owner, refused } = grants({ 'remote.port': 7 }, [eager]);
    expect([owner, refused.get('eager')]).toEqual([null, '"eager" cannot have the home of Drey Service: settings of another part lie there. If they are its own, end Drey Service and add "service.homeOwner": "eager" to config.json in its folder']);
  });

  it('a key that ends with a dot stands for all that begin so', () => {
    expect(grants({ 'limits.night': 7 }, [eager, { id: 'old', homeKeys: ['limits.'] }]).owner).toBe('old');
    expect(grants({ limitsNight: 7 }, [{ id: 'old', homeKeys: ['limits.'] }]).owner).toBeNull();
  });

  it('two that know them: nobody, for none can be told from the other', () => {
    expect(grants({ folder: 'x' }, [old, { id: 'copy', homeKeys: ['folder'] }])).toMatchObject({ owner: null, refused: { size: 2 } });
  });

  it('a home without settings but the shell\'s and those with a prefix: the first', () => {
    expect(grants({ 'service.enabled': true, 'part.notes.folder': 'x' }, [eager, old])).toMatchObject({ owner: 'eager', refused: { size: 1 } });
    expect(grants({}, [])).toEqual({ owner: null, refused: new Map() });
  });
});
