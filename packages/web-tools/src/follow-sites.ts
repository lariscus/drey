/** A request of the web tools: every address it is led to is asked for before anything is fetched from it, and it connects to the address that was checked. */
import type { SiteRefusal } from '../../../shared/plugin-api/web-tabs';
import { fetchBound } from './bound-fetch';
import type { SiteGate } from './site-gate';

/** At most this many redirects are followed. */
const MAX_REDIRECTS = 5;

/** One hop's answer: the next URL to follow, an error text, or `null` when it is no redirect. */
function nextHop(response: Response, current: URL, origin: URL, redirects: number): URL | string | null {
  const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
  if (location === null) {
    return null;
  }
  if (redirects >= MAX_REDIRECTS) {
    return `Error: too many redirects from ${origin.href}.`;
  }
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    return `Error: ${current.href} redirected to an invalid URL.`;
  }
  return next.protocol === 'http:' || next.protocol === 'https:' ? next : `Error: the redirect to ${location} is not an http(s) URL, so nothing was fetched.`;
}

export interface FollowRun {
  readonly deadline: AbortSignal;
  readonly fetchFn: typeof fetch;
  readonly sites: SiteGate;
  readonly accept: string;
}

/** What answered at the end, and where; or an `Error:` text, with the reason where the decision about sites kept a hop closed. */
export type Followed = { readonly response: Response; readonly at: URL } | { readonly error: string; readonly refusal?: SiteRefusal };

export async function followSites(url: URL, { deadline, fetchFn, sites, accept }: FollowRun): Promise<Followed> {
  let at = url;
  for (let redirects = 0; ; redirects++) {
    const ruling = await sites.check(at.href);
    if ('refused' in ruling) {
      return { error: `Error: ${ruling.refused}`, refusal: ruling };
    }
    const response = await fetchBound(fetchFn, ruling.pass, { redirect: 'manual', headers: { Accept: accept, 'User-Agent': 'Drey' }, signal: deadline });
    const hop = nextHop(response, at, url, redirects);
    if (hop === null) {
      return { response, at };
    }
    if (typeof hop === 'string') {
      return { error: hop };
    }
    at = hop;
  }
}
