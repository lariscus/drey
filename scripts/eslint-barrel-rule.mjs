import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * The feature-folder rule (ADR-0016) as a lint rule: a folder with an `index.ts` is a module, and code outside it
 * imports only that file. It resolves each import instead of matching its text, so there is no list of modules to keep
 * by hand, a new or removed folder counts at once, and a file inside one module is held to the borders of all others.
 *
 * Options: `root` (absolute), `parts` (the folders under it whose modules count), `open` (modules not held to the
 * rule yet, relative to the root; the modules inside them are open too) and `entries` (folders inside a module whose
 * own `index.ts` is public as well, for what the module's barrel must not carry).
 */

const slashed = (p) => p.replaceAll('\\', '/');

/** The file a relative import names, without asking for more than the forms this repo uses. */
function targetOf(importer, specifier) {
  const plain = path.resolve(path.dirname(importer), specifier.replace(/\.[jt]s$/, ''));
  if (existsSync(`${plain}.ts`)) {
    return slashed(`${plain}.ts`);
  }
  return existsSync(path.join(plain, 'index.ts')) ? slashed(path.join(plain, 'index.ts')) : null;
}

/** The outermost module that holds `target` and not `importer`; null = no border is crossed. */
export function crossedModule({ root, parts, open, entries = [] }, importer, specifier) {
  const target = specifier.startsWith('.') ? targetOf(importer, specifier) : null;
  const top = slashed(root);
  if (target === null || !target.startsWith(`${top}/`) || entries.some((entry) => target === `${top}/${entry}/index.ts`)) {
    return null;
  }
  const folders = path.posix.dirname(target.slice(top.length + 1)).split('/');
  for (let depth = 1; depth <= folders.length; depth++) {
    const module = folders.slice(0, depth).join('/');
    if (open.includes(module)) {
      return null;
    }
    const inPart = parts.some((part) => module.startsWith(`${part}/`));
    if (inPart && !slashed(importer).startsWith(`${top}/${module}/`) && existsSync(path.join(root, module, 'index.ts'))) {
      return target === `${top}/${module}/index.ts` ? null : module;
    }
  }
  return null;
}

/** @type {import('eslint').Rule.RuleModule} */
export const barrelRule = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object' }],
    messages: { deep: 'Import from the module barrel (`{{module}}`), not a file inside it. The barrel is the module\'s only public surface (ADR-0016).' },
  },
  create(context) {
    const check = (source) => {
      if (source?.type !== 'Literal' || typeof source.value !== 'string') {
        return;
      }
      const module = crossedModule(context.options[0], context.filename, source.value);
      if (module !== null) {
        context.report({ node: source, messageId: 'deep', data: { module } });
      }
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSExternalModuleReference: (node) => check(node.expression),
      TSImportType: (node) => check(node.argument?.literal ?? node.source),
    };
  },
};
