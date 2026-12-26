/** Whether a page only goes on with the owner: a check, a sign-in, a refusal. Nobody recognises all of them. */
import type { WebTabNeedKind } from '../../../../shared/plugin-api/web-tabs.js';

/** What is known of a loaded page. */
export interface PageFacts {
  /** The server's answer to the page itself. */
  readonly status: number;
  /** The addresses of the frames in it. */
  readonly frames: readonly string[];
  readonly text: number;
  readonly password: boolean;
}

/** A page with more text than this can be read, whatever else it asks for: many carry a small sign-in or a quiet check. */
const LITTLE = 1000;

/** Providers of checks whether a person is there, by the address of their frame. */
const CHECKS: readonly RegExp[] = [
  /^https:\/\/challenges\.cloudflare\.com\//,
  /^https:\/\/([\w-]+\.)*hcaptcha\.com\//,
  /^https:\/\/www\.(google\.com|recaptcha\.net)\/recaptcha\//,
  /^https:\/\/([\w-]+\.)*captcha-delivery\.com\//,
  /^https:\/\/([\w-]+\.)*(arkoselabs|funcaptcha)\.com\//,
  /^https:\/\/([\w-]+\.)*awswaf\.com\//,
];

/** The site does not hand the page to whoever asks like this. 401 asks for a sign-in. */
const REFUSED = new Set([403, 429]);

export function needOf({ status, frames, text, password }: PageFacts): Exclude<WebTabNeedKind, 'taken' | 'asked'> | null {
  if (text < LITTLE && frames.some((address) => CHECKS.some((check) => check.test(address)))) {
    return 'check';
  }
  if ((password && text < LITTLE) || status === 401) {
    return 'sign-in';
  }
  return REFUSED.has(status) ? 'refused' : null;
}
