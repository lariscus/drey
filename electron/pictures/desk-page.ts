/** A picture as the page of the desk drew it: a JPEG. */
export interface Drawn {
  readonly width: number;
  readonly height: number;
  readonly base64: string;
}

/** What the page of the desk (`apps/picture-desk`) can be asked for; a call that rejects found no picture. */
export interface DeskPage {
  /** The file at `/file`, at most `side` points long. */
  picture(side: number): Promise<Drawn>;
  /** A few black characters on white. */
  words(text: string): Promise<Drawn>;
}

/** One request to the page. */
export type DeskCall = { [K in keyof DeskPage]: { readonly name: K; readonly args: Parameters<DeskPage[K]> } }[keyof DeskPage];

/** What the page made of a call; `gone`: its window did not live to answer. */
export type DeskReply = { readonly kind: 'drawn'; readonly drawn: Drawn } | { readonly kind: 'refused' } | { readonly kind: 'gone' };

/** A window for one file: opened for it and closed with it. */
export interface DeskWindow {
  ask(call: DeskCall): Promise<DeskReply>;
  close(): void;
}

export type OpenDeskWindow = (file: Uint8Array) => DeskWindow;

/** The host the page is served under, in a session of its own. */
export const DESK_HOST = 'picture-desk';
