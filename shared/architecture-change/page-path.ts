/** A name Windows opens as a device, whatever stands after the dot. */
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])(?:\.|$)/iu;
/** Signs no file name has on Windows, those that cannot be seen, and those that turn the direction of the text. */
const NOT_IN_NAME = /[\\:*?"<>|\p{C}\u2028\u2029]|[^\S ]/u;

const isName = (part: string): boolean => part !== '' && !/^[.~ ]|[. ]$/.test(part) && !DEVICE.test(part) && !NOT_IN_NAME.test(part);

/**
 * Whether a page may be called this: below the project, Markdown, and the same file on every system. Which folder may be
 * written to is not decided here.
 */
export const isPagePath = (path: string): boolean => /\.md$/i.test(path) && path.length <= 400 && path.split('/').every(isName);

/** One key for all spellings that are one file on some disks. */
export const pathKey = (path: string): string => path.normalize('NFC').toLowerCase();
