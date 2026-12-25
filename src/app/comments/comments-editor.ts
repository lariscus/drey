import { inject, Injector } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { reviewMarks } from '@markdown-surface/review-marks';
import { I18nService } from '../i18n';
import { KeybindingService } from '../keybindings';
import { EditorContextMenuRegistry, EditorExtensionRegistry } from '../plugin-host';
import { EditTargetService } from '../services/edit-target.service';
import { CommentsService } from './comments.service';
import { CommentLists } from './documents';
import { mountReviewInlineCard } from './review-inline-cards';
import { mountReviewLane } from './review-lane';

/**
 * Puts the comment highlights on every document surface (ADR-0113),
 * registers *Comment on the selection* (`Mod+Alt+M`) as a command, and —
 * since req-440, in place of the button that floated over a selection — a
 * *Comment* row in the editor's context menu, in its selection group. A base
 * feature that rides the same registries the plugins use, owned by `core`;
 * run once at bootstrap. The surface builds the extension once and keeps it
 * across tab loads, so which note it shows is read when it matters.
 *
 * req-831: every surface carries the lane beside the text (`review-lane` of the Markdown surface); the host
 * decides by the column's width whether it stands (`MarkdownSurface.reviewRoom`). req-832: where the worked
 * column is too narrow for it, the cards stand in the text (`review-inline`) — the Comments panel is gone, and so
 * is the toolbar that floated over a change: the card holds the actions everywhere.
 */
export function registerCommentsEditor(): void {
  const registry = inject(EditorExtensionRegistry);
  const comments = inject(CommentsService);
  const lists = inject(CommentLists);
  const i18n = inject(I18nService);
  const editTarget = inject(EditTargetService);
  const injector = inject(Injector);
  registry.register('core', 'document', (context) => {
    const keyOf = (): string | null => comments.keyFor(context.vaultId(), context.path());
    // The surface's cards in the lane, once the lane stood.
    let cards: ReturnType<typeof mountReviewLane> | null = null;
    return reviewMarks({
      // A plugin's document has no key; its page hears the click itself.
      onActivate: (id) => (keyOf() === null ? undefined : comments.activate(id)),
      onMapped: (view, _marks, changes) => comments.onMapped(view, changes),
      attach: (view) => (lists.viewPlace(view) === null ? comments.attach(view, keyOf) : () => undefined),
      lane: {
        onHover: (id) => comments.hover(keyOf(), id),
        onLayout: (layout) => cards?.setLayout(layout),
        mount: (host, view) => {
          const mounted = mountReviewLane(injector, host, view, keyOf);
          cards = mounted;
          return () => {
            mounted.dispose();
            if (cards === mounted) {
              cards = null;
            }
          };
        },
      },
      // D-278: no `onHover` where the cards stand in the text — marking a change moves the lines, and what the
      // pointer rests on with them; there a click marks.
      inline: {
        mountCard: (dom, id, view) => lists.viewPlace(view)?.mountCard(dom, id) ?? mountReviewInlineCard(injector, dom, id, view, keyOf),
      },
    });
  });
  // D-179: the field to type into opens at the passage — in the lane, or in the text under it (req-832, board G, H).
  const addComment = (view: EditorView): void => {
    if (!lists.start(view.dom)) {
      comments.commentOnSelection(view);
    }
  };
  inject(KeybindingService).register({
    id: 'comments.add',
    label: i18n.t('comments.command.add'),
    keybinding: 'Mod+Alt+M',
    run: () => {
      const view = editTarget.view;
      if (!lists.start() && view !== null) {
        addComment(view);
      }
    },
  });
  inject(EditorContextMenuRegistry).register(
    (target) => {
      const host = target.surface === 'editor' ? target.target.closest('.cm-editor') : null;
      const view = host === null ? null : EditorView.findFromDOM(host as HTMLElement);
      if (view === null || !(comments.canCommentAt(view) || lists.canStart(view))) {
        return [];
      }
      return [{ label: i18n.t('comments.menu.add'), icon: 'message-square', commandId: 'comments.add', group: 'selection', run: () => addComment(view) }];
    },
    { head: true },
  );
}
