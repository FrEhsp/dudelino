# Welche Programme eine Datei benutzen (Restart Manager, wie der Installer), und ob sie sich zum Schreiben öffnen lässt.
param([string]$datei)
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class RM {
  [StructLayout(LayoutKind.Sequential)] public struct U { public int pid; public System.Runtime.InteropServices.ComTypes.FILETIME start; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct P {
    public U u; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string name;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string dienst; public int art; public uint stand; public uint sitzung; [MarshalAs(UnmanagedType.Bool)] public bool neustart; }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint h, int f, StringBuilder key);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint h);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint n, string[] files, uint a, IntPtr b, uint c, IntPtr d);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h, out uint need, ref uint n, [In, Out] P[] p, ref uint why);
  public static string Wer(string f) {
    uint h; var key = new StringBuilder(64); int r = RmStartSession(out h, 0, key); if (r != 0) return "RmStartSession " + r;
    try {
      r = RmRegisterResources(h, 1, new[] { f }, 0, IntPtr.Zero, 0, IntPtr.Zero); if (r != 0) return "RmRegisterResources " + r;
      uint need, n = 20, why = 0; var p = new P[20]; r = RmGetList(h, out need, ref n, p, ref why);
      var s = "RmGetList " + r + ", " + n + " Programme";
      for (int i = 0; i < n && r == 0; i++) s += " | " + p[i].u.pid + " " + p[i].name + " Dienst=" + p[i].dienst + " Art=" + p[i].art;
      return s;
    } finally { RmEndSession(h); }
  }
}
'@
"$(Get-Date -Format HH:mm:ss) $([RM]::Wer($datei))"
Get-ChildItem (Split-Path $datei) -Filter '*.exe' | ForEach-Object { "  $($_.Name) $($_.Length)" }
Get-Process Dudelino*, Xta* -ErrorAction SilentlyContinue | ForEach-Object { "  läuft: $($_.Id) $($_.ProcessName) seit $($_.StartTime) beendet=$($_.HasExited)" }
try { [IO.File]::Open($datei, 'Open', 'ReadWrite', 'ReadWrite,Delete').Dispose(); '  lässt sich zum Schreiben öffnen' } catch { "  $($_.Exception.Message)" }
