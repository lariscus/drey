import { describe, expect, it } from 'vitest';
import { i18n } from '../i18n';
import { afterWriteLine, afterWriteReason } from './after-write-line';

/** D-314 and its reviews: the words beside a written answer whose later steps failed. */
describe('the after-write line', () => {
  const t = i18n.t.bind(i18n);

  it('is none when nothing failed', () => {
    expect([afterWriteLine(undefined, t), afterWriteLine([], t)]).toEqual([null, null]);
  });

  it('names each step in the catalog’s words, with its reason when it has one', () => {
    expect(afterWriteReason([{ step: 'manifest', reason: 'disk full' }, { step: 'seen-document' }], t)).toBe(
      `${t('conversation.after_write.manifest')}: disk full; ${t('conversation.after_write.seen_document')}`,
    );
  });

  it('says that a change the turn proposed was not added when its detail could not reach the window', () => {
    expect(afterWriteLine([{ step: 'detail' }], t)).toContain('a change it proposed was not added');
  });
});
