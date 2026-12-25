/**
 * Why there are no facts. `stopped` is the end the caller asked for, `damaged-facts` a kept file that does not read any
 * more: neither says anything of the code.
 */
export type ReadingGap = 'no-typescript-code' | 'parts-file' | 'too-large' | 'too-long' | 'git' | 'failed' | 'stopped' | 'damaged-facts';

/** The facts could not be read. `detail` holds words of this package only, never what another program printed: it is shown. */
export class ReadingFailed extends Error {
  constructor(
    readonly gap: ReadingGap,
    readonly detail: string,
  ) {
    super(detail === '' ? gap : `${gap}: ${detail}`);
    this.name = 'ReadingFailed';
  }
}
