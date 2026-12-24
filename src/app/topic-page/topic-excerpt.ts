import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, effect, inject, input, output, signal, viewChild } from '@angular/core';
import type { TopicEntry } from '../../../shared/ipc-api';
import { MarkdownSurface } from '../editor/markdown-surface/markdown-surface';
import { LinkFollower, WikilinkService } from '../editor/wikilinks';
import { docKey } from '../services/open-doc';

/** An entry is drawn while it is this close to the visible part of the page. */
const DRAW_AHEAD = '800px 0px';

/**
 * The text of one entry as the reading view shows it: the editor's own Markdown surface, read only, with the note it
 * comes from as its document, so pictures and links lead where they lead there. Drawn when it comes near the window: a
 * page of many entries opens as fast as one of few.
 */
@Component({
  selector: 'app-topic-excerpt',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MarkdownSurface],
  template: `
    @if (near()) {
      <app-markdown-surface
        mode="view"
        [compact]="true"
        [submitOnEnter]="false"
        [readOnly]="true"
        [languageFilename]="entry().path"
        [docVaultId]="entry().vaultId"
        [onLinkActivate]="followLink"
        [onWikilinkActivate]="followWikilink"
      />
    }
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class TopicExcerpt {
  readonly entry = input.required<TopicEntry>();
  /** What a screen reader calls the text. */
  readonly label = input.required<string>();
  /** The text stands there now, or its height changed. */
  readonly drawn = output<void>();

  protected readonly near = signal(false);
  private readonly surface = viewChild(MarkdownSurface);
  private readonly links = inject(LinkFollower);
  private readonly wikiLinks = inject(WikilinkService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const watch = new IntersectionObserver(
        (seen) => {
          if (seen.some(({ isIntersecting }) => isIntersecting)) {
            watch.disconnect();
            this.near.set(true);
          }
        },
        { root: this.host.nativeElement.closest('.topic-scroll'), rootMargin: DRAW_AHEAD },
      );
      watch.observe(this.host.nativeElement);
      destroyed.onDestroy(() => watch.disconnect());
    });
    effect((onCleanup) => {
      const surface = this.surface();
      const { path, vaultId, text } = this.entry();
      if (surface?.view === undefined) {
        return;
      }
      surface.setDocumentIdentity({ path, vaultId, assetBase: null });
      surface.loadDocument(text);
      surface.view.contentDOM.setAttribute('aria-label', this.label());
      const watch = new ResizeObserver(() => this.drawn.emit());
      watch.observe(surface.view.contentDOM);
      onCleanup(() => watch.disconnect());
    });
  }

  protected readonly followLink = (href: string): void => {
    const { path, vaultId } = this.entry();
    // A `#heading` alone means the note, not this part of it.
    const target = href.startsWith('#') ? `${encodeURIComponent(path.slice(path.lastIndexOf('/') + 1))}${href}` : href;
    this.links.follow(target, { key: docKey(vaultId, path), vaultId, path, bufferContent: '' });
  };

  protected readonly followWikilink = (target: string, anchor: string | null): void => {
    void this.wikiLinks.open(target, anchor, this.entry().vaultId, this.entry().path);
  };
}
