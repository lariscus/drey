/** The bytes of a picture of the web, under the rules of `web_fetch`. What they are is for the one to say who decodes them. */
import { followSites } from './follow-sites';
import type { SiteGate } from './site-gate';
import { FETCH_TIMEOUT_MS } from './web-fetch';
import { wholeBody } from './whole-body';

const PICTURE_FETCH_MAX = 25 * 1024 * 1024;

export async function fetchPicture(address: string, sites: SiteGate, signal?: AbortSignal, fetchFn: typeof fetch = fetch): Promise<Uint8Array | { readonly error: string }> {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  try {
    const followed = await followSites(new URL(address), { deadline: signal === undefined ? timeout : AbortSignal.any([signal, timeout]), fetchFn, sites, accept: 'image/png,image/jpeg,image/webp,image/gif' });
    if ('error' in followed) {
      return followed;
    }
    const { response, at } = followed;
    if (!response.ok) {
      return { error: `Error: ${at.href} answered ${response.status} ${response.statusText}`.trim() };
    }
    return (await wholeBody(response, PICTURE_FETCH_MAX)) ?? { error: `Error: ${at.href} is larger than ${PICTURE_FETCH_MAX / 1024 / 1024} MB and is not opened.` };
  } catch (error) {
    if (signal?.aborted === true) {
      throw error;
    }
    return { error: `Error: could not fetch ${address}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
