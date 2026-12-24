import { describe, expect, it } from 'vitest';
import type { DreyPluginApi, OpenDocumentInfo } from '../../../shared/plugin-api/renderer';
import { scanTasks } from '../shared/tasks.js';
import { ignoredTabs, withOpenBufferHits } from './open-buffer-tasks.js';

const tab = (path: string, vaultId: string, buffer: string): OpenDocumentInfo => ({
  path,
  vaultId,
  name: path,
  kind: 'text',
  dirty: true,
  buffer,
  saved: '',
});

describe('withOpenBufferHits', () => {
  it('replaces the disk records of the tab’s own note, not of its twin in another vault', () => {
    const disk = [...scanTasks('a.md', '- [ ] old\n', 'v1'), ...scanTasks('a.md', '- [ ] twin\n', 'v2')];
    const merged = withOpenBufferHits(disk, [tab('a.md', 'v1', '- [ ] new\n')], null, { templateDirs: [], ignored: new Set() });
    expect(merged.map((task) => `${task.vaultId} ${task.text}`)).toEqual(['v1 new', 'v2 twin']);
  });

  it('leaves an unsaved tab out that the index does not read: patterns, code, hidden drafts', () => {
    const docs = [
      tab('meta/patterns/meeting.md', 'v1', '- [ ] pattern\n'),
      tab('prompts/review.md', 'v1', '- [ ] prompt\n'),
      tab('templates/x.md', 'v1', '- [ ] literal\n'),
      tab('site.css', 'v1', '- [ ] code\n'),
      tab('.drafts/unnamed-1.md', 'v1', '- [ ] draft\n'),
      tab('notes/x.md', 'v1', '- [ ] work\n'),
    ];
    const merged = withOpenBufferHits([], docs, null, { templateDirs: ['meta/patterns', 'prompts'], ignored: new Set() });
    expect(merged.map((task) => task.text)).toEqual(['work']);
  });

  it('leaves an unsaved tab out that git ignores, in its own vault only', async () => {
    const docs = [tab('out/a.md', 'v1', '- [ ] copy\n'), tab('out/a.md', 'v2', '- [ ] kept\n')];
    const invoke = async (_method: string, { notes }: { notes: { vaultId: string }[] }) => notes.filter(({ vaultId }) => vaultId === 'v1');
    const ignored = await ignoredTabs({ documents: { list: () => docs }, backend: { invoke } } as unknown as DreyPluginApi);
    expect(withOpenBufferHits([], docs, null, { templateDirs: [], ignored }).map((task) => task.text)).toEqual(['kept']);
  });
});
