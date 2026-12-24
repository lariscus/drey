import { describe, expect, it } from 'vitest';
import type { ContextMenuItem } from '../../../shared/plugin-api/renderer';
import { contextMenuGroups, documentMenuRows } from './context-menu-groups';

const row = (label: string, group?: 'selection' | 'document'): ContextMenuItem => ({ label, ...(group !== undefined ? { group } : {}), run: () => undefined });

describe('contextMenuGroups (req-440, req-468)', () => {
  const grouped = {
    head: [row('Add comment', 'selection'), row('Edit diagram')],
    tail: [row('Explain this', 'selection'), row('Git history…', 'document'), row('Recognize text')],
  };

  it('puts the selection actions after the clipboard rows and the element rows at the end', () => {
    const groups = contextMenuGroups(grouped, true);
    expect(groups.selection.map((item) => item.label)).toEqual(['Explain this', 'Add comment']);
    expect(groups.element.map((item) => item.label)).toEqual(['Edit diagram', 'Recognize text']);
  });

  it('leaves the selection actions out without a selection', () => {
    const groups = contextMenuGroups(grouped, false);
    expect(groups.selection).toEqual([]);
    expect(groups.element.map((item) => item.label)).toEqual(['Edit diagram', 'Recognize text']);
  });

  it('keeps document rows out of the context menu and hands them to the … menu', () => {
    const groups = contextMenuGroups(grouped, true);
    expect([...groups.selection, ...groups.element].map((item) => item.label)).not.toContain('Git history…');
    expect(documentMenuRows(grouped).map((item) => item.label)).toEqual(['Git history…']);
  });
});
