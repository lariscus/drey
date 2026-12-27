/**
 * Which certificate of the owner a site gets that asks for one. A certificate names him, and unasked Electron would send
 * the first there is. So a tab of his asks him, and whatever else asks gets none: the Assistant's tabs, a worker, which
 * belongs to no tab, and Drey's own window. The answer comes from the window alone; no tool leads here. It holds for the
 * site until Drey closes, and is written nowhere.
 */
import { randomUUID } from 'node:crypto';
import { app, type Certificate, type WebContents } from 'electron';
import type { CertificateAnswer, CertificateQuestion } from '../shared/certificate.js';

export interface CertificatePorts {
  /** Whether the page stands in a tab of the owner's. */
  isOwn(page: WebContents): boolean;
  /** Shows the question, or takes it back with null. */
  show(question: CertificateQuestion | null): void;
}

type Send = (certificate?: Certificate) => void;

interface Request {
  readonly page: WebContents;
  readonly list: readonly Certificate[];
  readonly send: Send;
}

interface Asked {
  readonly question: CertificateQuestion;
  readonly list: readonly Certificate[];
  /** Everything of this site that waits for the answer. */
  readonly requests: Request[];
}

/** Electron names the site by host and port; only a secure connection can ask for a certificate. */
export function siteAsking(said: string): string {
  const address = /^[a-z]+:\/\//i.test(said) ? said : `https://${said}`;
  if (!URL.canParse(address)) {
    return said;
  }
  const { hostname, port } = new URL(address);
  return `https://${hostname}:${port === '' ? '443' : port}`;
}

export class ClientCertificates {
  /** Per site the fingerprint of the certificate it gets, or null for none. */
  private readonly answers = new Map<string, string | null>();
  /** The first is the one shown. */
  private asked: Asked[] = [];

  constructor(private readonly ports: CertificatePorts) {}

  listen(): void {
    app.on('select-client-certificate', (event, page: WebContents | null, url, list, send) => {
      event.preventDefault();
      this.choose(page, url, list, send);
    });
  }

  /** The question that stands open, for a window that was loaded anew. */
  get open(): CertificateQuestion | null {
    return this.asked[0]?.question ?? null;
  }

  answer({ id, choice }: CertificateAnswer): void {
    const asked = this.asked[0];
    if (asked?.question.id !== id) {
      return;
    }
    const chosen = choice === null ? null : (asked.list[choice] ?? null);
    this.answers.set(asked.question.site, chosen?.fingerprint ?? null);
    this.asked.shift();
    asked.requests.forEach(({ list, send }) => sendOf(list, chosen?.fingerprint ?? null, send));
    this.ports.show(this.open);
  }

  private choose(page: WebContents | null, url: string, list: readonly Certificate[], send: Send): void {
    if (page === null || !this.ports.isOwn(page) || list.length === 0) {
      send();
      return;
    }
    const site = siteAsking(url);
    const known = this.answers.get(site);
    // One he chose that is no longer there is no answer: he is asked again.
    if (known === null || (known !== undefined && list.some(({ fingerprint }) => fingerprint === known))) {
      sendOf(list, known, send);
      return;
    }
    const request: Request = { page, list, send };
    page.once('destroyed', () => this.withdraw(request));
    const open = this.asked.find(({ question }) => question.site === site);
    if (open !== undefined) {
      open.requests.push(request);
      return;
    }
    const choices = list.map(({ subjectName, issuerName, validExpiry }) => ({ name: subjectName, issuer: issuerName, until: validExpiry * 1000 }));
    this.asked.push({ question: { id: randomUUID(), site, choices }, list, requests: [request] });
    if (this.asked.length === 1) {
      this.ports.show(this.open);
    }
  }

  /** The tab is closed: nobody waits for the answer any more. */
  private withdraw(request: Request): void {
    const at = this.asked.findIndex(({ requests }) => requests.includes(request));
    const asked = this.asked[at];
    if (asked === undefined) {
      return;
    }
    asked.requests.splice(asked.requests.indexOf(request), 1);
    request.send();
    if (asked.requests.length === 0) {
      this.asked = this.asked.filter((one) => one !== asked);
      if (at === 0) {
        this.ports.show(this.open);
      }
    }
  }
}

function sendOf(list: readonly Certificate[], fingerprint: string | null, send: Send): void {
  const chosen = fingerprint === null ? undefined : list.find((one) => one.fingerprint === fingerprint);
  if (chosen === undefined) {
    send();
  } else {
    send(chosen);
  }
}
