import { WidgetType, type EditorView } from '@codemirror/view';
import { createPlaceMap, type PlaceMapHost } from '../place-map/place-map';
import { appendTools, ignoreWidgetEvent, makeEditButton } from './widget-chrome';

/** The places of a ` ```map ` fence in its place, as a Mermaid fence is drawn: the caret in it brings the text back. */
export class MapWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly host: PlaceMapHost,
  ) {
    super();
  }

  override eq(other: MapWidget): boolean {
    return other.source === this.source && other.host.key === this.host.key;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'lp-map';
    wrap.append(createPlaceMap(this.source, this.host, () => view.requestMeasure()));
    appendTools(wrap).appendChild(makeEditButton());
    return wrap;
  }

  override ignoreEvent(event: Event): boolean {
    return ignoreWidgetEvent(event);
  }
}
