import { describe, expect, it } from 'vitest';
import { PluginRegistrations } from '../plugin-lifetime';
import { createI18n } from './facade';
import { withOwnedNames } from './owned-names';

describe('the names a plugin sets hold while it runs', () => {
  const rig = () => {
    const i18n = createI18n({ locale: 'en', catalog: { 'a.who': '{pia}' } });
    const plugin = new PluginRegistrations((letGo) => letGo(), () => undefined);
    return { i18n, plugin, own: withOwnedNames(i18n, (letGo) => plugin.track(letGo)) };
  };

  it('is the shipped name again once the plugin ended, and a name that comes late changes nothing', () => {
    const { i18n, plugin, own } = rig();
    expect(own.lookup('a.who')).toBe('Assistant');
    own.setNames({ pia: 'Pia' });
    expect(i18n.lookup('a.who')).toBe('Pia');
    plugin.end();
    expect(i18n.lookup('a.who')).toBe('Assistant');
    own.setNames({ pia: 'Pia' });
    expect(i18n.lookup('a.who')).toBe('Assistant');
  });

  it('takes no name from a plugin that sets its first one after its end', () => {
    const { i18n, plugin, own } = rig();
    plugin.end();
    own.setNames({ pia: 'Pia' });
    expect(i18n.names()).toEqual({ pia: 'Assistant' });
  });
});
