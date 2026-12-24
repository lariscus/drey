/**
 * ADR-0044 rule 1 as an esbuild plugin: a plugin renderer bundles its own folder, `shared/`, the workspace
 * contract and the `sources` its `build.json` names, and imports no package at runtime -- a bundler would inline one without complaint, and a
 * second copy of `@codemirror/*` breaks the editor silently. Type-only imports never get that far:
 * esbuild drops them while parsing. `build-plugins.mjs` builds with it; `own-sources.spec.mjs` applies it
 * to every plugin renderer without writing anything, so every gate holds it (D-264).
 */
import path from 'node:path';
import { pluginBuildFile } from './plugin-build-file.mjs';

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Fails the build on a runtime import from anywhere but the plugin itself or `shared/`. */
export function onlyOwnSources(repoRoot, pluginDir) {
  const { sources } = pluginBuildFile(pluginDir);
  const allowed = [
    pluginDir,
    path.join(repoRoot, 'shared'),
    ...sources.map((folder) => path.join(repoRoot, folder)),
    // The workspace contract (ADR-0116) is pure TypeScript; shared/ reads its chats folder (req-599).
    path.join(repoRoot, 'packages', 'workspace', 'src'),
  ];
  return {
    name: 'only-own-sources',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') {
          return null;
        }
        const from = path.relative(repoRoot, args.importer);
        if (!args.path.startsWith('.')) {
          return {
            errors: [
              {
                text: `${from} imports the package "${args.path}" at runtime. A plugin renderer takes what it needs from the host through api.* and imports packages as types only (ADR-0044 rule 1).`,
              },
            ],
          };
        }
        const target = path.resolve(args.resolveDir, args.path);
        if (!allowed.some((dir) => isInside(dir, target))) {
          return {
            errors: [
              {
                text: `${from} imports "${args.path}", which is neither inside its own plugin folder, in shared/ or packages/workspace/src/, nor in a folder its build.json names as a source.`,
              },
            ],
          };
        }
        return null;
      });
    },
  };
}
