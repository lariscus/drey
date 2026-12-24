import * as path from 'node:path';
import type { PlantUmlConfig } from '../../shared/app-config';
import type { PlantUmlStatus } from '../../shared/ipc-api';

/** What the locator may look at: the platform, the environment, the home folder and whether a file exists. */
export interface PlantUmlLocatorHost {
  readonly platform: NodeJS.Platform;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  isFile(filePath: string): boolean;
}

/**
 * Finds Java and `plantuml.jar` (req-654c). A path set in Settings wins and
 * is never second-guessed: a set path that does not exist is "not found",
 * so a typo shows instead of another install quietly answering. Unset, the
 * jar comes from `PLANTUML_JAR` or the folders the usual installers use
 * (Chocolatey, Scoop, Homebrew, the Linux packages, the home folder), and
 * Java from `JAVA_HOME` or `PATH`.
 */
export class PlantUmlLocator {
  constructor(private readonly host: PlantUmlLocatorHost) {}

  locate(config: PlantUmlConfig): PlantUmlStatus {
    return { java: this.java(config.javaPath), jar: this.jar(config.jarPath) };
  }

  private java(configured: string): string | null {
    if (configured !== '') {
      return this.existing(configured);
    }
    const exe = this.host.platform === 'win32' ? 'java.exe' : 'java';
    const javaHome = this.host.env['JAVA_HOME'];
    const candidates = javaHome ? [this.join(javaHome, 'bin', exe)] : [];
    const pathVar = this.host.env['PATH'] ?? this.host.env['Path'] ?? '';
    const separator = this.host.platform === 'win32' ? ';' : ':';
    for (const dir of pathVar.split(separator)) {
      const trimmed = dir.trim().replace(/^"(.*)"$/, '$1');
      if (trimmed !== '') {
        candidates.push(this.join(trimmed, exe));
      }
    }
    return this.first(candidates);
  }

  private jar(configured: string): string | null {
    if (configured !== '') {
      return this.existing(configured);
    }
    const env = this.host.env;
    const home = this.host.home;
    const candidates: string[] = [];
    if (env['PLANTUML_JAR']) {
      candidates.push(env['PLANTUML_JAR']);
    }
    if (this.host.platform === 'win32') {
      const programData = env['ProgramData'] ?? env['PROGRAMDATA'] ?? 'C:\\ProgramData';
      candidates.push(this.join(programData, 'chocolatey', 'lib', 'plantuml', 'tools', 'plantuml.jar'));
      candidates.push(this.join(home, 'scoop', 'apps', 'plantuml', 'current', 'plantuml.jar'));
    } else if (this.host.platform === 'darwin') {
      candidates.push('/opt/homebrew/opt/plantuml/libexec/plantuml.jar', '/usr/local/opt/plantuml/libexec/plantuml.jar');
    } else {
      candidates.push('/usr/share/plantuml/plantuml.jar', '/usr/share/java/plantuml.jar', '/usr/share/java/plantuml/plantuml.jar');
    }
    candidates.push(this.join(home, 'plantuml.jar'));
    return this.first(candidates);
  }

  private join(...parts: string[]): string {
    return this.host.platform === 'win32' ? path.win32.join(...parts) : path.posix.join(...parts);
  }

  private existing(filePath: string): string | null {
    return this.host.isFile(filePath) ? filePath : null;
  }

  private first(candidates: readonly string[]): string | null {
    return candidates.find((c) => this.host.isFile(c)) ?? null;
  }
}
