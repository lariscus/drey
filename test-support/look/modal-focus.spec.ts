import { describe, expect, it } from 'vitest';
import { filesIn, textOf } from './files';
import { fewest, table } from './lists';

describe('the modal dialogs of the templates', () => {
  it('all hold the focus, with `appModalFocus` or `mcModalFocus`', () => {
    const templates = filesIn(Object.keys(table('folders')), /\.html$/);
    const loose = templates.filter((file) =>
      (textOf(file).match(/<\w+[^<]*?aria-modal="true"[^<]*?>/g) ?? []).some((tag) => !/\b(app|mc)ModalFocus\b/.test(tag)),
    );
    expect(templates.length).toBeGreaterThanOrEqual(fewest('templates'));
    expect(loose).toEqual([]);
  });
});
