import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { layOutSystem } from '../../shared/functions/level-layout';
import type { Part, SystemLink, SystemPicture } from '../../shared/functions/system-picture';
import { button, el } from '../dom';
import { canvasOf, labelNode, stand } from '../functions/canvas-parts';

export type ChosenPart = { readonly kind: 'part'; readonly name: string } | { readonly kind: 'link'; readonly id: string };

/** The whole project as it is on screen. */
export interface ShownSystem {
  readonly picture: SystemPicture;
  readonly chosen: ChosenPart | null;
}

const isLink = (chosen: ChosenPart | null, { id }: SystemLink): boolean => chosen?.kind === 'link' && chosen.id === id;

/** What stands on a line: `257 files`, `146 asks`. */
export const countText = ({ i18n }: DreyPluginApi, { kind, count }: SystemLink): string => i18n.t(kind === 'asks' || kind === 'tells' ? `architecture.system.${kind}_count` : 'architecture.system.files', { n: count });

export const sizeText = ({ i18n }: DreyPluginApi, { files, lines }: Part): string => i18n.t('architecture.system.size', { files, lines });

/** Draws the parts and what goes between them; a quiet connection only while it is picked. */
export function drawSystem(api: DreyPluginApi, { picture, chosen }: ShownSystem, room: number, choose: (chosen: ChosenPart) => void): HTMLElement {
  const { t } = api.i18n;
  const links = new Map(picture.links.filter((link) => !link.isQuiet || isLink(chosen, link)).map((link) => [link.id, link]));
  const routes = [...links.values()].map((link) => ({ id: link.id, from: link.from, to: link.to, text: countText(api, link), second: link.kind !== 'imports', strong: !link.isQuiet, tone: isLink(chosen, link) ? ('lit' as const) : ('way' as const) }));
  const layout = layOutSystem(picture, room, routes);
  const root = canvasOf(layout, []);
  for (const part of picture.parts) {
    const node = button('function-box', () => choose({ kind: 'part', name: part.name }), el('strong', '', part.name), el('span', 'function-part-does', part.does), el('span', 'function-box-file', sizeText(api, part)));
    node.classList.add('is-part');
    node.title = part.folders.join(', ');
    node.dataset['architectureKey'] = `part|${part.name}`;
    node.setAttribute('aria-pressed', String(chosen?.kind === 'part' && chosen.name === part.name));
    root.append(stand(node, layout.boxes.get(part.name)!));
  }
  for (const { route, label } of layout.lines) {
    const link = links.get(route.id)!;
    const how = t(`architecture.system.${link.kind}`);
    const tip = t('architecture.reach.said', { from: link.from, to: link.to, label: route.text, how });
    root.append(stand(labelNode({ key: `link|${link.id}`, name: route.text, second: link.kind === 'imports' ? null : how, tip, marks: null, isWeak: false, isPressed: isLink(chosen, link) }, () => choose({ kind: 'link', id: link.id })), label));
  }
  return root;
}
