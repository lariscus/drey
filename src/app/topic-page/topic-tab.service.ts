import { ApplicationRef, EnvironmentInjector, Injectable, createComponent, effect, inject, untracked } from '@angular/core';
import { I18nService } from '../i18n';
import { KeybindingService } from '../keybindings';
import { DocKindRegistry } from '../plugin-host';
import { EditorService } from '../services/editor.service';
import { TopicDrafts } from './topic-drafts';
import { TOPIC_DOC_KIND, topicKey, topicOf, topicOfKey } from './topic-key';
import { TopicSession } from './topic-session';

/**
 * The topic page as a tab: a base doc kind like Settings, one tab per topic. `topic.open` with `{ tag }` opens it, which
 * is what a click on a tag sends. A page's session lives as long as its tab, so it keeps its place when the tab moves to
 * another area or another tab was in front. The page itself is loaded with the first one that is opened.
 */
@Injectable({ providedIn: 'root' })
export class TopicTabService {
  private readonly editor = inject(EditorService);
  private readonly appRef = inject(ApplicationRef);
  private readonly environment = inject(EnvironmentInjector);
  private readonly drafts = inject(TopicDrafts);
  private readonly sessions = new Map<string, TopicSession>();

  constructor() {
    inject(DocKindRegistry).register({
      kind: TOPIC_DOC_KIND,
      serialize: () => null,
      restore: (path) => this.show(topicOfKey(path)),
      statusText: (path) => `#${topicOfKey(path) ?? ''}`,
      mount: (el, path) => this.mount(el, path),
      onFocused: (path, focused) => void (focused && this.sessions.get(path)?.compare()),
    });
    inject(KeybindingService).register({
      id: 'topic.open',
      label: inject(I18nService).t('topic.command.open'),
      hidden: true,
      run: (payload) => this.open(topicOf((payload as { tag?: unknown } | undefined)?.tag)),
    });
    window.dreyApi?.onSearchChanged(() => this.sessions.forEach((session) => session.notesChanged()));
    effect(() => {
      const open = new Set(this.editor.openDocs().map(({ key }) => key));
      untracked(() => this.dropClosed(open));
    });
  }

  /** Opens the topic's page, or goes to it and reads it anew. */
  open(topic: string | null): void {
    const session = topic === null ? undefined : this.sessions.get(topicKey(topic));
    if (session !== undefined) {
      session.wantsFocus = true;
      void session.load();
    }
    this.show(topic);
  }

  private show(topic: string | null): void {
    if (topic !== null) {
      this.editor.addPluginDoc(TOPIC_DOC_KIND, topicKey(topic), `#${topic}`);
    }
  }

  private dropClosed(open: ReadonlySet<string>): void {
    for (const [key, session] of [...this.sessions]) {
      if (!open.has(key)) {
        session.close();
        this.sessions.delete(key);
      }
    }
  }

  private mount(el: HTMLElement, path: string): () => void {
    const topic = topicOfKey(path);
    if (topic === null) {
      return () => undefined;
    }
    const session = this.sessions.get(path) ?? new TopicSession(topic, window.dreyApi, this.drafts);
    this.sessions.set(path, session);
    void session.comeBack();
    const host = document.createElement('app-topic-page');
    el.append(host);
    let drop = (): void => undefined;
    let isMounted = true;
    void import('./topic-page').then(({ TopicPageView }) => {
      if (isMounted) {
        const ref = createComponent(TopicPageView, { environmentInjector: this.environment, hostElement: host });
        ref.setInput('session', session);
        this.appRef.attachView(ref.hostView);
        ref.changeDetectorRef.detectChanges();
        drop = () => {
          this.appRef.detachView(ref.hostView);
          ref.destroy();
        };
      }
    });
    return () => {
      isMounted = false;
      drop();
      host.remove();
    };
  }
}
