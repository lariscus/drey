/** What the program that reads a PDF and the one that starts it agree on. */

/** What one reading may take, its start included. The memory counts for the whole program, about 100 MB of it before a file is opened. */
export interface PdfLimits {
  readonly ms: number;
  readonly megabytes: number;
}

export const PDF_LIMITS: PdfLimits = { ms: 30_000, megabytes: 1024 };

/** The program ended itself, because the file took more memory than {@link PdfLimits}. */
export const TOO_HARD = 3;
