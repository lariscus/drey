/**
 * A conversation that reads a *Private* folder says so in its file before the model hears what was read. When that
 * cannot be written, what was read is kept back: this is what the model is told instead.
 */
export const PRIVATE_UNRECORDED =
  'this comes from a Private folder, and that this conversation read it could not be written down, so it is not shown. Tell the user that this conversation could not be saved.';

/** The same for text from others (ADR-0152): the record is what makes Drey ask before a change, also after a restart. */
export const FOREIGN_UNRECORDED =
  'this is text from others, and that this conversation read it could not be written down, so it is not shown. Tell the user that this conversation could not be saved.';
