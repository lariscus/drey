import { inject, Injectable, Injector } from '@angular/core';
import type { EditorView } from '@codemirror/view';
import type { CommentPort } from '@cards/change-report';
import type { CommentListHandle, CommentListSpec, CommentsHere } from '../../../../shared/plugin-api/renderer';
import { I18nService } from '../../i18n';
import { EditTargetService } from '../../services/edit-target.service';
import { ToastService } from '../../states';
import { CARD_COMMENTS } from '../card-comments';
import { DocumentCommentList } from './comment-list';
import { CommentPage } from './comment-page';
import { ReportPlace } from './report-place';
import { ViewPlace } from './view-place';

interface Made {
  readonly list: DocumentCommentList;
  readonly page: CommentPage;
}

/**
 * The comment lists of the plugins' documents (ADR-0163): makes them for `api.ui.createCommentList`, ties a Markdown
 * view or a report to one, and knows in which of them the user has selected something.
 */
@Injectable({ providedIn: 'root' })
export class CommentLists {
  private readonly injector = inject(Injector);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly editTarget = inject(EditTargetService);
  private readonly made = new Map<CommentListHandle, Made>();
  private readonly views = new WeakMap<EditorView, ViewPlace>();

  create(spec: CommentListSpec): CommentListHandle {
    const list = new DocumentCommentList(spec, () => this.toasts.show({ text: this.i18n.t('comments.not_kept'), kind: 'error' }));
    const page = new CommentPage(list, Injector.create({ parent: this.injector, providers: [{ provide: CARD_COMMENTS, useValue: list }] }));
    const handle: CommentListHandle = {
      page: (content) => {
        page.show(content);
        return page.element;
      },
      update: (threads) => list.update(threads),
      start: ({ part, heading } = { part: '', heading: '' }) => list.begin({ part, heading, quote: '' }),
      showResolved: (on) => list.showResolved.set(on),
      reveal: (thread) => list.revealPlace(thread),
      dispose: () => {
        if (this.made.delete(handle)) {
          page.dispose();
        }
      },
    };
    this.made.set(handle, { list, page });
    return handle;
  }

  /** Lets a Markdown view take comments. `inText`: the surface gives the cards room in its text, or takes it back. */
  tieView(view: EditorView, element: HTMLElement, { list, part, heading }: CommentsHere, inText: (on: boolean) => void): { moved(): void; dispose(): void } {
    const { page } = this.madeOf(list);
    const place = new ViewPlace(element, view, { part, heading }, inText);
    this.views.set(view, place);
    const leave = page.add(place);
    return {
      moved: () => page.schedule(),
      dispose: () => {
        this.views.delete(view);
        leave();
      },
    };
  }

  /** Lets a report take comments: it is made with `port`, and `at` hears what it is drawn into. */
  tieReport({ list, part }: Pick<CommentsHere, 'list' | 'part'>): { readonly port: CommentPort; at(element: HTMLElement): void; dispose(): void } {
    const made = this.madeOf(list);
    const port = new ReportPlace(part, () => made.page.schedule(), (target) => made.list.begin(target));
    return { port, at: (element) => (port.element = element), dispose: made.page.add(port) };
  }

  viewPlace(view: EditorView): ViewPlace | null {
    return this.views.get(view) ?? null;
  }

  /** Whether something is selected that takes a comment of a list. */
  canStart(view: EditorView): boolean {
    return (this.viewPlace(view)?.selected() ?? null) !== null;
  }

  /** Opens the field at what is selected on one of the pages; false when the selection is somewhere else. */
  start(from: Node | null = this.selectedNode()): boolean {
    for (const { list, page } of this.made.values()) {
      const target = page.placeAt(from)?.selected() ?? null;
      if (target !== null) {
        list.begin(target);
        return true;
      }
    }
    return false;
  }

  private selectedNode(): Node | null {
    const selection = getSelection();
    return selection === null || selection.isCollapsed ? (this.editTarget.view?.dom ?? null) : selection.anchorNode;
  }

  private madeOf(handle: CommentListHandle): Made {
    const made = this.made.get(handle);
    if (made === undefined) {
      // Disposed, or not made here: an error of the plugin's code.
      throw new Error('comment-list.unknown');
    }
    return made;
  }
}
