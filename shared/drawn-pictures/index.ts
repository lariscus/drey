/**
 * What a note loads from the web when it is opened, and how a text of the Assistant is kept from adding to it
 * (ADR-0190). Pure: main asks it at every write, the window at every suggestion.
 */
export { linkedPictures, type LinkedPictures } from './linked-pictures';
