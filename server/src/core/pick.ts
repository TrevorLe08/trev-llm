import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from './http.ts';

// The Windows Explorer dialog for a folder or a file, opened on this computer (the server runs on the user's own
// machine), so a path is picked rather than typed. A folder uses the modern IFileOpenDialog with FOS_PICKFOLDERS
// (PowerShell 5.1's FolderBrowserDialog is the old tree); a file uses WinForms' OpenFileDialog, which is that same
// modern dialog. A hidden topmost window owns it, so it opens above the browser instead of behind it.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$owner = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen'; Width = 1; Height = 1 }
$icon = $null
if ($env:PICK_ICON -and (Test-Path -LiteralPath $env:PICK_ICON)) {
  try { $icon = New-Object System.Drawing.Icon($env:PICK_ICON); $owner.Icon = $icon } catch {}
}
$owner.Show(); $owner.Activate()
$start = $env:PICK_START
if ($env:PICK_KIND -eq 'file') {
  $d = New-Object Windows.Forms.OpenFileDialog -Property @{ Title = $env:PICK_TITLE; Filter = $env:PICK_FILTER; CheckFileExists = $true }
  if ($start) { if (Test-Path -LiteralPath $start -PathType Leaf) { $d.InitialDirectory = Split-Path -LiteralPath $start; $d.FileName = Split-Path -Leaf $start } elseif (Test-Path -LiteralPath $start) { $d.InitialDirectory = $start } }
  if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.FileName) }
} else {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FolderPick {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog {}
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr hwnd);
    void SetFileTypes(uint c, IntPtr specs);
    void SetFileTypeIndex(uint i);
    void GetFileTypeIndex(out uint i);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint fos);
    void GetOptions(out uint fos);
    void SetDefaultFolder(IShellItem si);
    void SetFolder(IShellItem si);
    void GetFolder(out IShellItem si);
    void GetCurrentSelection(out IShellItem si);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem si);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);
  public static string Pick(IntPtr owner, string title, string start) {
    var d = (IFileDialog)new FileOpenDialog();
    uint fos; d.GetOptions(out fos);
    d.SetOptions(fos | 0x20 | 0x40 | 0x800); // pick folders, file system only, path must exist
    if (!String.IsNullOrEmpty(title)) d.SetTitle(title);
    if (!String.IsNullOrEmpty(start)) {
      try { var iid = typeof(IShellItem).GUID; IShellItem si; SHCreateItemFromParsingName(start, IntPtr.Zero, ref iid, out si); d.SetFolder(si); } catch {}
    }
    int hr = d.Show(owner);
    if (hr == unchecked((int)0x800704C7)) return null; // cancelled
    if (hr != 0) throw new Exception("The folder dialog failed: 0x" + hr.ToString("X8"));
    IShellItem r; d.GetResult(out r);
    string p; r.GetDisplayName(0x80058000, out p); // SIGDN_FILESYSPATH
    return p;
  }
}
'@
  $p = [FolderPick]::Pick($owner.Handle, $env:PICK_TITLE, $start)
  if ($p) { [Console]::Out.Write($p) }
}
$owner.Close()
if ($icon) { $icon.Dispose() }
`;
const ENCODED = Buffer.from(SCRIPT, 'utf16le').toString('base64');

export function appIconPath(): string {
  const candidates = [
    fileURLToPath(new URL('../../../client/dist/favicon.ico', import.meta.url)),
    fileURLToPath(new URL('../../../client/public/favicon.ico', import.meta.url)),
    fileURLToPath(new URL('../../../desktop/src-tauri/icons/icon.ico', import.meta.url)),
  ];
  return candidates.find((p) => existsSync(p)) ?? '';
}

export interface PickOptions {
  kind: 'folder' | 'file';
  title?: string;
  start?: string; // where the dialog opens: this folder, or this file's folder
  filter?: string; // a file: "Programs|*.exe|All files|*.*"
}

// The path in what PowerShell printed: a progress record it may write first ("#< CLIXML" … "</Objs>") is not part of it.
export function pickedPath(out: string) {
  const end = out.lastIndexOf('</Objs>');
  return (end >= 0 ? out.slice(end + '</Objs>'.length) : out).trim();
}

// The path picked, or null when the dialog was cancelled. One dialog at a time: a second click waits for nothing.
let open = false;
export async function pickPath(o: PickOptions): Promise<string | null> {
  if (process.platform !== 'win32') throw new HttpError(501, 'The Explorer dialog is only on Windows: type the path');
  if (open) throw new HttpError(409, 'A dialog to pick a path is already open: look for it behind this window');
  open = true;
  try {
    const start = o.start && existsSync(o.start) ? o.start : '';
    const out = await new Promise<string>((resolve, reject) =>
      execFile(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED],
        { env: { ...process.env, PICK_KIND: o.kind, PICK_TITLE: o.title ?? '', PICK_START: start, PICK_FILTER: o.filter ?? 'All files|*.*', PICK_ICON: appIconPath() }, timeout: 30 * 60_000, windowsHide: true, encoding: 'utf8' },
        (err, stdout, stderr) => (err ? reject(new Error(stderr.trim().split('\n')[0] || err.message)) : resolve(stdout)),
      ),
    );
    const picked = pickedPath(out);
    if (!picked) return null;
    // what the dialog gave must be what was asked for
    const isDir = existsSync(picked) && statSync(picked).isDirectory();
    if (!path.isAbsolute(picked) || isDir !== (o.kind === 'folder')) throw new HttpError(400, `Not a ${o.kind}: ${picked}`);
    return picked;
  } finally {
    open = false;
  }
}
