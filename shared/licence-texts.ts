/**
 * The licence files a plugin brings (`licenses` of its manifest), read into one entry per package. A file that
 * `scripts/bundled-licenses.mjs` wrote holds many, each under a line of 80 `=`; any other file is one entry, by its name.
 */
export interface LicenceText {
  readonly name: string;
  /** What the file says the licence is; empty when it says nothing. */
  readonly license: string;
  readonly text: string;
}

const BETWEEN = /^={80}\n/m;
const PART = /^(.+)\nLicence: (.*)\n\n([\s\S]*)$/;

export function licenceTextsOf(path: string, content: string): readonly LicenceText[] {
  const text = content.replaceAll('\r\n', '\n');
  const parts = text.split(BETWEEN).slice(1).map((part) => PART.exec(part));
  if (parts.length > 0 && parts.every((part) => part !== null)) {
    return parts.map((part) => ({ name: part![1]!, license: part![2]!, text: part![3]!.trim() }));
  }
  return [{ name: path.slice(path.lastIndexOf('/') + 1), license: '', text: text.trim() }];
}
