import { describe, expect, it, vi } from 'vitest';
import { UsedSites } from './used-sites';

/** Where the owner did something himself in the Assistant's tabs, and may be signed in. */

const cookies: Record<string, { domain: string; hostOnly: boolean }[]> = {
  'www.ferries.example': [{ domain: '.ferries.example', hostOnly: false }],
  'tickets.wharf.example': [{ domain: 'tickets.wharf.example', hostOnly: true }],
};
function sites(stored: unknown = undefined) {
  const kept = { value: stored };
  const store = { get: vi.fn(async () => kept.value), set: vi.fn(async (value: readonly string[]) => void (kept.value = value)) };
  const made = () => new UsedSites(store, async (url) => cookies[new URL(url).hostname] ?? []);
  return { kept, store, made, sites: made() };
}

describe('UsedSites', () => {
  it('asks nothing about a site he never used there', async () => {
    expect(await sites().sites.mustAsk('a', 'https://ferries.example/')).toBe(false);
  });

  it('asks once per chat, also after a restart, and not in the chat in which he did it at a card', async () => {
    const at = sites();
    await at.sites.used('https://ferries.example/login?token=abc', 'a');
    expect(at.kept.value).toEqual(['ferries.example']);
    expect(await at.sites.mustAsk('a', 'https://ferries.example/fares')).toBe(false);
    expect(await at.sites.mustAsk('b', 'https://ferries.example/fares')).toBe(true);
    await at.sites.allow('b', 'https://ferries.example/fares');
    expect(await at.sites.mustAsk('b', 'http://ferries.example:8080/')).toBe(false);
    expect(await at.made().mustAsk('a', 'https://ferries.example/')).toBe(true);
  });

  it('knows the other names a sign-in holds for by the cookies the site would get', async () => {
    const at = sites(['login.ferries.example', 'wharf.example']);
    expect(await at.sites.mustAsk('a', 'https://www.ferries.example/')).toBe(true);
    expect(await at.sites.mustAsk('a', 'https://tickets.wharf.example/')).toBe(false);
    expect(await at.sites.mustAsk('a', 'https://otherferries.example/')).toBe(false);
  });

  it('counts what he typed, without letting any chat use it', async () => {
    const at = sites();
    await at.sites.used('https://ferries.example/', null);
    expect(await at.sites.mustAsk('a', 'https://ferries.example/')).toBe(true);
    await at.sites.used('about:blank', null);
    expect(at.kept.value).toEqual(['ferries.example']);
  });

  it('asks about every site when it cannot know', async () => {
    const at = sites();
    at.store.get.mockRejectedValue(new Error('unreadable'));
    expect(await at.made().mustAsk('a', 'https://ferries.example/')).toBe(true);
    const blind = new UsedSites({ get: async () => ['login.ferries.example'], set: async () => undefined }, () => Promise.reject(new Error('closed')));
    expect(await blind.mustAsk('a', 'https://www.ferries.example/')).toBe(true);
  });

  it('forgets all with Clear', async () => {
    const at = sites(['ferries.example']);
    await at.sites.clear();
    expect(at.kept.value).toEqual([]);
    expect(await at.sites.mustAsk('a', 'https://ferries.example/')).toBe(false);
  });
});
