/** Types of `plugin-strings.mjs` for the TypeScript specs that check what the build ships (req-936). */
export declare function mergeCatalogs(
  own: Readonly<Record<string, string>>,
  extras: readonly (readonly [string, Readonly<Record<string, string>>])[],
): Record<string, string>;
export declare function pluginStringsText(repoRoot: string, pluginDir: string): string | undefined;
