/** A picture of the web on its way into a note (SDK 1.258, ADR-0190): the owner sees it with everything that is written with it, and only his press writes it. */
export interface WebPictureQuestion {
  /** The address the window shows the picture under. */
  readonly picture: string;
  /** The page it stands on, and the same as it is read: without the scheme and what stands behind `?`. */
  readonly page: string;
  readonly site: string;
  /** The model's words for the line under the picture. */
  readonly caption: string;
  /** Only what the page itself says. */
  readonly author?: string;
  readonly licence?: string;
  /** The day it was fetched, as the note names it. */
  readonly fetched: string;
  /** The note, and the heading in it; without one it goes to the end. */
  readonly note: string;
  readonly heading?: string;
}

/** Shows the question; true: he pressed *Insert*. Rejects when `signal` ends the wait. */
export type AskForPicture = (question: WebPictureQuestion, signal?: AbortSignal) => Promise<boolean>;
