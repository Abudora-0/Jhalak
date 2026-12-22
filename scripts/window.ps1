# Inspect and drive the real Jhalak window, which the web debugger cannot see.
# window.ps1 -ProcessId 123 -Action shot -Out a.png
# window.ps1 -ProcessId 123 -Action size -Width 900 -Height 600
param(
  [Parameter(Mandatory)][int]$ProcessId,
  [ValidateSet('shot', 'size', 'info', 'accept')][string]$Action = 'info',
  [int]$Width, [int]$Height, [string]$Out
)

Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  public delegate bool Each(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static List<IntPtr> Of(uint pid) {
    var found = new List<IntPtr>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      Rect r; GetWindowRect(h, out r);
      if (p == pid && IsWindowVisible(h) && r.R - r.L > 100) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
[void][Win]::SetProcessDPIAware()
$top = [IntPtr](-1); $notTop = [IntPtr](-2)

if ($Action -eq 'accept') {
  # Presses the default button of a file dialog that belongs to this process
  foreach ($try in 1..40) {
    foreach ($h in [Win]::Of($ProcessId)) {
      $class = New-Object Text.StringBuilder 64
      [void][Win]::GetClassName($h, $class, 64)
      if ("$class" -eq '#32770') {
        Start-Sleep -Milliseconds 600
        [void][Win]::PostMessage($h, 0x111, [IntPtr]1, [IntPtr]::Zero)
        'accepted'; exit
      }
    }
    Start-Sleep -Milliseconds 150
  }
  'no dialog'; exit
}

foreach ($h in [Win]::Of($ProcessId)) {
  if ($Action -eq 'size') { [void][Win]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, $Width, $Height, 0x16) }
  $r = New-Object Win+Rect
  [void][Win]::GetWindowRect($h, [ref]$r)
  $title = New-Object Text.StringBuilder 256
  [void][Win]::GetWindowText($h, $title, 256)
  "$h '$title' $($r.L),$($r.T) $($r.R - $r.L)x$($r.B - $r.T)"

  if ($Action -eq 'shot') {
    # A screen copy is the only capture that shows video and page composed together
    [void][Win]::SetWindowPos($h, $top, 0, 0, 0, 0, 0x13)
    Start-Sleep -Milliseconds 250
    $bmp = New-Object Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
    $bmp.Save($Out)
    $g.Dispose(); $bmp.Dispose()
    [void][Win]::SetWindowPos($h, $notTop, 0, 0, 0, 0, 0x13)
    break
  }
}
