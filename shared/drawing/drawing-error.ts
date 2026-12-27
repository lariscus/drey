/** Why a drawing cannot be read or changed. */
export type DrawingFault =
  /** The file is cut off or no XML, or its packed page does not unpack. */
  | 'damaged'
  /** More than Drey takes into memory for a drawing. */
  | 'too-large'
  /** A picture without a drawing in it, or another XML file. */
  | 'no-drawing';

const TEXT: Readonly<Record<DrawingFault, string>> = {
  damaged: 'the file is damaged and cannot be read as a drawing',
  'too-large': 'the drawing is too large to be read here',
  'no-drawing': 'the file holds no draw.io drawing',
};

export class DrawingError extends Error {
  constructor(readonly fault: DrawingFault) {
    super(TEXT[fault]);
    this.name = 'DrawingError';
  }
}
