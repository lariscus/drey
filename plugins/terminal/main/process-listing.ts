/** The PowerShell script that lists processes on Windows: number, parent's number, name and creation time. */

/** Which processes: the children of `parents`, `themselves` too, or everything `below` them. */
export interface Listing {
  readonly parents: readonly number[];
  readonly also?: 'themselves' | 'below';
}

/**
 * A snapshot names every process at once; only those asked for are opened for the time they were created. One that has
 * ended since is no process any more. Any other doubt (a process that may not be opened, a number given out again after
 * the snapshot) throws, and WMI answers instead: a shell whose program is missing here would be ended without a question.
 */
const SOURCE = `
using System; using System.Collections.Generic; using System.ComponentModel; using System.Runtime.InteropServices;
public class DreyProcess { public uint pid; public uint parentPid; public string name; public long createdAt; }
public static class DreyProcesses {
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
struct Entry { public uint size, usage, pid; public IntPtr heap; public uint module, threads, parentPid; public int priority; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name; }
[DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
[DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snapshot, ref Entry entry);
[DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snapshot, ref Entry entry);
[DllImport("kernel32", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
[DllImport("kernel32", SetLastError = true)] static extern bool GetProcessTimes(IntPtr process, out long created, out long ended, out long kernel, out long user);
[DllImport("kernel32")] static extern void GetSystemTimePreciseAsFileTime(out long now);
[DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);

static List<Entry> Snapshot() {
  var snapshot = CreateToolhelp32Snapshot(2, 0);
  if (snapshot == new IntPtr(-1)) throw new Win32Exception();
  try {
    var all = new List<Entry>();
    var entry = new Entry(); entry.size = (uint)Marshal.SizeOf(typeof(Entry));
    var more = Process32FirstW(snapshot, ref entry);
    while (more) { all.Add(entry); more = Process32NextW(snapshot, ref entry); }
    if (Marshal.GetLastWin32Error() != 18) throw new Win32Exception();
    return all;
  } finally { CloseHandle(snapshot); }
}

static long Created(uint pid, long taken) {
  var process = OpenProcess(0x1000, false, pid);
  if (process == IntPtr.Zero) { if (Marshal.GetLastWin32Error() == 87) return 0; throw new Win32Exception(); }
  try {
    long created, ended, kernel, user;
    if (!GetProcessTimes(process, out created, out ended, out kernel, out user)) throw new Win32Exception();
    if (created > taken) throw new InvalidOperationException();
    return created;
  } finally { CloseHandle(process); }
}

public static List<DreyProcess> Of(uint[] parents, bool themselves, bool below) {
  var all = Snapshot();
  long taken; GetSystemTimePreciseAsFileTime(out taken);
  var over = new List<uint>(parents);
  for (var at = 0; below && at < over.Count; at++)
    foreach (var one in all) if (one.parentPid == over[at] && !over.Contains(one.pid)) over.Add(one.pid);
  var found = new List<DreyProcess>();
  foreach (var one in all) {
    if (!over.Contains(one.parentPid) && !(themselves && over.Contains(one.pid))) continue;
    var created = Created(one.pid, taken);
    if (created != 0) found.Add(new DreyProcess { pid = one.pid, parentPid = one.parentPid, name = one.name, createdAt = (created - 116444736000000000) / 10000 });
  }
  return found;
}
}`;

/** The same through WMI, for where nothing compiles and for what the snapshot cannot tell. It can take seconds. */
function wmi(pids: readonly number[], also: Listing['also']): string {
  const fields = also === 'themselves' ? ['ParentProcessId', 'ProcessId'] : ['ParentProcessId'];
  // WMI walks no tree: for what is below, it lists everything.
  const where = also === 'below' ? '' : ` -Filter '${pids.flatMap((pid) => fields.map((field) => `${field}=${pid}`)).join(' OR ')}'`;
  return (
    `@(Get-CimInstance Win32_Process${where} | Where-Object { $_.CreationDate } | ForEach-Object { ` +
    `[pscustomobject]@{ pid = $_.ProcessId; parentPid = $_.ParentProcessId; name = $_.Name; ` +
    `createdAt = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } })`
  );
}

/** PowerShell's arguments for a listing, which it prints as JSON. Without `snapshot` only WMI is asked. */
export function listArgs({ parents, also }: Listing, snapshot = true): string[] {
  const pids = parents.map(Math.trunc);
  const fast = [
    `try { Add-Type -ErrorAction Stop -TypeDefinition @'${SOURCE}\n'@`,
    `$found = [DreyProcesses]::Of(@(${pids.join(',')}), $${also === 'themselves'}, $${also === 'below'}) } catch { }`,
  ];
  const script = [
    `$ProgressPreference = 'SilentlyContinue'; $found = $null`,
    ...(snapshot ? fast : []),
    `if ($null -eq $found) { $found = ${wmi(pids, also)} }`,
    'ConvertTo-Json -Compress -InputObject @($found)',
  ].join('\n');
  return ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}
