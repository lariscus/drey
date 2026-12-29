import { describe, expect, it, vi } from 'vitest';
import { loadCatalog } from './catalog';
import { createI18n, silentMissingKey, warnMissingKey } from './facade';
import { i18n } from './index';

/**
 * The `t(key, params)` facade (ADR-0091): plain messages, placeholders,
 * ICU plurals, the missing-key contract (the key comes back, reported once)
 * and the Intl helpers reached through the same object.
 */
function make(catalog: Record<string, string>, onMissing = vi.fn()) {
  return { i18n: createI18n({ locale: 'en', catalog, onMissing }), onMissing };
}

describe('createI18n', () => {
  it('returns a plain message and fills placeholders', () => {
    const { i18n } = make({ 'a.plain': 'Autopilot', 'a.with': 'Resume at {time}' });
    expect(i18n.t('a.plain' as never)).toBe('Autopilot');
    expect(i18n.lookup('a.with', { time: '3:05 PM' })).toBe('Resume at 3:05 PM');
  });

  it('selects the ICU plural form by the number', () => {
    const { i18n } = make({ 'c.runs': 'from {n, plural, one {# run} other {# runs}}' });
    expect(i18n.lookup('c.runs', { n: 1 })).toBe('from 1 run');
    expect(i18n.lookup('c.runs', { n: 3 })).toBe('from 3 runs');
    expect(i18n.lookup('c.runs', { n: 0 })).toBe('from 0 runs');
  });

  it('formats a shipped message with its plural', () => {
    expect(i18n.t('decision.send_back_with_comments', { n: 2 })).toBe('Send back with 2 comments');
  });

  it('returns the key for a missing message and reports it once', () => {
    const { i18n, onMissing } = make({});
    expect(i18n.lookup('nothing.here')).toBe('nothing.here');
    expect(i18n.lookup('nothing.here')).toBe('nothing.here');
    expect(i18n.lookup('other.key')).toBe('other.key');
    expect(onMissing).toHaveBeenCalledTimes(2);
    expect(onMissing).toHaveBeenNthCalledWith(1, 'nothing.here');
    expect(onMissing).toHaveBeenNthCalledWith(2, 'other.key');
  });

  it('returns the key when a placeholder is not filled and reports once with the error', () => {
    const { i18n, onMissing } = make({ 'a.with': 'Resume at {time}' });
    expect(i18n.lookup('a.with')).toBe('a.with');
    expect(i18n.lookup('a.with')).toBe('a.with');
    expect(onMissing).toHaveBeenCalledTimes(1);
    expect(onMissing.mock.calls[0][0]).toBe('a.with');
    expect(onMissing.mock.calls[0][1]).toBeInstanceOf(Error);
  });

  it('keeps reporting per key, not per instance, and lets a binding swap the reporter', () => {
    const { i18n, onMissing } = make({});
    i18n.lookup('x.one');
    const later = vi.fn();
    i18n.setMissingKeyReporter(later);
    i18n.lookup('x.one');
    i18n.lookup('x.two');
    expect(onMissing).toHaveBeenCalledTimes(1);
    expect(later).toHaveBeenCalledTimes(1);
    expect(later).toHaveBeenCalledWith('x.two');
  });

  it('knows which keys it has', () => {
    const { i18n } = make({ 'a.b': 'c' });
    expect(i18n.has('a.b')).toBe(true);
    expect(i18n.has('a.c')).toBe(false);
    expect(i18n.has('toString')).toBe(false);
  });

  it('reaches the Intl helpers in its locale', () => {
    const { i18n } = make({});
    expect(i18n.locale).toBe('en');
    expect(i18n.formatCurrency(3)).toBe('$3.00');
    expect(i18n.formatNumber(1234.5)).toBe('1,234.5');
    expect(i18n.formatDuration(64_000)).toBe('1 min 4 sec');
    expect(i18n.formatTime(new Date(2026, 10, 6, 15, 5))).toBe('15:05');
  });

  it('ships the default reporters: a console warning once, or silence', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const loud = createI18n({ locale: 'en', catalog: loadCatalog('en') });
      loud.lookup('no.such.key');
      loud.lookup('no.such.key');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('no.such.key');
      warnMissingKey('k', new Error('boom'));
      expect(warn).toHaveBeenCalledTimes(2);
      silentMissingKey('k');
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it('req-724: fills the standing names without the call passing them; a blank name returns to its default', () => {
    const { i18n, onMissing } = make({ 'a.say': 'Message {pia}…', 'a.count': "{n, plural, one {# line in {pia}'s memory} other {# lines in {pia}'s memory}}" });
    expect(i18n.lookup('a.say')).toBe('Message Pia…');
    i18n.setNames({ pia: '  Juno ' });
    expect(i18n.lookup('a.say')).toBe('Message Juno…');
    expect(i18n.lookup('a.count', { n: 2 })).toBe("2 lines in Juno's memory");
    expect(i18n.lookup('a.say', { pia: 'Mara' })).toBe('Message Mara…');
    i18n.setNames({ pia: '' });
    expect(i18n.names()).toEqual({ pia: 'Pia' });
    expect(onMissing).not.toHaveBeenCalled();
  });

  it('the owner’s name stands in place of the shipped one, and gives way to a plugin’s while that is set', () => {
    const { i18n } = make({ 'a.say': 'Message {pia}…' });
    i18n.setDefaultNames({ pia: 'Fennek' });
    expect([i18n.lookup('a.say'), i18n.isNameSet('pia')]).toEqual(['Message Fennek…', false]);
    i18n.setNames({ pia: 'Juno' });
    i18n.setDefaultNames({ pia: 'Mara' });
    expect([i18n.lookup('a.say'), i18n.isNameSet('pia')]).toEqual(['Message Juno…', true]);
    i18n.setNames({ pia: null });
    expect(i18n.lookup('a.say')).toBe('Message Mara…');
    i18n.setDefaultNames({ pia: '' });
    expect(i18n.names()).toEqual({ pia: 'Pia' });
  });

  it('req-724: no shipped message names the companion in letters — every one says {pia}', () => {
    // The page of the settings keeps one name, so that every line that leads there is right.
    const page = ['settings.assistant.title', 'settings.assistant.name.hint', 'settings.memory.back'];
    const named = Object.entries(loadCatalog('en')).filter(([, text]) => /\bPia\b(?! →)/.test(text)).map(([key]) => key);
    expect(named).toEqual(page);
    expect(i18n.t('conversation.title')).toBe('Pia');
  });

  it('exports a shared English instance over the shipped catalog', () => {
    expect(i18n.locale).toBe('en');
    expect(i18n.t('settings.service.action.stop')).toBe('Stop');
    expect(i18n.t('blender_bridge.picture.viewport', { time: i18n.formatTime(new Date(2026, 10, 6, 9, 30)) })).toBe(
      'Viewport · 09:30',
    );
  });
});

describe('package catalog registration', () => {
  it('formats, replaces and removes a package’s messages', () => {
    const words = createI18n({ locale: 'en', catalog: {}, onMissing: () => undefined });
    const key = 'demo.count';
    words.registerCatalog('demo', { [key]: '{n, plural, one {# file} other {# files}}' });
    expect(words.lookup(key, { n: 2 })).toBe('2 files');
    words.registerCatalog('demo', { [key]: '{n, number} documents' });
    expect(words.lookup(key, { n: 2 })).toBe('2 documents');
    words.unregisterCatalog('demo');
    expect(words.has(key)).toBe(false);
    expect(words.lookup(key)).toBe(key);
  });

  it('keeps core and other packages’ messages intact when a registration collides', () => {
    const core = { 'core.save': 'Save' };
    const words = createI18n({ locale: 'en', catalog: core });
    words.registerCatalog('first', { 'first.open': 'Open' });
    expect(() => words.registerCatalog('second', { 'second.ok': 'OK', 'core.save': 'Other' })).toThrow();
    expect(() => words.registerCatalog('second', { 'first.open': 'Other' })).toThrow();
    expect(words.has('second.ok')).toBe(false);
    expect(words.lookup('first.open')).toBe('Open');
    expect(words.lookup('core.save')).toBe('Save');
  });
});
