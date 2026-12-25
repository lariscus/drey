/**
 * The holder of what one command started, in the C# that Windows PowerShell's own compiler takes (C# 5).
 *
 * Two means, because neither is enough alone. The job object takes in everything its members start, also when a
 * starter in between has ended at once. But a program from the Store, such as the PowerShell most people have, starts
 * its own programs outside every job. Those are found by their parent, and only while that parent is held open: Windows
 * gives a number out again only after the last handle is closed, so the parent named is certain. Nothing is ended by a
 * number, only through a handle.
 *
 * Two kinds of program are let be with everything below them, neither named nor ended: Drey Service, which other Dreys
 * use too, and the browser somebody goes on working in.
 */
export const JOB_SOURCE = `
using System; using System.Collections.Generic; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Text.RegularExpressions; using System.Threading;
public static class DreyJob {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr security, string name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, byte[] info, int size);
  [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job, int kind, byte[] info, int size, IntPtr returned);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint exitCode);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr process, out long created, out long exited, out long kernel, out long user);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr[] info, int size, IntPtr returned);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr info, int size, IntPtr returned);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr process, int kind, StringBuilder path, ref int size);
  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int kind, IntPtr info, int size, out int needed);

  const uint PARENT = 0x101000, HOLD = 0x101101;
  static readonly object Gate = new object();
  // What the command started and is ended with it, and what is let be. Every process is held open while it runs.
  static readonly Dictionary<int, IntPtr> Ours = new Dictionary<int, IntPtr>(), Spared = new Dictionary<int, IntPtr>();
  static readonly Regex Service = new Regex("(drey-service.src|runtime.service.[0-9a-f]+).service-entry[.]js.* --home ", RegexOptions.IgnoreCase);
  static readonly Regex Browser = new Regex("^(chrome|chromium|msedge|firefox|brave|opera|vivaldi)$", RegexOptions.IgnoreCase);
  // A browser that a test tool starts for itself has a profile of its own or no window; a part of one follows its parent.
  static readonly Regex NoSurfing = new Regex(@"[ ""]--?(user-data-dir|headless|profile|marionette|remote-debugging-port|remote-debugging-pipe|type|contentproc)([= ""]|$)", RegexOptions.IgnoreCase);
  static IntPtr job, inner;
  static bool sparing;
  static readonly AutoResetEvent Wake = new AutoResetEvent(false);
  static int shell;
  static DateTime calm = DateTime.MinValue;
  // The listing without the threads (SystemBasicProcessInformation), many times faster; an older Windows has only the full one.
  static int listing = 252, size = 1 << 17;

  static bool Runs(IntPtr process) { return WaitForSingleObject(process, 0) == 0x102; }
  static long Born(IntPtr process) { long born, a, b, c; return GetProcessTimes(process, out born, out a, out b, out c) ? born : 0; }

  static HashSet<int> Members() {
    byte[] list = new byte[8 + 4096 * 8];
    QueryInformationJobObject(job, 3, list, list.Length, IntPtr.Zero);
    HashSet<int> pids = new HashSet<int>();
    for (int i = 0; i < BitConverter.ToInt32(list, 4); i++) pids.Add(BitConverter.ToInt32(list, 8 + i * 8));
    return pids;
  }

  // Every process of the machine and the number of its parent.
  static List<KeyValuePair<int, int>> Processes() {
    List<KeyValuePair<int, int>> all = new List<KeyValuePair<int, int>>();
    while (true) {
      IntPtr info = Marshal.AllocHGlobal(size);
      try {
        int needed, status = NtQuerySystemInformation(listing, info, size, out needed);
        if (status == unchecked((int)0xC0000004)) { size = needed + (1 << 16); continue; }
        if (listing == 252 && status != 0) { listing = 5; continue; }
        if (status != 0) return all;
        for (long at = info.ToInt64(); ; ) {
          IntPtr entry = new IntPtr(at);
          all.Add(new KeyValuePair<int, int>((int)Marshal.ReadInt64(entry, listing == 252 ? 8 : 80), (int)Marshal.ReadInt64(entry, listing == 252 ? 16 : 88)));
          int next = Marshal.ReadInt32(entry, 0);
          if (next == 0) return all;
          at += next;
        }
      } finally { Marshal.FreeHGlobal(info); }
    }
  }

  static bool InJob(IntPtr process) { bool inside; return IsProcessInJob(process, job, out inside) && inside; }

  static int ParentOf(IntPtr process) {
    IntPtr[] basic = new IntPtr[6];
    return NtQueryInformationProcess(process, 0, basic, 48, IntPtr.Zero) == 0 ? (int)basic[5].ToInt64() : -1;
  }

  static string NameOf(IntPtr process) {
    StringBuilder path = new StringBuilder(1024);
    int length = path.Capacity;
    return QueryFullProcessImageNameW(process, 0, path, ref length) ? Path.GetFileNameWithoutExtension(path.ToString()) : "";
  }

  static string CommandLine(IntPtr process) {
    IntPtr text = Marshal.AllocHGlobal(1 << 17);
    try { return NtQueryInformationProcess(process, 60, text, 1 << 17, IntPtr.Zero) == 0 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(text, 8), (ushort)Marshal.ReadInt16(text) / 2) : ""; }
    finally { Marshal.FreeHGlobal(text); }
  }

  static bool LetBe(IntPtr process) {
    string line = CommandLine(process);
    return Service.IsMatch(line) || Browser.IsMatch(NameOf(process)) && !NoSurfing.IsMatch(line);
  }

  static void Keep(int pid, IntPtr process, bool spared) {
    bool inside = InJob(process);
    // One that belongs to a job this one cannot lie in stays outside and is only held.
    if (!inside && !spared && AssignProcessToJobObject(job, process)) AssignProcessToJobObject(inner, process);
    (spared ? Spared : Ours)[pid] = process;
    if (spared) sparing = true;
    if (inside && !sparing) return;
    calm = DateTime.UtcNow.AddSeconds(10);
    Wake.Set();
  }

  // A new process goes where its parent went: the number it names is the parent's own, and the parent is the older one.
  // One in the job whose starter ended unseen is the command's, but not once something in there is let be: then it may
  // belong to that, and rather a program too many stays than a stranger's is ended.
  static bool Sort(int pid, Dictionary<int, IntPtr> fresh) {
    IntPtr process = fresh[pid], parent;
    fresh.Remove(pid);
    int parentPid = ParentOf(process);
    if (fresh.ContainsKey(parentPid)) Sort(parentPid, fresh);
    bool spared = Spared.TryGetValue(parentPid, out parent), known = spared || Ours.TryGetValue(parentPid, out parent);
    if (known && Born(process) >= Born(parent)) Keep(pid, process, spared);
    else if (InJob(process)) Keep(pid, process, sparing);
    else { CloseHandle(process); return false; }
    return true;
  }

  static void Forget(Dictionary<int, IntPtr> from, List<int> over) {
    foreach (int pid in over) { CloseHandle(from[pid]); from.Remove(pid); }
  }
  static List<int> Over(Dictionary<int, IntPtr> of) {
    List<int> over = new List<int>();
    foreach (KeyValuePair<int, IntPtr> one in of) if (!Runs(one.Value)) over.Add(one.Key);
    return over;
  }

  // Finds what is new. A process that had ended before the look has no more children to find after it.
  static void Look() {
    List<int> overOurs = Over(Ours), overSpared = Over(Spared);
    for (bool found = true; found; ) {
      found = false;
      HashSet<int> members = Members();
      Dictionary<int, IntPtr> fresh = new Dictionary<int, IntPtr>();
      foreach (KeyValuePair<int, int> one in Processes()) {
        if (one.Key == 0 || Ours.ContainsKey(one.Key) || Spared.ContainsKey(one.Key)) continue;
        if (!members.Contains(one.Key) && !Ours.ContainsKey(one.Value) && !Spared.ContainsKey(one.Value)) continue;
        IntPtr process = OpenProcess(HOLD, false, one.Key);
        if (process != IntPtr.Zero) fresh[one.Key] = process;
      }
      // Those to let be come first, so that nothing below them is taken for the command's.
      foreach (int pid in new List<int>(fresh.Keys)) {
        IntPtr process = fresh[pid], parent;
        bool ours = InJob(process) || Ours.TryGetValue(ParentOf(process), out parent) && Born(process) >= Born(parent);
        if (ours && LetBe(process)) { fresh.Remove(pid); Keep(pid, process, true); found = true; }
      }
      foreach (int pid in new List<int>(fresh.Keys)) if (fresh.ContainsKey(pid)) found |= Sort(pid, fresh);
    }
    Forget(Ours, overOurs);
    Forget(Spared, overSpared);
  }

  static List<IntPtr> Running() {
    Look();
    List<IntPtr> running = new List<IntPtr>();
    foreach (IntPtr process in Ours.Values) if (Runs(process)) running.Add(process);
    return running;
  }

  static bool End() {
    for (int i = 0; i < 150; i++) {
      List<IntPtr> running = Running();
      if (running.Count == 0) return true;
      foreach (IntPtr process in running) TerminateProcess(process, 1);
      Thread.Sleep(20);
    }
    return Running().Count == 0;
  }

  static string Names() {
    List<string> names = new List<string>();
    foreach (IntPtr process in Running()) names.Add(Uri.EscapeDataString(NameOf(process)));
    return string.Join(" ", names.ToArray());
  }

  // The shell: a child of the process named, and born before that one said so, or its number has a new owner already.
  // Give or take a second: Node reads its own clock, which the one Windows stamps a process with may run ahead of.
  static bool Assign(int pid, int parentPid, long answered) {
    IntPtr parent = OpenProcess(PARENT, false, parentPid), process = OpenProcess(HOLD, false, pid);
    bool sure = parent != IntPtr.Zero && process != IntPtr.Zero && Runs(parent) && ParentOf(process) == parentPid
      && Born(process) >= Born(parent) && Born(process) <= 116444736000000000 + (answered + 1000) * 10000;
    if (parent != IntPtr.Zero) CloseHandle(parent);
    if (sure) { shell = pid; Keep(pid, process, false); } else if (process != IntPtr.Zero) CloseHandle(process);
    return sure;
  }

  // Often while programs come up, so that one that only starts another is seen in its short life; seldom once the
  // command itself has ended.
  static int Pause() {
    if (!Ours.ContainsKey(shell)) return 1000;
    bool cheap = listing == 252;
    return DateTime.UtcNow < calm ? (cheap ? 10 : 100) : cheap ? 100 : 1000;
  }

  // Drey's quit cannot wait for an answer line: it sets the event.
  static void Watch(EventWaitHandle end, EventWaitHandle ended) {
    WaitHandle[] signals = { end, Wake };
    int pause = 1000;
    while (true) {
      bool asked = WaitHandle.WaitAny(signals, pause) == 0;
      lock (Gate) {
        if (asked) { if (End()) ended.Set(); }
        else if (Ours.Count > 0) Look();
        pause = Pause();
      }
    }
  }

  static string Answer(string[] words) {
    if (words[0] == "assign") return Assign(int.Parse(words[1]), int.Parse(words[2]), long.Parse(words[3])) ? "yes" : "no";
    return words[0] == "names" ? Names() : End() ? "yes" : "no";
  }

  public static void Hold(string name) {
    job = CreateJobObjectW(IntPtr.Zero, null);
    // The inner job lets a program leave (JOB_OBJECT_LIMIT_BREAKAWAY_OK): one that asks to would otherwise not start.
    // It leaves into the outer one, which lets nobody go.
    inner = CreateJobObjectW(IntPtr.Zero, null);
    byte[] limits = new byte[144];
    BitConverter.GetBytes(0x800).CopyTo(limits, 16);
    bool made = IntPtr.Size == 8 && job != IntPtr.Zero && SetInformationJobObject(inner, 9, limits, limits.Length);
    if (made) {
      EventWaitHandle end = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-end"), ended = new EventWaitHandle(false, EventResetMode.ManualReset, name + "-ended");
      Thread watch = new Thread(() => Watch(end, ended));
      watch.IsBackground = true;
      watch.Start();
    }
    Console.Out.WriteLine(made ? "ready" : "failed");
    string line;
    while (made && (line = Console.In.ReadLine()) != null) {
      string answer;
      lock (Gate) answer = Answer(line.Split(' '));
      Console.Out.WriteLine(answer);
    }
  }
}`;
