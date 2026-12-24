/** Handbook: the page of a topic. */
import { SHED } from './example/shed';
import { around, parkMouse, restart, shoot, test } from './stage';
import { openTopic, writeNotes } from './topic-moves';

test('handbook: the page of a topic', async ({ page }) => {
  writeNotes(SHED);
  await restart(page);
  await openTopic(page, 'shed', 'Offers');
  await parkMouse(page);
  await shoot(page, 'topic-page', await around(page, 0, page.locator('app-topic-page')));
});
