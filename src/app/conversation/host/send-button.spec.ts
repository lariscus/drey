// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applySendButton, sendButtonMode } from './send-button';

const i18n = { t: (key: string) => key };

describe('sendButtonMode (req-464)', () => {
  const mode = (busy: boolean, hasText: boolean, stops = true) => sendButtonMode({ busy, stops, hasText });

  it('is Stop while it answers into an empty composer, Send otherwise', () => {
    expect([mode(false, false), mode(false, true), mode(true, false)]).toEqual(['send', 'send', 'stop']);
  });

  // The owner's refinement: typing makes it Send again, clearing the text brings Stop back.
  it('is Send while the composer holds text during a turn, whoever answers', () => {
    expect([mode(true, true), mode(true, true, false)]).toEqual(['send', 'send']);
  });

  it('rests while what runs cannot be stopped and there is nothing to send', () => {
    expect([mode(true, false, false), mode(false, false, false)]).toEqual(['busy', 'send']);
  });
});

describe('applySendButton', () => {
  it('switches glyph, label and state from Send to Stop and back', () => {
    const button = document.createElement('button');
    applySendButton(button, 'send', false, i18n);
    expect(button.disabled).toBe(false);
    expect(button.classList.contains('stop')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('conversation.composer.send_question');
    expect(button.dataset['glyph']).toBe('send');
    const sendGlyph = button.firstElementChild;

    applySendButton(button, 'stop', false, i18n);
    expect(button.disabled).toBe(false);
    expect(button.classList.contains('stop')).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('conversation.composer.stop');
    expect(button.title).toBe('conversation.composer.stop');
    expect(button.dataset['glyph']).toBe('stop');
    // The stop glyph is a filled square.
    expect(button.querySelector('path')?.getAttribute('fill')).toBe('currentColor');

    applySendButton(button, 'send', false, i18n);
    expect(button.classList.contains('stop')).toBe(false);
    expect(button.querySelector('path')?.getAttribute('fill')).toBeNull();
    expect(button.firstElementChild).not.toBe(sendGlyph);
  });

  it('keeps its glyph node across redraws in the same mode', () => {
    const button = document.createElement('button');
    applySendButton(button, 'send', false, i18n);
    const glyph = button.firstElementChild;
    applySendButton(button, 'send', false, i18n);
    expect(button.firstElementChild).toBe(glyph);
  });

  it('is a disabled Send message on a busy target', () => {
    const button = document.createElement('button');
    applySendButton(button, 'busy', true, i18n);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('conversation.composer.send_message');
  });
});
