/**
 * Which certificate of the owner a site gets that asks for one. A tab of his asks him. What is not taken here gets none
 * from the core (`electron/client-certificates.ts`): the Assistant's tabs, a worker, which belongs to no tab, and Drey's
 * own window. The answer comes from the window alone; no tool leads here. It holds for the site until Drey closes, and is
 * written nowhere.
 */
import { randomUUID } from 'node:crypto';
import type { Certificate, WebContents } from 'electron';
import type { TakeCertificateRequest } from '../../../shared/plugin-api';
import type { CertificateAnswer, CertificateQuestion } from '../shared/certificate.js';

export interface CertificatePorts {
  /** Whether the page stands in a tab of the owner's. */
  isOwn(page: WebContents): boolean;
  /** Shows the question, or takes it back with null. */
  show(question: CertificateQuestion | null): void;
}

type Asking = Parameters<TakeCertificateRequest>[0];
type Request = Pick<Asking, 'page' | 'list' | 'send'>;

interface Asked {
  readonly question: CertificateQuestion;
  readonly list: readonly Certificate[];
  /** Everything of this site that waits for the answer. */
  readonly requests: Request[];
}

/** Scheme, host and port; null for what is no address of the web. */
function placeOf(address: string): string | null {
  const { protocol, hostname, port } = URL.canParse(address) ? new URL(address) : { protocol: '', hostname: '', port: '' };
  return /^https?:$/.test(protocol) ? `${protocol}//${hostname}:${port === '' ? (protocol === 'https:' ? '443' : '80') : port}` : null;
}

/** Electron names the site by host and port; only a secure connection can ask for a certificate. */
export const siteAsking = (said: string): string => placeOf(`https://${said.replace(/^[a-z]+:\/\//i, '')}`) ?? said;

export class ClientCertificates {
  /** Per site the fingerprint of the certificate it gets, or null for none. */
  private readonly answers = new Map<string, string | null>();
  /** The first is the one shown. */
  private asked: Asked[] = [];
  private readonly watched = new WeakSet<WebContents>();

  constructor(private readonly ports: CertificatePorts) {}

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

  /** False: it is no question for him. */
  take({ page, url, list, send }: Asking): boolean {
    if (!this.ports.isOwn(page) || list.length === 0) {
      return false;
    }
    const site = siteAsking(url);
    const known = this.answers.get(site);
    // One he chose that is no longer there is no answer: he is asked again.
    if (known === null || (known !== undefined && list.some(({ fingerprint }) => fingerprint === known))) {
      sendOf(list, known, send);
      return true;
    }
    const request: Request = { page, list, send };
    this.watch(page);
    const open = this.asked.find(({ question }) => question.site === site);
    if (open !== undefined) {
      open.requests.push(request);
      return true;
    }
    const choices = list.map(({ subjectName, issuerName, validExpiry }) => ({ name: subjectName, issuer: issuerName, until: validExpiry * 1000 }));
    const shown = placeOf(page.getURL());
    this.asked.push({ question: { id: randomUUID(), site, page: shown === site ? null : shown, choices }, list, requests: [request] });
    if (this.asked.length === 1) {
      this.ports.show(this.open);
    }
    return true;
  }

  /** The tab is closed or goes to another page: nobody waits for the answer any more. */
  private watch(page: WebContents): void {
    if (this.watched.has(page)) {
      return;
    }
    this.watched.add(page);
    const withdraw = (): void => this.asked.flatMap(({ requests }) => requests).filter((request) => request.page === page).forEach((request) => this.withdraw(request));
    page.once('destroyed', withdraw);
    page.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) {
        withdraw();
      }
    });
  }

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

function sendOf(list: readonly Certificate[], fingerprint: string | null, send: Asking['send']): void {
  const chosen = fingerprint === null ? undefined : list.find((one) => one.fingerprint === fingerprint);
  if (chosen === undefined) {
    send();
  } else {
    send(chosen);
  }
}
