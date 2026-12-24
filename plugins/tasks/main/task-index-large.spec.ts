import { sweepOver } from '../../../shared/swept-note-index.spec-support';
import { TaskIndex } from './task-index';

/** D-165: `out.push(...index.all())` threw above the engine's argument limit (~100k). */
describe('TaskIndex with a very large number of tasks', () => {
  it('lists 400,000 tasks without exceeding the argument limit', async () => {
    const content = '- [ ] task\n'.repeat(1000);
    const paths = Array.from({ length: 200 }, (_, i) => `n${i}.md`);
    const index = new TaskIndex(sweepOver(async () => paths, async () => content));
    await index.requestRebuild('big');
    await index.requestRebuild('other');
    expect(index.all()).toHaveLength(400_000);
  });
});
