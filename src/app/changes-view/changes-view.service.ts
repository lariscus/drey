import { Injectable, inject } from '@angular/core';
import type { EditorView } from '@codemirror/view';
import { showChanges, type ChangesConfig, type ChangesMode } from '@markdown-surface/changes';
import { showProposals, type ProposalsConfig, type ShownProposals } from '@markdown-surface/changes/proposals';
import type { ChangedPlace } from '../../../shared/change-blocks';
import { I18nService } from '../i18n';

/** What a note shows of its changes; whoever keeps the text before compares and passes it in. */
export interface NoteChanges {
  /** The text the places were found in; a surface that holds another one shows nothing until it is told anew. */
  readonly now: string;
  readonly places: readonly ChangedPlace[];
  readonly mode: ChangesMode;
  /** The button at one place was pressed. */
  undo(id: string): void;
}

/** What waits for his word in a note; whoever keeps it finds the places and does what a press asks for. */
export interface NoteProposals extends ShownProposals {
  /** As in {@link NoteChanges}. */
  readonly now: string;
  accept(id: string): void;
  reject(id: string): void;
  take(id: string, answer: number): void;
  resolve(id: string): void;
}

/**
 * Draws the changes of a note and what waits in it into every surface that shows it (approved pictures 01 to 03). It
 * knows neither where the texts come from nor what a press does.
 */
@Injectable({ providedIn: 'root' })
export class ChangesViewService {
  private readonly i18n = inject(I18nService);
  private readonly shown = new Map<string, NoteChanges>();
  private readonly waiting = new Map<string, NoteProposals>();
  /** Every surface, with how to read which note it shows: the tab can change under it. */
  private readonly views = new Map<EditorView, () => string | null>();

  /** Shows the changes of the note with this tab key, or stops (`null`). Call it again after every edit of the note. */
  show(key: string, changes: NoteChanges | null): void {
    if (changes === null) {
      this.shown.delete(key);
    } else {
      this.shown.set(key, changes);
    }
    for (const [view, keyOf] of this.views) {
      if (keyOf() === key) {
        this.push(view, changes);
      }
    }
  }

  /** The same for what waits in the note. */
  showProposals(key: string, proposals: NoteProposals | null): void {
    if (proposals === null) {
      this.waiting.delete(key);
    } else {
      this.waiting.set(key, proposals);
    }
    for (const [view, keyOf] of this.views) {
      if (keyOf() === key) {
        this.pushProposals(view, proposals);
      }
    }
  }

  /** A surface came up, or a document was loaded into it. Returns its detach. */
  attach(view: EditorView, keyOf: () => string | null): () => void {
    this.views.set(view, keyOf);
    // Not inside the view's own construction: a dispatch there is refused.
    setTimeout(() => {
      const key = this.views.has(view) ? keyOf() : null;
      const changes = key === null ? undefined : this.shown.get(key);
      if (changes !== undefined) {
        this.push(view, changes);
      }
      const proposals = key === null ? undefined : this.waiting.get(key);
      if (proposals !== undefined) {
        this.pushProposals(view, proposals);
      }
    });
    return () => this.views.delete(view);
  }

  /** The drawing's words and its one action, for a surface that shows the note `keyOf` names. */
  config(keyOf: () => string | null): ChangesConfig {
    return {
      labels: {
        before: this.i18n.t('changes.before'),
        now: this.i18n.t('changes.now'),
        added: this.i18n.t('changes.added'),
        removed: this.i18n.t('changes.removed'),
        undo: (column) => (column === null ? this.i18n.t('changes.undo') : this.i18n.t('changes.undo_column', { column })),
      },
      onUndo: (id) => this.shown.get(keyOf() ?? '')?.undo(id),
    };
  }

  proposalsConfig(keyOf: () => string | null): ProposalsConfig {
    const note = (): NoteProposals | undefined => this.waiting.get(keyOf() ?? '');
    return {
      labels: {
        note: this.i18n.t('proposals.note'),
        proposed: this.i18n.t('proposals.proposed'),
        accept: this.i18n.t('comments.accept'),
        reject: this.i18n.t('comments.reject'),
        take: this.i18n.t('proposals.take'),
        takeGone: this.i18n.t('proposals.moved'),
        resolve: this.i18n.t('proposals.resolve'),
      },
      onAccept: (id) => note()?.accept(id),
      onReject: (id) => note()?.reject(id),
      onTake: (id, answer) => note()?.take(id, answer),
      onResolve: (id) => note()?.resolve(id),
    };
  }

  private pushProposals(view: EditorView, proposals: NoteProposals | null): void {
    showProposals(view, proposals !== null && view.state.doc.toString() === proposals.now ? proposals : null);
  }

  private push(view: EditorView, changes: NoteChanges | null): void {
    const same = changes !== null && view.state.doc.toString() === changes.now;
    showChanges(view, same ? { places: changes.places, mode: changes.mode } : null);
  }
}
