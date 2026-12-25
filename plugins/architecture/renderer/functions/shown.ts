import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import type { Connection, Place } from '../../shared/functions/function-picture';
import type { Shown } from '../../shared/functions/shown';

/** What the panels of every kind of picture can do. */
export interface PanelActs {
  readonly api: DreyPluginApi;
  open(place: Place): void;
  /** Why a file cannot be opened; null = it can. */
  closed(file: string): string | null;
  /** The file lies in the folder in another state than the picture was read from. */
  isEdited(file: string): boolean;
}

/** What the parts of the picture of a function can do. */
export interface Acts extends PanelActs {
  show(change: Partial<Omit<Shown, 'picture'>>): void;
  /** The picture of a component with who uses it and what it uses. */
  showComponent(id: string): void;
}

export const fileName = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

export const reachText = ({ i18n }: DreyPluginApi, { reach, mark }: Connection): string => i18n.t(mark === 'new' ? 'architecture.way.planned' : `architecture.reach.${reach}`);
