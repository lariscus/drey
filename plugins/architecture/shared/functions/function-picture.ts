import type { ChosenStep } from './choice';

/** The picture of one function of a project: the written choice, with everything the code says to it. Plain data. */

export interface Place {
  readonly file: string;
  /** From 1, in the commit that was read. */
  readonly line: number;
}

/**
 * How one component reaches another: it calls it; it asks over a channel; the main process tells the window over one; it
 * calls a function it was given; it calls an interface the other one stands behind; it calls what others registered.
 */
export type Reach = 'direct' | 'ipc' | 'ipc_tells' | 'handed_in' | 'interface' | 'registered';

/** One place that calls. */
export interface Caller {
  /** The member it stands in; empty for code outside of every member. */
  readonly member: string;
  readonly at: Place;
  /** So many different ones can be reached from here; 1 = this one for sure. */
  readonly oneOf: number;
}

/** One member or channel by which one component of the picture reaches another. */
export interface Connection {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** What stands on the line: the channel, the name under which a function was handed in, else the member. */
  readonly label: string;
  readonly member: string;
  readonly reach: Reach;
  /** The interface a call goes to, or whose member was filled with the function. */
  readonly via: string;
  readonly calls: readonly Caller[];
  readonly target: Place | null;
  /** The shape of the member, `(note: Note) => Promise<Saved>`; empty where nobody knows it. */
  readonly shape: string;
  readonly over: readonly Shape[];
  /** Null where the code does not say what comes back. */
  readonly back: Shape | null;
  readonly sentence: string;
  /** The line of the page that speaks of it; 0 = none does. */
  readonly docLine: number;
  readonly mark?: Mark;
}

/** What a planned change does to a component or a connection of the picture. */
export type Mark = 'new' | 'changes' | 'goes';

/** All connections from one component to another: one line in the picture. */
export interface Pair {
  readonly from: string;
  readonly to: string;
  /** The first one names the line. */
  readonly connections: readonly string[];
  /** The main way or a side way comes along here. */
  readonly onWay: boolean;
  readonly onMainWay: boolean;
}

export interface Field {
  /** With a question mark where it can be missing. */
  readonly name: string;
  /** Empty where nobody wrote one. */
  readonly type: string;
}

/** Something that goes over an interface: an object type of the project with its fields, or with an empty name plain values. */
export interface Shape {
  readonly name: string;
  /** Empty for an answer that is no object type of the project; `name` then is the whole type. */
  readonly fields: readonly Field[];
}

/** A member of a class that does something, a function itself, or one of the helpers it comes to. */
export interface Member {
  readonly name: string;
  /** False for a constructor, an accessor and a field that holds code. */
  readonly isMethod: boolean;
  /** Nobody else can name it. */
  readonly isHidden: boolean;
  /** The types as they are written; empty for a hidden one. */
  readonly shape: string;
  /** The file it lies in, where that is not the one of its component. */
  readonly file?: string;
  readonly line: number;
  readonly lines: number;
  /** The first sentence of the comment above it. */
  readonly says: string;
  /** The members of the same component it calls, each with the line of the first call. */
  readonly calls: Readonly<Record<string, number>>;
  readonly over: readonly Shape[];
  readonly back: Shape | null;
}

/** A component outside of the picture. */
export interface Neighbour {
  readonly id: string;
  readonly name: string;
  readonly at: Place;
}

/**
 * `code`: it is there. `elsewhere`: it is there, but not in the folder of its lane. `several`: more than one has this
 * name. `missing`: no exported name of the code is this one. `plugins`: it stands for everybody who listens here.
 * `planned`: a change brings it.
 */
export type BlockStanding = 'planned' | 'code' | 'elsewhere' | 'several' | 'missing' | 'plugins';

export interface Block {
  readonly name: string;
  readonly lane: number;
  readonly row: number;
  readonly standing: BlockStanding;
  readonly decides: string;
  readonly doesNotDecide: string;
  readonly kind: 'class' | 'function' | 'other';
  readonly at: Place | null;
  readonly lines: number;
  /** In the order of the file, the hidden ones included. */
  readonly members: readonly Member[];
  /** Who is not in the picture: whom it uses, and who uses it. */
  readonly outside: { readonly uses: readonly Neighbour[]; readonly usedBy: readonly Neighbour[] };
  /** The line of the page that speaks of it; 0 = none does. */
  readonly docLine: number;
  /** Of `plugins`: who listens, to what, and where. */
  readonly listeners: readonly { readonly name: string; readonly to: string; readonly at: Place }[];
  readonly mark?: Mark;
  /** What the change says of it does not fit the code. */
  readonly isWrong?: boolean;
}

/**
 * What the code says to a step. `proven`: exactly this is there. `partly`: something of it is, and `why` says what is
 * not. `open`: nothing of it was found.
 */
export type Proof = 'proven' | 'partly' | 'open';

export type Why =
  /** The call is there, but in the member `other`. */
  | 'other_member'
  /** `other` different ones can be meant by the call. */
  | 'one_of'
  /** The channel is asked here, and the code does not say that the other one answers; `other` is where it is answered. */
  | 'asks_only'
  /** The other one takes part in the channel, and nobody saw the first one use it. */
  | 'answers_only'
  /** The member is handed on here and not called. */
  | 'handed_on'
  | 'no_component'
  | 'no_member'
  | 'no_call';

export interface WayStep extends ChosenStep {
  readonly proof: Proof;
  readonly why: Why | null;
  /** What `why` speaks of. */
  readonly other: string;
  /** Of the picture; null for a step inside a component, and where there is none. */
  readonly connection: string | null;
  /** The call, or the member. */
  readonly at: Place | null;
}

export interface SideWay {
  readonly name: string;
  readonly steps: readonly WayStep[];
}

export interface FunctionPicture {
  /** The file of the choice, which also names the picture. */
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly sentence: string;
  /** The architecture page from the root of the project; null when the commit has none there. */
  readonly page: string | null;
  readonly lanes: readonly { readonly title: string; readonly folder: string; readonly column: number }[];
  readonly blocks: readonly Block[];
  readonly connections: readonly Connection[];
  readonly pairs: readonly Pair[];
  readonly way: readonly WayStep[];
  readonly sideWays: readonly SideWay[];
  /** Components the members of the ways call that are not in the picture, the most used first. */
  readonly leftOut: readonly string[];
}

export const letterOf = (sideWay: number): string => String.fromCharCode('A'.charCodeAt(0) + sideWay);

/** What stands on a step: its number in the main way (null), its letter and number in a side way. */
export const markOf = (sideWay: number | null, at: number): string => (sideWay === null ? '' : letterOf(sideWay)) + String(at + 1);

export const stepsOf = ({ way, sideWays }: Pick<FunctionPicture, 'way' | 'sideWays'>): readonly WayStep[] => [...way, ...sideWays.flatMap(({ steps }) => steps)];
