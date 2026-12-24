/**
 * The newest picture (req-638, board open point 5) and the one that waits
 * for Pia. What Pia looked at or rendered and what the owner dropped on the
 * strip goes with her next turn once, and only the last of those — the
 * providers take pictures on the last user message alone. A picture the
 * panel takes for itself is only shown: it waits for nobody and takes
 * nothing's place.
 */

export interface BlenderPicture {
  readonly base64: string;
  readonly mediaType: string;
  /** `viewport`, `render`, `user view`, `screenshot` — what it is, for the strip's line. */
  readonly source: 'viewport' | 'render' | 'user-view' | 'dropped';
  /** ISO 8601. */
  readonly at: string;
  /** The vault file of a render; null for a viewport picture or a dropped one. */
  readonly path: string | null;
  /** It may show something of a *Private* folder: only a connection allowed to read those gets it, and no ticket. */
  readonly private: boolean;
}

export class ImageStore {
  private picture: BlenderPicture | null = null;
  private pending: BlenderPicture | null = null;
  private readonly listeners = new Set<(picture: BlenderPicture | null) => void>();

  get current(): BlenderPicture | null {
    return this.picture;
  }

  /** A picture the model has not seen yet, or null. */
  get unsent(): BlenderPicture | null {
    return this.pending;
  }

  /** A picture meant for Pia: shown, and waiting for her next turn. */
  put(picture: BlenderPicture): void {
    this.pending = picture;
    this.show(picture);
  }

  /** A picture the panel took for itself. */
  show(picture: BlenderPicture): void {
    this.picture = picture;
    this.notify();
  }

  /** `picture` reached the model; one that came in its place meanwhile still waits. */
  markSent(picture = this.pending): void {
    if (picture !== null && this.pending === picture) {
      this.pending = null;
      this.notify();
    }
  }

  clear(): void {
    this.picture = null;
    this.pending = null;
    this.notify();
  }

  onChange(listener: (picture: BlenderPicture | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.picture);
    }
  }
}

export function pngPicture(bytes: Uint8Array, source: BlenderPicture['source'], path: string | null, isPrivate: boolean): BlenderPicture {
  return { base64: Buffer.from(bytes).toString('base64'), mediaType: 'image/png', source, at: new Date().toISOString(), path, private: isPrivate };
}
