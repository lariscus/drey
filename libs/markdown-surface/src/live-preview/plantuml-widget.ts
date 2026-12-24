import { WidgetType } from '@codemirror/view';
import { svgToDataUrl } from './mermaid-widget';
import { appendTools, ignoreWidgetEvent, makeEditButton, makeLensButton, makeStopButton } from './widget-chrome';

/** One render's answer, as the host hands it to the widget. */
export type PlantUmlOutcome =
  | { readonly svg: string }
  /** Java or `plantuml.jar` is missing: the source with the quiet line. */
  | { readonly unavailable: true }
  /** The renderer failed without a diagram: the source with the message. */
  | { readonly error: string }
  | { readonly cancelled: true };

/** A running render the widget can cancel when it leaves the screen or the user stops it. */
export interface PlantUmlJob {
  readonly outcome: Promise<PlantUmlOutcome>;
  cancel(): void;
}

/** The host's PlantUML renderer (req-654c) and the widget's words, from the host's catalog. */
export interface PlantUmlSurface {
  render(source: string): PlantUmlJob;
  readonly messages: {
    readonly rendering: string;
    readonly needsRenderer: string;
    /** `PlantUML: <the error>`. */
    failed(message: string): string;
    readonly stop: string;
  };
}

const jobs = new WeakMap<HTMLElement, PlantUmlJob>();

/**
 * A rendered PlantUML diagram in place of a ` ```plantuml ` / ` ```puml `
 * fence (req-654c) — Mermaid's widget in look and behaviour: Live-Preview
 * only, the caret entering the fence reveals the source, the lens opens the
 * shared viewer. The diagram comes from the host (the main process runs the
 * installed `plantuml.jar`); it is drawn as an `<img>` of the SVG, so nothing
 * in it can run or load. While it renders, a stop button cancels it (no
 * timeout, ADR-0014); without a renderer or on a failure the source shows,
 * with one quiet line saying why. The render is cancelled when the widget
 * leaves the document.
 */
export class PlantUmlWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly surface: PlantUmlSurface,
    readonly onZoom?: (dataUrl: string) => void,
  ) {
    super();
  }

  override eq(other: PlantUmlWidget): boolean {
    return other.source === this.source && other.surface === this.surface;
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'lp-mermaid lp-plantuml';
    const pending = document.createElement('span');
    pending.className = 'lp-mermaid-pending';
    pending.textContent = this.surface.messages.rendering;
    wrap.appendChild(pending);
    const tools = appendTools(wrap);
    tools.appendChild(makeEditButton());
    const job = this.surface.render(this.source);
    jobs.set(wrap, job);
    const stop = makeStopButton(this.surface.messages.stop, () => job.cancel());
    tools.appendChild(stop);
    void job.outcome.then((outcome) => {
      jobs.delete(wrap);
      stop.remove();
      this.show(wrap, outcome);
    });
    return wrap;
  }

  override destroy(dom: HTMLElement): void {
    jobs.get(dom)?.cancel();
    jobs.delete(dom);
  }

  private show(wrap: HTMLElement, outcome: PlantUmlOutcome): void {
    wrap.querySelector('.lp-mermaid-pending')?.remove();
    const tools = wrap.querySelector('.lp-tools');
    if ('svg' in outcome) {
      const result = document.createElement('div');
      result.className = 'lp-mermaid-svg';
      const img = document.createElement('img');
      img.className = 'lp-plantuml-img';
      img.alt = '';
      const dataUrl = svgToDataUrl(outcome.svg);
      img.src = dataUrl;
      result.appendChild(img);
      wrap.insertBefore(result, tools);
      if (this.onZoom) {
        const zoom = this.onZoom;
        tools?.appendChild(makeLensButton(() => zoom(dataUrl), 'lp-mermaid-lens'));
      }
      return;
    }
    // The source, clickable back into the fence like Mermaid's error box.
    const source = document.createElement('pre');
    source.className = 'lp-mermaid-error lp-plantuml-source';
    source.textContent = this.source;
    wrap.insertBefore(source, tools);
    if ('cancelled' in outcome) {
      return; // stopped by the user: the source, nothing to explain
    }
    const note = document.createElement('div');
    note.className = 'lp-plantuml-note';
    note.textContent = 'error' in outcome ? this.surface.messages.failed(outcome.error) : this.surface.messages.needsRenderer;
    wrap.insertBefore(note, tools);
  }

  override ignoreEvent(event: Event): boolean {
    return ignoreWidgetEvent(event);
  }
}
