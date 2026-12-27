import { Injectable, inject } from '@angular/core';
import { holdsChange, type OpenTabChange, type OpenTabOutcome } from '../../../shared/change-in-tab';
import { OpenDocBuffer, OpenDocsReply, OpenDocsRequest } from '../../../shared/ipc-api';
import { CommentsService } from '../comments';
import { DocKindRegistry } from '../plugin-host';
import { EditorService } from './editor.service';
import { OpenDoc, docKey, isDirty } from './open-doc';

/**
 * Renderer side of the open-documents bridge (milestone 78, ADR-0071):
 * answers what the vault tools in main ask about open tabs. A tool reads
 * the buffer of an open file instead of the file on disk, and a change to
 * an open file is made to its tab, saved from there or
 * left unsaved.
 *
 * Instantiated once from `App`; the subscription lives for the app's
 * lifetime, so there is no teardown.
 */
@Injectable({ providedIn: 'root' })
export class OpenDocsBridgeService {
  private readonly editor = inject(EditorService);
  private readonly comments = inject(CommentsService);
  private readonly kinds = inject(DocKindRegistry);

  private started = false;

  start(): void {
    if (this.started || typeof window === 'undefined' || !window.dreyApi?.onOpenDocsRequest) {
      return;
    }
    this.started = true;
    window.dreyApi.onOpenDocsRequest((request) => void this.answer(request));
  }

  private async answer(request: OpenDocsRequest): Promise<void> {
    let reply: OpenDocsReply = {};
    try {
      reply = await this.handle(request);
    } catch {
      // An unanswerable request reads as "not open": the tool falls back to the file.
    } finally {
      await window.dreyApi?.replyOpenDocs?.(request.id, reply);
    }
  }

  /** Exposed for the spec; `answer` wraps it with the reply round trip. */
  async handle(request: OpenDocsRequest): Promise<OpenDocsReply> {
    switch (request.kind) {
      case 'peek': {
        const doc = this.vaultDoc(request.vaultId, request.path);
        return { buffers: doc === null ? [] : [{ ...toBuffer(doc), ...this.changesOf(doc) }] };
      }
      case 'dirty': {
        const unsaved = this.editor.openDocs().filter(isDirty);
        const external = unsaved.filter((doc) => doc.kind === 'text' && doc.external === true).map((doc) => doc.path);
        return { buffers: unsaved.filter(isVaultText).map(toBuffer), ...(external.length > 0 ? { external } : {}) };
      }
      case 'apply': {
        const doc = this.vaultDoc(request.vaultId, request.path);
        // The question for the tab's text answered `\n` line ends.
        if (doc === null || doc.bufferContent.replace(/\r\n/g, '\n') !== request.before) {
          return { outcome: 'refused' };
        }
        return { outcome: request.save ? await this.saveChange(doc.key, request) : this.putChange(doc.key, request) };
      }
      case 'relink': {
        const doc = this.vaultDoc(request.vaultId, request.path);
        return { applied: doc !== null && this.editor.relinkBuffer(doc.key, request.replacements) };
      }
      case 'settle':
        return { settled: await this.kinds.settle({ vaultId: request.vaultId, path: request.path }) };
      case 'moved':
        this.editor.retargetTabs(
          docKey(request.vaultId, request.from),
          docKey(request.vaultId, request.to),
        );
        return {};
      case 'closed':
        this.editor.closeTabsUnder(request.vaultId, request.path);
        return {};
    }
  }

  /** One buffer change, like any other programmatic edit: unsaved. */
  private putChange(key: string, { after }: OpenTabChange): OpenTabOutcome {
    this.editor.updateBuffer(key, after);
    return this.editor.docFor(key)?.bufferContent === after ? 'unsaved' : 'refused';
  }

  /**
   * The change made in the tab and saved from there. A clean tab proves nothing: the save also ends clean when the
   * version on disk was taken instead, so the saved text is looked at.
   */
  private async saveChange(key: string, { before, after, origin, reveal }: OpenTabChange & { origin: string; reveal: boolean }): Promise<OpenTabOutcome> {
    if (!(await this.editor.applyRewrite(key, after, { origin, reveal }))) {
      return 'refused';
    }
    const tab = this.editor.docFor(key);
    if (tab === null) {
      return 'unanswered'; // closed while it was saved: nothing here tells what was written
    }
    if (before === after) {
      return isDirty(tab) ? 'unsaved' : 'saved';
    }
    if (holdsChange(tab.savedContent, before, after)) {
      return 'saved';
    }
    return holdsChange(tab.bufferContent, before, after) ? 'unsaved' : 'undone';
  }

  /** D-279: where the tab holds the open changes of its note, when its comments are loaded. */
  private changesOf(doc: OpenDoc): Pick<OpenDocBuffer, 'changes'> {
    const held = this.comments.loadedFor(doc.key)?.editorPlaces();
    return held === undefined || held.size === 0 ? {} : { changes: Object.fromEntries(held) };
  }

  /**
   * The open text tab of a vault file. A daily-note draft counts: the tab
   * shows its text, the assistant is handed that text, and a change saved
   * from the tab is what creates the file.
   */
  private vaultDoc(vaultId: string, path: string): OpenDoc | null {
    const doc = this.editor.docFor(docKey(vaultId, path));
    if (doc === null) {
      return null;
    }
    // An empty vault id names a tab that was never saved: its key is its name.
    return (vaultId === '' ? isUnsavedTab(doc) : isVaultText(doc)) ? doc : null;
  }
}

function isVaultText(doc: OpenDoc): boolean {
  return (
    doc.kind === 'text' &&
    doc.vaultId !== null &&
    doc.external !== true &&
    doc.help === undefined &&
    doc.askOnSave !== true
  );
}

/** A text tab that belongs to no vault and to no file elsewhere. */
function isUnsavedTab(doc: OpenDoc): boolean {
  return (
    doc.kind === 'text' && doc.vaultId === null && doc.external !== true && doc.help === undefined
  );
}

function toBuffer(doc: OpenDoc): OpenDocBuffer {
  return {
    vaultId: doc.vaultId ?? '',
    path: doc.path,
    content: doc.bufferContent,
    dirty: isDirty(doc),
  };
}
