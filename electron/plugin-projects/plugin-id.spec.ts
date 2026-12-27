import { describe, expect, it } from 'vitest';
import { PLUGIN_ID_PATTERN } from '../../shared/plugin-api';
import { pluginIdOf } from './plugin-id';

describe('the id of a new plugin', () => {
  it.each([
    ['Revisit', 'revisit'],
    ['Three old notes a day', 'three-old-notes-a-day'],
    ['Größe & Maß', 'grosse-mass'],
    ['Café', 'cafe'],
    ['  R2-D2!  ', 'r2-d2'],
    ['2048', 'plugin-2048'],
    ['X', 'plugin-x'],
  ])('of %s is %s', (name, id) => expect(pluginIdOf(name)).toBe(id));

  it('is one Drey takes, whatever the name, and another for another name', () => {
    const names = ['メモ', 'заметки', '🗒️', '-', 'a'.repeat(200), `${'b'.repeat(63)} c`];
    expect(names.map(pluginIdOf).filter((id) => !PLUGIN_ID_PATTERN.test(id))).toEqual([]);
    expect(new Set(names.map(pluginIdOf)).size).toBe(names.length);
  });
});
