/**
 * `no-restricted-imports` sees `import … from` and `export … from` alone, so a layer rule built on it can be gone round
 * by `await import('electron')`. Here the same rule, with the same options, judges every form that names a module.
 */

/** The calls whose first argument names a module: `require` and vitest's mocks. */
const namesModule = ({ type, name, object, property }) =>
  (type === 'Identifier' && name === 'require') ||
  (type === 'MemberExpression' && object.name === 'vi' && ['mock', 'doMock', 'importActual', 'importMock'].includes(property.name));

/** The listeners for the forms that are no statement of their own. `check` gets the source node and 'type' or 'value'. */
export const inlineImports = (check) => ({
  ImportExpression: (node) => check(node.source, 'value'),
  TSImportType: (node) => check(node.argument?.literal ?? node.source, 'type'),
  CallExpression: (node) => {
    if (namesModule(node.callee)) {
      check(node.arguments[0], 'value');
    }
  },
});

/** The listeners that put such a form before the rule as the import statement it stands for. */
function asStatements(listeners) {
  return inlineImports((source, importKind) => {
    if (source?.type === 'Literal' && typeof source.value === 'string') {
      const { loc, range, parent } = source;
      listeners.ImportDeclaration?.({ type: 'ImportDeclaration', importKind, source, specifiers: [], attributes: [], loc, range, parent });
    }
  });
}

/** typescript-eslint's plugin with a `no-restricted-imports` that knows every form, under its own name. */
export function withInlineImports(plugin) {
  const rule = plugin.rules['no-restricted-imports'];
  const create = (context) => {
    const listeners = rule.create(context);
    return { ...listeners, ...asStatements(listeners) };
  };
  return { ...plugin, rules: { ...plugin.rules, 'no-restricted-imports': { ...rule, create } } };
}

/** Beside ESLint's own `no-restricted-imports`, which cannot be replaced: the forms that one does not know. */
export function inlineImportsPlugin(plugin) {
  const rule = plugin.rules['no-restricted-imports'];
  return { rules: { 'no-restricted': { ...rule, create: (context) => asStatements(rule.create(context)) } } };
}
