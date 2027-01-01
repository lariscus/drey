import type { Block, Connection, Member } from '../../shared/functions/function-picture';
import type { Shown } from '../../shared/functions/shown';
import { button, el } from '../dom';
import { memberName } from './inside-canvas';
import { code, connectionLink, documentButton, heading, placeLink, shapesOf, titleOf } from './panel-parts';
import type { Acts } from './shown';

/** Everything about one member: its own comment, what it is given and gives, and who is on its two sides. */
export function drawMember(acts: Acts, { picture }: Shown, block: Block, member: Member): readonly HTMLElement[] {
  const { t } = acts.api.i18n;
  const outs = picture.connections.filter(({ from, calls }) => from === block.name && calls.some((call) => call.member === member.name));
  const ins = picture.connections.filter((one) => one.to === block.name && one.member === member.name);
  const own = (names: readonly string[]): readonly HTMLElement[] =>
    block.members.filter(({ name }) => names.includes(name)).map((one) => button('function-link', () => acts.show({ chosen: { kind: 'member', name: one.name } }), code(memberName(one))));
  const across = (side: 'from' | 'to', list: readonly Connection[]): readonly HTMLElement[] => list.map((one) => connectionLink(acts, one, one[side]));
  const section = (title: string, rows: readonly HTMLElement[]): readonly HTMLElement[] => (rows.length === 0 ? [] : [heading(title), ...rows]);
  return [
    titleOf(el('h2', 'is-code', memberName(member)), t(member.isHidden ? 'architecture.inside.private' : 'architecture.inside.public')),
    el('div', 'function-row', placeLink(acts, { file: member.file ?? block.at!.file, line: member.line })),
    ...(member.says === '' ? [] : [el('p', '', member.says)]),
    ...(member.isMethod && !member.isHidden ? shapesOf(acts, member) : []),
    ...section(t('architecture.inside.calls'), [...own(Object.keys(member.calls)), ...across('to', outs)]),
    ...section(t('architecture.inside.called_by'), [...own(block.members.filter(({ calls }) => Object.hasOwn(calls, member.name)).map(({ name }) => name)), ...across('from', ins)]),
    documentButton(acts, picture.page, [...ins, ...outs].find(({ docLine }) => docLine > 0)?.docLine ?? block.docLine),
  ];
}
