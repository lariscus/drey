// i18n: catalog
/**
 * A `map` block, drawn (ADR-0229): its places as a numbered list, and above it, once the owner asked for it, the map.
 * Plain DOM, for a note and for an answer alike; its look is `place-map.css`, on the app's tokens. Nothing is asked of
 * the network before `host.isShown()` says so.
 */
import { placeAddress, placesOf, readPlaces, type PlaceGroup, type WrongLine } from '../../../../shared/place-map';
import { mapCanvas } from './map-canvas';
import { element, numberMark, outsideLink, type PlaceMapHost } from './map-parts';

export type { PlaceMapHost } from './map-parts';

/** `resized`: the block has another height now. */
export function createPlaceMap(source: string, host: PlaceMapHost, resized: () => void = () => undefined): HTMLElement {
  const list = readPlaces(source);
  const places = placesOf(list);
  const root = element('div', 'map-block');
  const top = element('div', 'map-top');
  root.append(top, listOf(list.groups, host), ...list.wrong.map((line) => wrongLine(line, host)));
  if (places.length === 0) {
    root.append(element('p', 'map-wrong', host.t('map.no_places')));
    return root;
  }
  let shown: boolean | null = null;
  const draw = (): void => {
    const now = host.isShown();
    if (now && shown === true) {
      return; // it stands already, where the owner moved it
    }
    if (!now) {
      host.hidden(source);
    }
    top.replaceChildren(now ? mapCanvas(source, list.groups, host) : ask(host));
    if (shown !== null) {
      resized();
    }
    shown = now;
  };
  draw();
  host.watch(root, draw);
  return root;
}

/** The two buttons, and who learns what. */
function ask(host: PlaceMapHost): HTMLElement {
  const bar = element('div', 'map-ask');
  const show = button(host.t('map.show'), () => host.show());
  const always = button(host.t('map.always'), () => host.alwaysRefusal() === null && host.showAlways());
  always.classList.add('quiet');
  const refusal = host.alwaysRefusal();
  if (refusal !== null) {
    always.setAttribute('aria-disabled', 'true');
    always.title = refusal;
  }
  bar.append(show, always, element('span', 'map-learns', host.t('map.learns')));
  return bar;
}

function button(label: string, press: () => void): HTMLButtonElement {
  const node = element('button', 'btn', label);
  node.type = 'button';
  node.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    press();
  });
  return node;
}

function listOf(groups: readonly PlaceGroup[], host: PlaceMapHost): HTMLElement {
  const root = element('div', 'map-list');
  for (const group of groups) {
    const node = element('div', 'map-group');
    if (group.name !== null) {
      node.append(element('div', 'map-group-name', group.name));
    }
    for (const place of group.places) {
      const row = outsideLink(host, 'map-place', placeAddress(place));
      row.title = host.t('map.open_place');
      row.append(numberMark(place, group), element('span', 'map-name', place.name));
      node.append(row);
    }
    root.append(node);
  }
  return root;
}

const wrongLine = ({ line, text }: WrongLine, host: PlaceMapHost): HTMLElement => element('p', 'map-wrong', host.t('map.wrong_line', { line, text }));
