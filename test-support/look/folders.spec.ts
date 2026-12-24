/** What the look guards read is there: a folder that moved, or a new one nobody listed, would leave them nothing to say. */
import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NOT_THE_DESK, filesIn } from './files';
import { table } from './lists';

const FOLDERS = Object.entries(table('folders'));

describe('the folders the look guards read', () => {
  it('are there, with their stylesheets', () => {
    expect(FOLDERS.length).toBeGreaterThan(0);
    for (const [folder, fewest] of FOLDERS) {
      expect(existsSync(folder), folder).toBe(true);
      expect(filesIn([folder], /\.css$/).length, folder).toBeGreaterThanOrEqual(fewest);
    }
  });

  it('are every app, library and plugin there is', () => {
    const there = ['apps', 'libs', 'plugins'].flatMap((root) =>
      readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => `${root}/${entry.name}`),
    );
    expect(there.filter((folder) => filesIn([folder], /\.(css|ts)$/).length > 0 && !FOLDERS.some(([listed]) => listed === folder))).toEqual([]);
  });

  it("leave out the dependencies, the build outputs and a plugin's third-party vendor folder", () => {
    expect([...NOT_THE_DESK].sort()).toEqual(['.angular', 'dist', 'dist-electron', 'node_modules', 'vendor']);
  });
});
