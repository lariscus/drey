import { EventEmitter } from 'node:events';
import type { Certificate, WebContents } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CertificateQuestion } from '../shared/certificate.js';

/** Invented certificates; the store of the computer is never asked. */
const { app } = vi.hoisted(() => ({ app: { listener: null as ((...args: unknown[]) => void) | null, on: (_event: string, one: (...args: unknown[]) => void) => (app.listener = one) } }));
vi.mock('electron', () => ({ app }));
const { ClientCertificates, siteAsking } = await import('./client-certificates.js');

const certificate = (subjectName: string): Certificate => ({ subjectName, issuerName: 'Test Office', fingerprint: `sha256/${subjectName}`, validExpiry: 1_800_000_000, serialNumber: '77', data: 'PEM' }) as Certificate;
const [ROBIN, WORK] = [certificate('Robin Keller'), certificate('Robin at work')];
let shown: (CertificateQuestion | null)[];
let certificates: InstanceType<typeof ClientCertificates>;
let own: WebContents;

/** What the site is sent: nothing yet, none, or the name. */
function request(page: WebContents | null, url = 'tax.example:443', list = [ROBIN, WORK]) {
  const sent: string[] = [];
  const event = { preventDefault: vi.fn() };
  app.listener!(event, page, url, list, (one?: Certificate) => sent.push(one?.subjectName ?? 'none'));
  expect(event.preventDefault).toHaveBeenCalled();
  return sent;
}
const answer = (choice: number | null): void => certificates.answer({ id: certificates.open!.id, choice });

beforeEach(() => {
  shown = [];
  own = new EventEmitter() as unknown as WebContents;
  certificates = new ClientCertificates({ isOwn: (page) => page === own, show: (question) => shown.push(question) });
  certificates.listen();
});

describe('a site that asks for a certificate', () => {
  it('gets none unasked, and the question names the site and what tells the certificates apart', () => {
    expect(request(own)).toEqual([]);
    expect(shown).toEqual([{ id: expect.any(String), site: 'https://tax.example:443', choices: [{ name: 'Robin Keller', issuer: 'Test Office', until: 1_800_000_000_000 }, { name: 'Robin at work', issuer: 'Test Office', until: 1_800_000_000_000 }] }]);
    expect(JSON.stringify(shown)).not.toMatch(/PEM|sha256/);
  });

  it('gets the one he chose, also for what asked meanwhile and later, in whatever order they come', () => {
    const [first, second] = [request(own), request(own)];
    answer(1);
    expect([first, second, request(own, 'https://tax.example/', [WORK, ROBIN])]).toEqual([['Robin at work'], ['Robin at work'], ['Robin at work']]);
    expect(shown).toHaveLength(2);
    expect(shown[1]).toBeNull();
  });

  it('gets none when he said so, for as long as Drey runs; another host or port asks anew', () => {
    const first = request(own);
    answer(null);
    expect([first, request(own)]).toEqual([['none'], ['none']]);
    expect(request(own, 'tax.example:8443')).toEqual([]);
    expect(request(own, 'www.tax.example:443')).toEqual([]);
    expect(certificates.open?.site).toBe('https://tax.example:8443');
    answer(null);
    expect(certificates.open?.site).toBe('https://www.tax.example:443');
  });

  it('is asked about again when the chosen one is gone', () => {
    request(own);
    answer(0);
    expect(request(own, undefined, [WORK])).toEqual([]);
    expect(certificates.open?.choices).toHaveLength(1);
  });

  it('gets none in a tab of the Assistant’s, from a worker and in Drey’s own window, and nobody is asked', () => {
    expect([request(new EventEmitter() as unknown as WebContents), request(null)]).toEqual([['none'], ['none']]);
    expect(shown).toEqual([]);
  });

  it('gets none by an answer to another question or a certificate that is not there', () => {
    const sent = request(own);
    certificates.answer({ id: 'x', choice: 0 });
    expect(sent).toEqual([]);
    answer(7);
    expect(sent).toEqual(['none']);
  });

  it('takes the question back with the tab, and remembers no answer', () => {
    const sent = request(own);
    own.emit('destroyed');
    expect([sent, shown.at(-1)]).toEqual([['none'], null]);
    expect(request(own)).toEqual([]);
  });

  it.each([['tax.example:443', 'https://tax.example:443'], ['https://tax.example/', 'https://tax.example:443'], ['[::1]:8443', 'https://[::1]:8443']])('%s is said as %s', (said, site) => {
    expect(siteAsking(said)).toBe(site);
  });
});
