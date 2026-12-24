/**
 * The result of a chat Ask-mode turn.
 */

/**
 * Which confirmation preview a template's result needs:
 * `'localized'` -> inline line-level diff of just the affected lines
 * (checking off a task, merging a couple of frontmatter tags);
 * `'document'` -> side-by-side before/after (a whole-document rewrite,
 * where a line diff carries no meaning).
 */
export type ActionResultKind = 'localized' | 'document';

export type AskOutcome =
  | { kind: 'answer'; text: string }
  | {
      kind: 'edit';
      previewStyle: ActionResultKind;
      before: string;
      after: string;
      summary: string;
    };
