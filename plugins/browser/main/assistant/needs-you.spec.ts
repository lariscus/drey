import { describe, expect, it } from 'vitest';
import { needOf } from './needs-you';

const PAGE = { status: 200, frames: ['https://ferries.example/'], text: 5000, password: false };

describe('needOf', () => {
  it('lets a page be read that shows its text', () => {
    expect(needOf(PAGE)).toBeNull();
    expect(needOf({ ...PAGE, text: 0 })).toBeNull();
  });

  it.each(['https://challenges.cloudflare.com/turnstile/v0/x', 'https://newassets.hcaptcha.com/captcha/v1/x', 'https://www.google.com/recaptcha/api2/bframe', 'https://geo.captcha-delivery.com/captcha/'])(
    'knows a check by its frame: %s',
    (frame) => {
      expect(needOf({ ...PAGE, status: 403, text: 40, frames: [...PAGE.frames, frame] })).toBe('check');
      expect(needOf({ ...PAGE, frames: [...PAGE.frames, frame] })).toBeNull();
    },
  );

  it('takes no address for a provider that only looks like one', () => {
    for (const frame of ['https://challenges.cloudflare.com.ferries.example/', 'http://challenges.cloudflare.com/', 'https://nothcaptcha.com/', 'https://www.google.com/maps']) {
      expect(needOf({ ...PAGE, text: 40, frames: [frame] })).toBeNull();
    }
  });

  it('knows a sign-in, but not the small one beside a whole page', () => {
    expect(needOf({ ...PAGE, text: 120, password: true })).toBe('sign-in');
    expect(needOf({ ...PAGE, password: true })).toBeNull();
    expect(needOf({ ...PAGE, text: 120, status: 401, password: true })).toBe('sign-in');
  });

  it('promises no sign-in where the site wants a window of the browser for it, which Drey does not have', () => {
    expect(needOf({ ...PAGE, text: 12, status: 401 })).toBe('refused');
  });

  it('knows a refusal by the server', () => {
    expect([403, 429, 404, 500].map((status) => needOf({ ...PAGE, status }))).toEqual(['refused', 'refused', null, null]);
  });
});
