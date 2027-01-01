/** Folders at the top that hold no product code. */
const NOT_PRODUCT = new Set(['e2e', 'test', 'tests', 'test-support', '__tests__', 'scripts', 'tools', 'docs', 'specs', 'dist', 'build', 'out', 'coverage', 'examples']);
/** Signs the facts are written with: a file with one of them in its name is named as not read. */
const ODD_NAME = /[>\p{Cc}]|::/u;

/** Whether the folder at the top of a path holds product code as a rule. */
export function isProductFolder(path: string): boolean {
  const top = path.split('/')[0] ?? '';
  return !top.startsWith('.') && !NOT_PRODUCT.has(top);
}

/** Whether code at this path can be the product's own, by its folder and its name. */
export const isProductPlace = (path: string): boolean => isProductFolder(path) && !ODD_NAME.test(path);
