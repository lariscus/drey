/** The newest picture, as the panel shows it: what the owner took there, and what Pia looked at or rendered. */
export interface BlenderPicture {
  readonly bytes: Uint8Array;
  readonly source: 'viewport' | 'render' | 'user-view';
  /** ISO 8601. */
  readonly at: string;
  /** The vault file of a render; null for a viewport picture. */
  readonly path: string | null;
}

export class ImageStore {
  private picture: BlenderPicture | null = null;
  private readonly listeners = new Set<() => void>();

  get current(): BlenderPicture | null {
    return this.picture;
  }

  show(picture: BlenderPicture): void {
    this.picture = picture;
    this.listeners.forEach((listener) => listener());
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}

export function pngPicture(bytes: Uint8Array, source: BlenderPicture['source'], path: string | null): BlenderPicture {
  return { bytes, source, at: new Date().toISOString(), path };
}
