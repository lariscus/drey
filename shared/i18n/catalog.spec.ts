import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IntlMessageFormat } from 'intl-messageformat';
import { describe, expect, it } from 'vitest';
import en from './catalog/en.json';
import { bundledPluginCatalogs, bundledPluginMessages } from '../../test-support/plugin-catalogs';
import {
  DEFAULT_LOCALE,
  MESSAGE_KEY_PATTERN,
  SUPPORTED_LOCALES,
  catalogKeys,
  isMessageKey,
  loadCatalog,
  resolveLocale,
} from './catalog';

/**
 * The catalog loader and the English file itself (ADR-0091): every key
 * follows the naming scheme, every message is valid ICU, and the first
 * entries the canvas decisions asked for are present.
 */
describe('the message catalog', () => {
  it('ships English as the first and only locale', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en']);
    expect(DEFAULT_LOCALE).toBe('en');
    expect(loadCatalog('en')).toBe(en);
  });

  it('has the panel menu\'s move labels', () => {
    expect(en['dock.panel.move_left']).toBe('Move to left dock');
    expect(en['dock.panel.move_right']).toBe('Move to right dock');
    expect(en['dock.panel.move_bottom']).toBe('Move to bottom dock');
  });

  it('names every key once (D-200: a second entry silently replaced the first)', () => {
    const text = readFileSync(join(__dirname, 'catalog', 'en.json'), 'utf8');
    const keys = [...text.matchAll(/^\s*"([^"]+)"\s*:/gm)].map((m) => m[1]);
    const twice = keys.filter((key, index) => keys.indexOf(key) !== index);
    expect(twice).toEqual([]);
    expect(keys.length).toBe(Object.keys(en).length);
  });

  it('resolves any locale to a shipped catalog, English as the fallback', () => {
    expect(resolveLocale('en')).toBe('en');
    expect(resolveLocale('en-GB')).toBe('en');
    expect(resolveLocale('EN_us')).toBe('en');
    expect(resolveLocale('de-DE')).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale(null)).toBe('en');
    expect(resolveLocale('')).toBe('en');
    expect(loadCatalog('fr')).toBe(en);
    expect(loadCatalog()).toBe(en);
  });

  it('names every key <area>.<thing>[.<state>] in lower snake case', () => {
    const offenders = catalogKeys().filter((key) => !MESSAGE_KEY_PATTERN.test(key));
    expect(offenders).toEqual([]);
    expect(isMessageKey('settings.service.action.start')).toBe(true);
    expect(isMessageKey('decision.send_back')).toBe(true);
    expect(isMessageKey('Autopilot')).toBe(false);
    expect(isMessageKey('settings')).toBe(false);
    expect(isMessageKey('settings.Service')).toBe(false);
    expect(isMessageKey('settings..on')).toBe(false);
    expect(isMessageKey('Ready to try')).toBe(false);
  });

  it('holds only messages the ICU runtime can compile', () => {
    const broken = catalogKeys().filter((key) => {
      try {
        new IntlMessageFormat(en[key], 'en');
        return false;
      } catch {
        return true;
      }
    });
    expect(broken).toEqual([]);
  });

  it('has no empty message and no message that is only its own key', () => {
    for (const key of catalogKeys()) {
      expect(en[key].trim(), key).not.toBe('');
      expect(en[key], key).not.toBe(key);
    }
  });

  it('ships each plugin message once and compiles it as ICU', () => {
    const keys = Object.values(bundledPluginCatalogs).flatMap((messages) => Object.keys(messages));
    expect(new Set(keys).size).toBe(keys.length);
    for (const [key, text] of Object.entries(bundledPluginMessages)) {
      expect(en, key).not.toHaveProperty([key]);
      expect(() => new IntlMessageFormat(text, 'en'), key).not.toThrow();
    }
  });

  it('says language model, never LLM, and holds no em dash in any visible text', () => {
    const plugins = join(__dirname, '..', '..', 'plugins');
    const ids = readdirSync(plugins).filter((id) => existsSync(join(plugins, id, 'plugin.json')));
    const manifests = ids.map((id): [string, string] => [
      `${id}/plugin.json`,
      (JSON.parse(readFileSync(join(plugins, id, 'plugin.json'), 'utf8')) as { description: string }).description,
    ]);
    const texts = [...Object.entries(en), ...Object.entries(bundledPluginMessages), ...manifests];
    expect(texts.filter(([, text]) => /\bLLMs?\b|\u2014/.test(text))).toEqual([]);
  });

  it('carries the first entries of the canvas decisions', () => {
    // Autopilot (concept §6.1, roadmap req-95).
    expect(en['settings.service.title']).toBe('Drey Service');
    expect(en['settings.service.action.start']).toBe('Start');
    expect(en['settings.service.action.stop']).toBe('Stop');
    expect(bundledPluginCatalogs['blender-bridge']['blender_bridge.picture.viewport']).toBe('Viewport · {time}');
    expect(en['decision.accept']).toBe('Accept');
  });
});
