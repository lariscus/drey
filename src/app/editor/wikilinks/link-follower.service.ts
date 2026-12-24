import { Injectable, inject } from '@angular/core';
import { EditorService } from '../../services/editor.service';
import type { OpenDoc } from '../../services/open-doc';
import { WikilinkService } from './wikilink.service';

/**
 * Follows a Markdown link of the document `from`: a web or mail address goes to its program, a `file:` link to the
 * document where it lies outside the vault (ADR-0066), a path and a `#heading` to the note. Any other scheme is left
 * alone.
 */
@Injectable({ providedIn: 'root' })
export class LinkFollower {
  private readonly editor = inject(EditorService);
  private readonly wikiLinks = inject(WikilinkService);

  follow(href: string, from: Pick<OpenDoc, 'key' | 'vaultId' | 'path' | 'bufferContent'> | null): void {
    const raw = href.trim();
    if (/^(https?:|mailto:)/i.test(raw)) {
      void window.dreyApi.openExternal(raw);
      return;
    }
    if (/^file:/i.test(raw)) {
      window.dreyApi.openLocalDocument(raw).catch((err: unknown) => this.editor.error.set(err instanceof Error ? err.message : String(err)));
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) {
      return;
    }
    void this.wikiLinks.openMarkdownLink(raw, from);
  }
}
