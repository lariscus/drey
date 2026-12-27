// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { CertificateAnswer, CertificateQuestion } from '../shared/certificate.js';
import { CertificateAsk } from './certificate-ask.js';

const question = (id = 'q', page: string | null = null): CertificateQuestion => ({ id, site: 'https://tax.example:443', page, choices: [{ name: 'Robin Keller', issuer: 'Test Office', until: 0 }, { name: 'Robin at\u202e work', issuer: 'Test Office', until: 0 }] });
let answers: CertificateAnswer[];
let ask: CertificateAsk;
const buttons = (): HTMLButtonElement[] => [...document.querySelectorAll('button')];

beforeEach(() => {
  document.body.innerHTML = '';
  answers = [];
  const showModal = (mount: (box: HTMLElement) => void, { onClose }: { onClose: () => void }) => {
    const box = document.body.appendChild(document.createElement('div'));
    mount(box);
    return () => {
      if (box.isConnected) {
        box.remove();
        onClose();
      }
    };
  };
  ask = new CertificateAsk({ ui: { showModal }, i18n: { t: (key: string) => key } } as unknown as DreyPluginApi, (answer) => answers.push(answer));
});

describe('the question for a certificate', () => {
  it('has the focus on sending none, and sends one only after it was chosen', async () => {
    ask.show(question());
    await vi.waitFor(() => expect(document.activeElement).toBe(buttons()[0]));
    expect([buttons()[0]!.textContent, buttons()[1]!.disabled, document.querySelectorAll('input:checked').length]).toEqual(['browser.certificate.none', true, 0]);
    expect(document.body.textContent).toContain('Robin at\\u202e work');
    document.querySelectorAll('input')[1]!.click();
    buttons()[1]!.click();
    expect([answers, document.body.childElementCount]).toEqual([[{ id: 'q', choice: 1 }], 0]);
  });

  it('says which page the tab shows where another site asks', () => {
    ask.show(question());
    expect(document.body.textContent).not.toContain('browser.certificate.page');
    ask.show(question('r', 'https://news.example:443'));
    expect(document.body.textContent).toContain('browser.certificate.page');
    ask.show(null);
  });

  it('is answered with none by Escape and by the button', () => {
    ask.show(question());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    ask.show(question('r'));
    buttons()[0]!.click();
    expect(answers).toEqual([{ id: 'q', choice: null }, { id: 'r', choice: null }]);
  });

  it('goes without an answer when it is taken back, and stands once', () => {
    ask.show(question());
    ask.show(question());
    expect(document.body.childElementCount).toBe(1);
    ask.show(null);
    expect([answers, document.body.childElementCount]).toEqual([[], 0]);
  });
});
