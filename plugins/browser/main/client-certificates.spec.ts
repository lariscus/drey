import { EventEmitter } from 'node:events';
import type { Certificate, WebContents } from 'electron';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CertificateQuestion } from '../shared/certificate.js';
import { ClientCertificates, siteAsking } from './client-certificates.js';

/** Invented certificates; the store of the computer is never asked. */

const certificate = (subjectName: string): Certificate => ({ subjectName, issuerName: 'Test Office', fingerprint: `sha256/${subjectName}`, validExpiry: 1_800_000_000, serialNumber: '77', data: 'PEM' }) as Certificate;
const [ROBIN, WORK] = [certificate('Robin Keller'), certificate('Robin at work')];
let shown: (CertificateQuestion | null)[];
let certificates: ClientCertificates;
let own: WebContents;

/** What the site is sent: nothing yet, none, or the name; `left` where the question is not taken. */
function request(page: WebContents, url = 'tax.example:443', list = [ROBIN, WORK]) {
  const sent: string[] = [];
  if (!certificates.take({ page, url, list, send: (one) => sent.push(one?.subjectName ?? 'none') })) {
    sent.push('left');
  }
  return sent;
}
const answer = (choice: number | null): void => certificates.answer({ id: certificates.open!.id, choice });

beforeEach(() => {
  shown = [];
  own = Object.assign(new EventEmitter(), { getURL: () => 'https://tax.example/start' }) as unknown as WebContents;
  certificates = new ClientCertificates({ isOwn: (page) => page === own, show: (question) => shown.push(question) });
});

describe('a site that asks for a certificate', () => {
  it('gets none unasked, and the question names the site and what tells the certificates apart', () => {
    expect(request(own)).toEqual([]);
    expect(shown).toEqual([{ id: expect.any(String), site: 'https://tax.example:443', page: null, choices: [{ name: 'Robin Keller', issuer: 'Test Office', until: 1_800_000_000_000 }, { name: 'Robin at work', issuer: 'Test Office', until: 1_800_000_000_000 }] }]);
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

  it('is left to the core, which sends none, in a tab of the Assistant’s and in Drey’s own window', () => {
    expect(request(new EventEmitter() as unknown as WebContents)).toEqual(['left']);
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

  it('names the page in the tab where another site asks', () => {
    request(own, 'pictures.example:443');
    expect(certificates.open).toMatchObject({ site: 'https://pictures.example:443', page: 'https://tax.example:443' });
  });

  it('is asked about no longer once the tab goes to another page; a frame or a place in the page changes nothing', () => {
    const sent = request(own);
    own.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
    own.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
    expect(sent).toEqual([]);
    own.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    expect([sent, certificates.open]).toEqual([['none'], null]);
    expect(request(own)).toEqual([]); // no answer was remembered
  });

  it.each([['tax.example:443', 'https://tax.example:443'], ['https://tax.example/', 'https://tax.example:443'], ['[::1]:8443', 'https://[::1]:8443']])('%s is said as %s', (said, site) => {
    expect(siteAsking(said)).toBe(site);
  });
});
