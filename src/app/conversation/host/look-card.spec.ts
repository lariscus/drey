// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationCard } from '../../../../shared/plugin-api/renderer';
import { CHOOSE_MODEL } from './composer-model';
import { LOOK_CARD, lookCard, type LookCardData } from './look-card';

function drawn(data: LookCardData): HTMLElement {
  const card: ConversationCard = { id: 'l0', kind: 'card', text: data.file, render: { renderer: LOOK_CARD, data } };
  return (lookCard(i18n.t.bind(i18n)).draw(card, {} as never) as { node: HTMLElement }).node;
}

describe('the box of a file that was not sent', () => {
  it('names the model that sees no pictures and leads to the model menu', () => {
    const node = drawn({ why: 'blind', file: 'in/harbour.png', model: 'qwen3-8b' });
    expect(node.querySelector('p')!.textContent).toBe('qwen3-8b cannot see pictures. harbour.png was not sent.');
    const wanted = vi.fn();
    node.addEventListener(CHOOSE_MODEL, wanted);
    const button = node.querySelector('button')!;
    expect(button.textContent).toBe('Choose another model');
    button.click();
    expect(wanted).toHaveBeenCalledOnce();
  });

  it('names the private folder, without a button', () => {
    const node = drawn({ why: 'private', file: 'Health/letter.pdf' });
    expect(node.textContent).toBe('Health/letter.pdf lies in a private folder, and this model may not read private folders. It was not sent.');
    expect(node.querySelector('button')).toBeNull();
  });
});
