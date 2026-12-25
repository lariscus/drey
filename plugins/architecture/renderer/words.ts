import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Component, Link, Way } from '../shared/picture';

/** The words of the picture. */

export const folderName = ({ i18n }: DreyPluginApi, folder: string): string => (folder === '' ? i18n.t('architecture.picture.top') : folder);

const MARKS = { new: 'architecture.picture.built', changes: 'architecture.picture.changes', goes: 'architecture.picture.goes' } as const;
const STANDINGS = { planned: 'architecture.picture.planned', not_found: 'architecture.picture.not_found', unread: 'architecture.picture.unread' } as const;

/** What stands below the name of a component: what is special about it, else its file. */
export function subOf({ i18n: { t } }: DreyPluginApi, { name, standing, mark, file }: Component): { readonly text: string; readonly isFile: boolean } {
  if (standing === 'unread' && mark === 'new') {
    return { text: t('architecture.picture.planned_unread'), isFile: false };
  }
  if (standing !== 'code') {
    return { text: t(STANDINGS[standing]), isFile: false };
  }
  if (mark !== null) {
    return { text: t(MARKS[mark]), isFile: false };
  }
  const own = file?.slice(file.lastIndexOf('/') + 1) ?? '';
  // Code that belongs to no name stands there as its file already: its folder tells it from others.
  return { text: own === name ? (file?.split('/').slice(0, -1).join('/') ?? '') : own, isFile: true };
}

export function wayName({ i18n: { t } }: DreyPluginApi, { name, how }: Way): string {
  return name !== '' ? name : t(how === 'creates' ? 'architecture.way.creates' : how === 'calls' ? 'architecture.way.calls' : 'architecture.way.uses');
}

/** What is special about a way; null for a plain call. */
export function wayNote({ i18n: { t } }: DreyPluginApi, { how, via, mark }: Way, planned: boolean): string | null {
  if (planned || mark === 'new') {
    return t('architecture.way.planned');
  }
  if (mark !== null) {
    return t(MARKS[mark]);
  }
  if (how === 'channel' || how === 'hands_on') {
    return t(how === 'channel' ? 'architecture.way.channel' : 'architecture.way.hands_on');
  }
  return via === null ? null : t('architecture.way.via', { name: via });
}

/** The two lines of a label: the first way, and what there is to say of it or how many more there are. */
export function linkWords(api: DreyPluginApi, { ways, planned }: Link): { readonly first: string; readonly second: string | null; readonly isName: boolean } {
  const { t } = api.i18n;
  const way = ways[0]!;
  const others = ways.length - 1;
  const note = wayNote(api, way, planned);
  const second = others === 0 ? note : note === null || way.via !== null ? t('architecture.way.more', { n: others }) : t('architecture.way.with', { what: note, n: others });
  return { first: wayName(api, way), second, isName: way.name !== '' };
}

const MOST_SAID = 12;

export function linkSaid(api: DreyPluginApi, { ways }: Link, from: string, to: string): string {
  const names = ways.slice(0, MOST_SAID).map((way) => wayName(api, way));
  const more = ways.length - names.length;
  return api.i18n.t('architecture.way.said', { from, to, names: [...names, ...(more > 0 ? [api.i18n.t('architecture.way.more', { n: more })] : [])].join(', ') });
}
