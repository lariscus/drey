import { describe, expect, it } from 'vitest';
import { pluginOfPart, type KnownPlugins } from './plugin-of-part';

/** The path of a part names its plugin. */
const known = (unread = false): KnownPlugins => ({
  roots: ['C:/drey/plugins', 'C:/data/plugins'],
  plugin: (id) => ({ tickets: { name: 'Crew', off: true }, notes: { name: 'Notes', off: false } })[id] ?? null,
  unread,
});

describe('whose part of Drey Service a file is', () => {
  it.each([
    ['C:/data/plugins/tickets/service/part.js', { kind: 'off', id: 'tickets', name: 'Crew' }],
    ['C:/drey/plugins/notes/part.js', { kind: 'on' }],
    ['C:/data/plugins/gone/part.js', { kind: 'removed' }],
    ['C:/other/plugins/tickets/part.js', { kind: 'foreign' }],
  ])('%s', (entry, whose) => {
    expect(pluginOfPart(entry, known())).toEqual(whose);
  });

  it('a plugin that could not be read does not count as removed', () => {
    expect(pluginOfPart('C:/data/plugins/gone/part.js', known(true))).toEqual({ kind: 'on' });
  });
});
