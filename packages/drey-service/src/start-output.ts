import { fstatSync } from 'node:fs';

function printsToFile(): boolean {
  try {
    return fstatSync(process.stdout.fd).isFile();
  } catch {
    return false;
  }
}

/**
 * What the service prints of its log. A start from Drey sends it to `service-start.log`, which is shortened only at a start,
 * so the file gets the start alone: the log's own files have the rest. A terminal goes on showing every line.
 */
export class StartOutput {
  private started = false;

  constructor(
    private readonly out: (line: string) => void,
    private readonly toFile: boolean = printsToFile(),
  ) {}

  write(line: string): void {
    if (!this.started || !this.toFile) {
      this.out(line);
    }
  }

  startOver(): void {
    this.started = true;
  }
}
