/** The picture of some components of the code with what lies next to them. Plain data: main makes it, the window draws it. */

/** What a planned change does with something. */
export type Mark = 'new' | 'changes' | 'goes';

/**
 * How one component reaches another: it calls a member; it calls the function itself; it makes an object of the class; it
 * asks or tells over a channel; it hands the member on without calling it; it uses the name, and no call was found.
 */
export type How = 'member' | 'calls' | 'creates' | 'channel' | 'hands_on' | 'uses';

export interface Way {
  /** The member or the channel; empty where `how` says it all. */
  readonly name: string;
  readonly how: How;
  /** The interface the call goes to, where the component stands behind one. */
  readonly via: string | null;
  readonly mark: Mark | null;
}

/** All ways from one component to another: one line. */
export interface Link {
  readonly from: string;
  readonly to: string;
  /** Those a change touches first. */
  readonly ways: readonly Way[];
  /** Only planned: no way of it is in the code. */
  readonly planned: boolean;
}

/**
 * `code`: it is in the code. `planned`: a change brings it, and the code does not have it. `not_found`: a change speaks
 * of it, and it is not among the exported names. `unread`: the code was not read, so nobody knows.
 */
export type Standing = 'code' | 'planned' | 'not_found' | 'unread';

export interface Component {
  /** `<file>::<name>`, the path of a file, or `?<name>` for one that is not in the code. */
  readonly id: string;
  readonly name: string;
  /** What it is called on screen: its name, or its part where several files export that name. */
  readonly label: string;
  /** Null where the code does not say it. */
  readonly file: string | null;
  /** The part of the project it is shown in, as the project calls it, else its folder; empty when it is not known. */
  readonly folder: string;
  readonly standing: Standing;
  readonly mark: Mark | null;
  readonly decides: string;
  readonly doesNotDecide: string;
}

/** `left`: uses a component of the middle. `right`: is used by one. */
export type Side = 'left' | 'right';

/** Neighbours that are not drawn. */
export interface Rest {
  readonly side: Side;
  readonly folder: string;
  readonly names: readonly { readonly id: string; readonly name: string; readonly file: string }[];
}

export interface Picture {
  /** What the picture is about, from the top. */
  readonly middle: readonly Component[];
  readonly left: readonly Component[];
  readonly right: readonly Component[];
  readonly links: readonly Link[];
  readonly rest: readonly Rest[];
  /** Components the picture is about and has no room for. */
  readonly noRoom: readonly string[];
}

const NESTED = new Set(['packages', 'plugins', 'libs', 'apps', 'services', 'modules', 'src']);

/** The folder a file is shown in: the first one, and the one below it where the first only collects others. */
export function folderOf(file: string): string {
  const folders = file.split('/').slice(0, -1);
  return folders.slice(0, NESTED.has(folders[0] ?? '') ? 2 : 1).join('/');
}
