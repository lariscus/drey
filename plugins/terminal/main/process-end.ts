import type { ProcessInfo } from './leftover-shells';

/**
 * Ends listed processes on Windows, `withTree` each with everything it started, and prints the numbers it ended. A
 * number of the listing may be another program's by now (a console host goes with its shell), so each process is opened
 * first and compared by its creation time: while it is held open, Windows gives its number to nobody.
 */
export function endArgs(processes: readonly ProcessInfo[], withTree = false): string[] {
  const list = processes.map(({ pid, createdAt }) => `@(${Math.trunc(pid)},${Math.trunc(createdAt)})`).join(',');
  const end = withTree ? 'taskkill.exe /PID $p.Id /T /F *> $null; if ($LASTEXITCODE -ne 0) { continue }' : '$p.Kill()';
  const script =
    `foreach ($one in @(${list},$null)) { if ($null -eq $one) { continue }; try { ` +
    `$p = Get-Process -Id $one[0] -ErrorAction Stop; $held = $p.Handle; ` +
    // The listing and the process round the same moment apart.
    `if ([Math]::Abs(([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() - $one[1]) -gt 1) { continue }; ` +
    `${end}; $one[0] } catch { } }`;
  return ['-NoProfile', '-NonInteractive', '-Command', script];
}

/** Whether the answer names the process as ended. */
export function wasEnded(out: string, { pid }: ProcessInfo): boolean {
  return out.split(/\r?\n/).includes(String(pid));
}
