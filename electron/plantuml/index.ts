/**
 * PlantUML through the installed `plantuml.jar` (req-654c): finding Java and
 * the jar, the cached child-process renderer.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import type { AppConfigStore } from '../app-config';
import { PlantUmlCache, PlantUmlDiskStore } from './plantuml-cache';
import { PlantUmlLocator } from './plantuml-locator';
import { spawnPlantUml } from './plantuml-process';
import { PlantUmlRenderer } from './plantuml-renderer';

export { PlantUmlCache, PlantUmlDiskStore } from './plantuml-cache';
export type { PlantUmlCacheStore } from './plantuml-cache';
export { PlantUmlLocator } from './plantuml-locator';
export type { PlantUmlLocatorHost } from './plantuml-locator';
export { PlantUmlRenderer, plantUmlArgs, renderOf } from './plantuml-renderer';
export type { PlantUmlExit, PlantUmlProcess, PlantUmlSpawner } from './plantuml-renderer';

/** The renderer the app uses: the real file system, `java` as a child process, the cache in `cacheDir`. */
export function createPlantUmlRenderer(appConfig: AppConfigStore, cacheDir: string): PlantUmlRenderer {
  const locator = new PlantUmlLocator({
    platform: process.platform,
    env: process.env,
    home: os.homedir(),
    isFile: (filePath) => {
      try {
        return fs.statSync(filePath).isFile();
      } catch {
        return false;
      }
    },
  });
  return new PlantUmlRenderer({
    config: () => appConfig.get().editor.plantuml,
    locate: (config) => locator.locate(config),
    jarStamp: (jar) => {
      try {
        return fs.statSync(jar).mtimeMs;
      } catch {
        return null;
      }
    },
    spawn: spawnPlantUml,
    cache: new PlantUmlCache(new PlantUmlDiskStore(cacheDir)),
  });
}
