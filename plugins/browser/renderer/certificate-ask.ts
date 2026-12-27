// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { visibleLine } from '../../../shared/visible-text';
import type { CertificateAnswer, CertificateChoice, CertificateQuestion } from '../shared/certificate.js';

/**
 * The question which certificate a site gets. None is chosen at first and the focus is on *Send none*, so neither an
 * Enter typed into the page nor one click sends any.
 */
export class CertificateAsk {
  private close: () => void = () => undefined;
  private shown: string | null = null;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly answer: (answer: CertificateAnswer) => void,
  ) {}

  show(question: CertificateQuestion | null): void {
    if (question?.id === this.shown) {
      return;
    }
    this.shown = null; // what closes now was answered, or nobody waits for it
    this.close();
    if (question !== null) {
      this.shown = question.id;
      this.open(question);
    }
  }

  private open(question: CertificateQuestion): void {
    const finish = (choice: number | null): void => {
      if (this.shown === question.id) {
        this.shown = null;
        this.close();
        this.answer({ id: question.id, choice });
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      }
    };
    document.addEventListener('keydown', onKey, true);
    const onClose = (): void => {
      document.removeEventListener('keydown', onKey, true);
      finish(null);
    };
    this.close = this.api.ui.showModal((box) => this.fill(box, question, finish), { onClose });
  }

  private fill(box: HTMLElement, { site, page, choices }: CertificateQuestion, finish: (choice: number | null) => void): void {
    const t = this.api.i18n.t.bind(this.api.i18n);
    box.classList.add('drey-browser-certificate');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const title = document.createElement('h2');
    title.textContent = t('browser.certificate.title');
    box.setAttribute('aria-label', title.textContent);
    const asks = document.createElement('p');
    asks.className = 'drey-browser-certificate-site';
    asks.textContent = visibleLine(site);
    const why = document.createElement('p');
    why.textContent = t('browser.certificate.why');
    let chosen: number | null = null;
    const send = button(t('browser.certificate.send'), 'primary', () => finish(chosen));
    send.disabled = true;
    const list = document.createElement('div');
    list.className = 'drey-browser-certificate-list';
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', t('browser.certificate.list'));
    list.append(...choices.map((choice, index) => this.row(choice, () => ((chosen = index), (send.disabled = false)))));
    const none = button(t('browser.certificate.none'), 'quiet', () => finish(null));
    const actions = document.createElement('div');
    actions.className = 'drey-browser-certificate-actions';
    actions.append(none, send);
    const where = page === null ? [] : [document.createElement('p')];
    where.forEach((line) => (line.textContent = t('browser.certificate.page', { page: visibleLine(page ?? '') })));
    box.append(title, asks, ...where, why, list, actions);
    queueMicrotask(() => none.focus());
  }

  private row({ name, issuer, until }: CertificateChoice, choose: () => void): HTMLElement {
    const row = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'drey-browser-certificate';
    radio.addEventListener('change', choose);
    const words = document.createElement('span');
    const facts = document.createElement('small');
    facts.textContent = this.api.i18n.t('browser.certificate.facts', { issuer: visibleLine(issuer), until: new Date(until) });
    words.append(visibleLine(name), facts);
    row.append(radio, words);
    return row;
  }
}

function button(label: string, look: 'quiet' | 'primary', run: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = `btn ${look}`;
  element.textContent = label;
  element.addEventListener('click', run);
  return element;
}
