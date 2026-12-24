/** The levels a service log line carries. */
export type LogLevel = 'info' | 'warn' | 'error';

/**
 * The log function main hands its services and the plugin host (`ctx.log`):
 * every line goes to the console, and a warning or an error is also written
 * to `drey.log` through `writeFile`, so a field problem (a terminal that
 * could not start, a crashed PTY host — D-181) leaves a trace in a build
 * without a console. Info lines stay on the console only; plugin
 * activation alone writes several per start.
 */
export function createConsoleLog(writeFile: (line: string) => void): (message: string, level?: LogLevel) => void {
  return (message, level) => {
    if (level === 'error') {
      console.error(message);
    } else if (level === 'warn') {
      console.warn(message);
    } else {
      console.log(message);
    }
    if (level === 'warn' || level === 'error') {
      writeFile(`[main/${level}] ${message}`);
    }
  };
}
