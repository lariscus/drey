import { cutLine, onOneLine } from '../skills';
import { refused, type PackageHead, type Reading } from './form';

export const MANIFEST_FILE = 'plugin.json';

/** The versions of the form Drey reads. The address is compared and never opened. */
export const FORM_VERSIONS = ['1.0.0', '1.1.0'] as const;
export type FormVersion = (typeof FORM_VERSIONS)[number];

/** The version a file names in its `$schema`; null: none that is read here. */
export const formVersionOf = (schema: unknown, file: 'plugin' | 'mcp'): FormVersion | null => FORM_VERSIONS.find((version) => schema === `https://agent-plugins.org/schemas/${version}/${file}.schema.json`) ?? null;

export type Json = Readonly<Record<string, unknown>>;
export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isText = (value: unknown): value is string => typeof value === 'string';
export const isTextMap = (value: unknown): value is Readonly<Record<string, string>> => isObject(value) && Object.values(value).every(isText);

/** The object a JSON file holds; null: it holds none. */
export function jsonObject(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

const NAME = /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/;
const isAuthor = (value: unknown): boolean => isObject(value) && ['name', 'email', 'url'].every((key) => value[key] === undefined || isText(value[key]));

const OPTIONAL: Readonly<Record<string, (value: unknown) => boolean>> = {
  displayName: isText,
  version: isText,
  description: isText,
  author: isAuthor,
  homepage: isText,
  repository: isText,
  license: isText,
  privacyPolicyUrl: isText,
  termsOfServiceUrl: isText,
  keywords: (value) => Array.isArray(value) && value.every(isText),
  extensions: isObject,
};

/** A plugin of Drey's own has a `plugin.json` too; without the address in `$schema` it is refused here. */
export function readManifest(text: string): Reading<PackageHead & { readonly form: FormVersion }> {
  const source = jsonObject(text);
  const at = (field: string): string => `${MANIFEST_FILE}: ${field}`;
  if (source === null) {
    return refused(MANIFEST_FILE, 'form');
  }
  const form = formVersionOf(source['$schema'], 'plugin');
  if (form === null) {
    return refused(at('$schema'), 'version');
  }
  const { name } = source;
  if (!isText(name) || !NAME.test(name)) {
    return refused(at('name'), 'form');
  }
  const wrong = Object.entries(OPTIONAL).find(([field, fits]) => source[field] !== undefined && !fits(source[field]));
  if (wrong !== undefined) {
    return refused(at(wrong[0]), 'form');
  }
  const unknown = Object.keys(source).filter((field) => field !== '$schema' && field !== 'name' && !Object.hasOwn(OPTIONAL, field));
  const line = (field: string, most: number): string => cutLine(onOneLine(isText(source[field]) ? source[field] : ''), most);
  const [version, description] = [line('version', 40), line('description', 400)];
  return {
    kind: 'read',
    value: { form, name, title: line('displayName', 80) || name, ...(version === '' ? {} : { version }), ...(description === '' ? {} : { description }) },
    findings: unknown.map((field) => ({ at: at(field), reason: 'unknown-field' })),
  };
}
