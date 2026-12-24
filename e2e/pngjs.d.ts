/** The part of `pngjs` (a transitive dev dependency, no types of its own) that `divider-hairline.spec.ts` reads. */
declare module 'pngjs' {
  export interface DecodedPng {
    readonly width: number;
    readonly height: number;
    /** RGBA, four bytes a pixel, row after row. */
    readonly data: Uint8Array;
  }
  export const PNG: {
    readonly sync: { read(buffer: Buffer): DecodedPng };
  };
}
