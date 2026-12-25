import type { Block, Connection, Member, Shape } from '../../shared/functions/function-picture';
import { callerKey, insideOf, memberKey, targetKey } from '../../shared/functions/inside';
import { layOutInside } from '../../shared/functions/level-layout';
import type { Shown } from '../../shared/functions/shown';
import { button, el } from '../dom';
import { canvasOf, labelNode, stand, wordsOf } from './canvas-parts';
import { code, foldedUnder } from './panel-parts';
import { fileName, type Acts } from './shown';

export const memberName = ({ name, isMethod }: Pick<Member, 'name' | 'isMethod'>): string => (isMethod ? `${name}()` : name);

/** The component a picture shows from the inside; undefined = none, or it is not in the code any more. */
export const insideBlock = ({ picture, inside }: Shown): Block | undefined => picture.blocks.find(({ name, at }) => name === inside && at !== null);

/** A component from the inside: its members, who comes in and where they go, and what is handed over. */
export function drawInside(acts: Acts, shown: Shown, block: Block, room: number): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const { chosen, picture } = shown;
  const inside = insideOf(picture, block, chosen?.kind === 'member' ? chosen.name : null);
  const { file } = block.at!;
  const layout = layOutInside(`${block.name} ${file}`, inside, room);
  const root = canvasOf(layout, [{ title: block.name, folder: file }]);
  const byName = new Map(picture.blocks.map((one) => [one.name, one]));
  const neighbours = [...inside.callers.map((name) => [name, callerKey(name)] as const), ...inside.targets.map((name) => [name, targetKey(name)] as const)];
  neighbours.forEach(([name, key]) => root.append(stand(neighbourOf(acts, byName.get(name)!, key), layout.boxes.get(key)!)));
  inside.shown.forEach((member) => root.append(stand(memberOf(acts, shown, member), layout.boxes.get(memberKey(member.name))!)));
  const routes = new Map(inside.routes.map((route) => [route.id, route]));
  for (const { route, label } of layout.lines) {
    const { connections } = routes.get(route.id)!;
    const [first] = connections;
    if (first !== undefined) {
      const isPressed = chosen?.kind === 'connection' && connections.some(({ id }) => id === chosen.id);
      root.append(stand(labelNode({ ...wordsOf(acts, first, connections.length), key: `route|${route.id}`, marks: null, isWeak: false, isPressed }, () => acts.show({ chosen: { kind: 'connection', id: first.id } })), label));
    }
  }
  const others = [...inside.others].sort((a, b) => a.line - b.line).map((member) => otherOf(acts, member));
  return [
    root,
    ...(others.length === 0 ? [] : [foldedUnder(acts, others, t('architecture.inside.more', { n: others.length }))]),
    ...(block.members.length === 0 ? [el('p', 'function-quiet', t('architecture.inside.none'))] : []),
    shapesOf(acts, picture.connections.filter(({ to }) => to === block.name)),
  ];
}

const sight = ({ api }: Acts, { isHidden }: Member): string => api.i18n.t(isHidden ? 'architecture.inside.private' : 'architecture.inside.public');

function memberOf(acts: Acts, { chosen }: Shown, member: Member): HTMLElement {
  const { name, line, says } = member;
  const node = button(
    'function-box',
    () => acts.show({ chosen: { kind: 'member', name } }),
    el('span', 'function-member-head', code(memberName(member)), el('span', '', sight(acts, member)), el('span', 'function-member-line', `:${line}`)),
    says === '' ? null : el('span', 'function-member-text', says),
  );
  node.classList.add('is-member');
  node.title = says === '' ? memberName(member) : says;
  node.dataset['architectureKey'] = `member|${name}`;
  node.setAttribute('aria-pressed', String(chosen?.kind === 'member' && chosen.name === name));
  return node;
}

/** Another component of the picture: a click goes into it. */
function neighbourOf(acts: Acts, { name, at }: Block, key: string): HTMLElement {
  const go = (): void => (at === null ? acts.show({ inside: null, chosen: { kind: 'block', name } }) : acts.show({ inside: name, chosen: null }));
  const node = button('function-box', go, el('strong', '', name), at === null ? null : el('span', 'function-box-file is-code', el('span', '', fileName(at.file)), `:${at.line}`));
  node.title = acts.api.i18n.t(at === null ? 'architecture.inside.back' : 'architecture.inside.go', { name });
  node.dataset['architectureKey'] = key;
  return node;
}

function otherOf(acts: Acts, member: Member): HTMLElement {
  const row = button('function-link', () => acts.show({ chosen: { kind: 'member', name: member.name } }), code(memberName(member)), ' ', el('span', 'function-small', sight(acts, member)));
  row.title = member.says;
  return row;
}

const FIELDS = 5;

/** What the picture's connections hand over and get back, each type once. */
function shapesOf(acts: Acts, ins: readonly Connection[]): HTMLElement {
  const { t } = acts.api.i18n;
  const found = new Map<string, { readonly shape: Shape; readonly id: string; readonly isIn: boolean }>();
  const note = (key: string, one: { readonly shape: Shape; readonly id: string; readonly isIn: boolean }): void => void (found.has(key) || found.set(key, one));
  for (const { id, over, back } of ins) {
    over.filter(({ name }) => name !== '').forEach((shape) => note(`in|${shape.name}`, { shape, id, isIn: true }));
    if (back !== null && back.fields.length > 0) {
      note(`out|${back.name}`, { shape: back, id, isIn: false });
    }
  }
  const rows = [...found.values()].map(({ shape: { name, fields }, id, isIn }) => {
    const some = fields.slice(0, FIELDS).map((field) => field.name).join(', ');
    const text = fields.length > FIELDS ? t('architecture.inside.fields_more', { fields: some, n: fields.length - FIELDS }) : some;
    return button('function-link', () => acts.show({ chosen: { kind: 'connection', id } }), el('strong', '', t(isIn ? 'architecture.inside.in' : 'architecture.inside.out', { name })), el('div', 'function-shape', text));
  });
  return el('div', 'function-shapes', ...rows);
}
