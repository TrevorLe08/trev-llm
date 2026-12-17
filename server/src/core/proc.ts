import { execFile, spawnSync } from 'node:child_process';

// Walks all descendants of `pid` via kernel32 CreateToolhelp32Snapshot and terminates them bottom-up.
// Used as a fallback on Windows when `taskkill /T /F` fails under restricted tokens (no credentials/WMI needed).
function winTreeKillScript(pid: number): string {
  return `
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class TrevTreeKill {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
  struct PROCESSENTRY32 {
    public uint dwSize; public uint cntUsage; public uint th32ProcessID; public IntPtr th32DefaultHeapID;
    public uint th32ModuleID; public uint cntThreads; public uint th32ParentProcessID; public int pcPriClassBase;
    public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
  }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint f, uint id);
  [DllImport("kernel32.dll", CharSet = CharSet.Auto)] static extern bool Process32First(IntPtr h, ref PROCESSENTRY32 pe);
  [DllImport("kernel32.dll", CharSet = CharSet.Auto)] static extern bool Process32Next(IntPtr h, ref PROCESSENTRY32 pe);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static void Kill(uint root) {
    var kids = new Dictionary<uint, List<uint>>();
    IntPtr snap = CreateToolhelp32Snapshot(2, 0);
    if (snap != new IntPtr(-1)) {
      var pe = new PROCESSENTRY32 { dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32)) };
      if (Process32First(snap, ref pe)) {
        do {
          if (!kids.ContainsKey(pe.th32ParentProcessID)) kids[pe.th32ParentProcessID] = new List<uint>();
          kids[pe.th32ParentProcessID].Add(pe.th32ProcessID);
        } while (Process32Next(snap, ref pe));
      }
      CloseHandle(snap);
    }
    var order = new List<uint>();
    var q = new Queue<uint>();
    q.Enqueue(root);
    while (q.Count > 0) {
      uint cur = q.Dequeue();
      order.Add(cur);
      if (kids.ContainsKey(cur)) foreach (uint k in kids[cur]) q.Enqueue(k);
    }
    for (int i = order.Count - 1; i >= 0; i--) {
      if (order[i] == 0) continue;
      IntPtr h = OpenProcess(1, false, order[i]);
      if (h != IntPtr.Zero) { TerminateProcess(h, 1); CloseHandle(h); }
    }
  }
}
"@
[TrevTreeKill]::Kill(${pid})
`;
}

/** Synchronously terminates a Windows process tree via `taskkill`, falling back to a Kernel32 snapshot walk. */
export function killWinTree(pid: number): boolean {
  const p = Math.trunc(pid);
  if (!Number.isFinite(p) || p <= 0) return false;
  const r = spawnSync('taskkill', ['/T', '/F', '/PID', String(p)], { windowsHide: true });
  if (r.status === 0) return true;
  const ps = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', winTreeKillScript(p)], {
    windowsHide: true,
    timeout: 5000,
  });
  return ps.status === 0;
}

/** Asynchronously terminates a Windows process tree via `taskkill`, falling back to a Kernel32 snapshot walk. */
export function killWinTreeAsync(pid: number, onDone?: () => void): void {
  const p = Math.trunc(pid);
  if (!Number.isFinite(p) || p <= 0) {
    onDone?.();
    return;
  }
  execFile('taskkill', ['/T', '/F', '/PID', String(p)], { windowsHide: true, timeout: 1000 }, (err) => {
    if (!err) {
      onDone?.();
      return;
    }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', winTreeKillScript(p)], { windowsHide: true, timeout: 5000 }, () => {
      onDone?.();
    });
  });
}
