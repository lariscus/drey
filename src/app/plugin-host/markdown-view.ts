import { ApplicationRef, ComponentRef, EnvironmentInjector, Injector, createComponent } from '@angular/core';
import { textColourAt, type TextColour } from '@markdown-surface/text-colour';
import type { ToolbarAction } from '@markdown-surface/toolbar-commands';
import type { MarkdownFormatAction, MarkdownViewHandle, MarkdownViewOptions } from '../../../shared/plugin-api/renderer';
import { MarkdownToolbar } from '../editor/markdown-toolbar';
import { MarkdownSurface } from '../editor/markdown-surface/markdown-surface';

/** The editor strip's reducer behind each SDK action (SDK 1.57). */
const FORMAT_ACTIONS: Readonly<Record<MarkdownFormatAction, ToolbarAction>> = {
  bold: { kind: 'wrap', marker: '**' },
  italic: { kind: 'wrap', marker: '*' },
  heading: { kind: 'heading', level: 2 },
  bullet: { kind: 'list', style: 'bullet' },
  task: { kind: 'list', style: 'task' },
  code: { kind: 'fence' },
};

/**
 * `ui.createMarkdownView` (SDK 1.30): the host's own Markdown surface,
 * instantiated outside any template and handed to a plugin as a plain
 * element. It needs a host element, the root environment (the surface's
 * services are root-provided) and one change-detection pass so its
 * CodeMirror view exists before the first `setContent`.
 */
export function mountMarkdownView(injector: Injector, opts: MarkdownViewOptions): MarkdownViewHandle {
  const element = document.createElement('div');
  // A document view (not the compact prompt box) keeps the note editor's readable column: styles.css.
  element.className = opts.compact === true ? 'plugin-markdown-view' : 'plugin-markdown-view plugin-markdown-document';
  element.style.display = 'flex';
  element.style.flexDirection = 'column';
  element.style.minHeight = '0';

  const ref = createComponent(MarkdownSurface, {
    environmentInjector: injector.get(EnvironmentInjector),
    hostElement: element,
  });
  ref.setInput('mode', opts.mode ?? 'live');
  ref.setInput('compact', opts.compact === true);
  ref.setInput('submitOnEnter', opts.submitOnEnter !== false);
  ref.setInput('placeholder', opts.placeholder ?? '');
  const appRef = injector.get(ApplicationRef);
  appRef.attachView(ref.hostView);
  ref.changeDetectorRef.detectChanges();

  const surface = ref.instance;
  const subscriptions = [
    surface.docChanged.subscribe((text) => opts.onChange?.(text)),
    surface.submitRequested.subscribe((text) => opts.onSubmit?.(text)),
  ];
  if (opts.content !== undefined && opts.content !== '') {
    surface.loadDocument(opts.content);
  }
  if (opts.readOnly === true) {
    surface.setEditable(false);
  }

  // The note editor's own formatting toolbar (req-444), wired to this surface the way `app-editor` wires its own.
  let toolbarRef: ComponentRef<MarkdownToolbar> | null = null;
  if (opts.toolbar === true) {
    toolbarRef = createComponent(MarkdownToolbar, { environmentInjector: injector.get(EnvironmentInjector) });
    toolbarRef.setInput('pluginButtons', false);
    // req-530: like the note editor's, it fills the room its row leaves and moves what does not fit into … (req-468).
    toolbarRef.setInput('fill', true);
    toolbarRef.setInput('currentLine', () => surface.caretLine());
    // req-445: the colour picker marks the colour at the selection, as the note editor's does.
    toolbarRef.setInput('currentColour', (): TextColour | null => {
      const view = surface.view;
      if (view === undefined) {
        return null;
      }
      const { from, to } = view.state.selection.main;
      return textColourAt(view.state.doc.toString(), from, to);
    });
    subscriptions.push(
      toolbarRef.instance.action.subscribe((action) => surface.applyToolbarAction(action)),
      toolbarRef.instance.emojiPick.subscribe(() => surface.openEmojiPicker()),
      toolbarRef.instance.clearFormatting.subscribe(() => surface.eraseFormattingAtSelection()),
    );
    appRef.attachView(toolbarRef.hostView);
    toolbarRef.changeDetectorRef.detectChanges();
  }

  let disposed = false;
  return {
    element,
    toolbar: toolbarRef === null ? null : (toolbarRef.location.nativeElement as HTMLElement),
    setContent: (text) => {
      if (!disposed) {
        surface.patchContent(text);
      }
    },
    getContent: () => surface.getContent(),
    setReadOnly: (readOnly) => {
      if (!disposed) {
        surface.setEditable(!readOnly);
      }
    },
    setMode: (mode) => {
      if (!disposed) {
        ref.setInput('mode', mode);
        ref.changeDetectorRef.detectChanges();
      }
    },
    format: (action) => {
      if (!disposed) {
        surface.applyToolbarAction(FORMAT_ACTIONS[action]);
      }
    },
    focus: () => surface.focus(),
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const sub of subscriptions) {
        sub.unsubscribe();
      }
      if (toolbarRef !== null) {
        appRef.detachView(toolbarRef.hostView);
        toolbarRef.destroy();
      }
      appRef.detachView(ref.hostView);
      ref.destroy();
      element.remove();
    },
  };
}
