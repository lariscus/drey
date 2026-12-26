# The boxes of the helper for the owner's own versions (own-versions-helper.ps1): a task dialog of Windows, which looks
# like Drey's own questions and can close by itself. Where Windows does not give one, a plain message box with the same words.

$boxSource = @'
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class DreyBox {
    [StructLayout(LayoutKind.Sequential, Pack = 1, CharSet = CharSet.Unicode)]
    struct Button { public int Id; [MarshalAs(UnmanagedType.LPWStr)] public string Text; }

    delegate int Callback(IntPtr window, uint message, IntPtr w, IntPtr l, IntPtr data);

    [StructLayout(LayoutKind.Sequential, Pack = 1, CharSet = CharSet.Unicode)]
    struct Config {
        public uint Size; public IntPtr Parent; public IntPtr Instance; public uint Flags; public uint CommonButtons;
        [MarshalAs(UnmanagedType.LPWStr)] public string Title; public IntPtr Icon;
        [MarshalAs(UnmanagedType.LPWStr)] public string Heading; [MarshalAs(UnmanagedType.LPWStr)] public string Text;
        public uint ButtonCount; public IntPtr Buttons; public int DefaultButton;
        public uint RadioCount; public IntPtr Radios; public int DefaultRadio;
        [MarshalAs(UnmanagedType.LPWStr)] public string Verification; [MarshalAs(UnmanagedType.LPWStr)] public string Expanded;
        [MarshalAs(UnmanagedType.LPWStr)] public string ExpandedControl; [MarshalAs(UnmanagedType.LPWStr)] public string CollapsedControl;
        public IntPtr FooterIcon; [MarshalAs(UnmanagedType.LPWStr)] public string Footer;
        public Callback Call; public IntPtr CallData; public uint Width;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Context {
        public int Size; public uint Flags; [MarshalAs(UnmanagedType.LPWStr)] public string Source;
        public ushort Architecture; public ushort Language; [MarshalAs(UnmanagedType.LPWStr)] public string Directory;
        public IntPtr Resource; [MarshalAs(UnmanagedType.LPWStr)] public string Application; public IntPtr Module;
    }

    [DllImport("comctl32.dll", CharSet = CharSet.Unicode)]
    static extern int TaskDialogIndirect(ref Config config, out int button, IntPtr radio, IntPtr verification);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateActCtxW(ref Context context);
    [DllImport("kernel32.dll")] static extern bool ActivateActCtx(IntPtr context, out IntPtr cookie);
    [DllImport("kernel32.dll")] static extern bool DeactivateActCtx(uint flags, IntPtr cookie);
    [DllImport("user32.dll")] static extern IntPtr SendMessageW(IntPtr window, uint message, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    // Before the first window: else Windows enlarges the box as a picture, and its words are blurred.
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);

    const uint TIMER = 4, CREATED = 0, CLICK = 0x466, SETICON = 0x80;
    const int CANCEL = 2, SHOW = 5;

    // The icon of the title bar.
    public static IntPtr Small = IntPtr.Zero;

    // Whether the last box could be seen.
    public static bool Seen = false;

    // The place of the pressed button; -1 when `closeWhen` came to be, or the box was closed.
    public static int Show(string title, string heading, string text, string[] buttons, string closeWhen, string themed) {
        int size = Marshal.SizeOf(typeof(Button));
        IntPtr list = Marshal.AllocHGlobal(size * buttons.Length);
        for (int i = 0; i < buttons.Length; i++) {
            Marshal.StructureToPtr(new Button { Id = 100 + i, Text = buttons[i] }, IntPtr.Add(list, i * size), false);
        }
        Callback call = delegate(IntPtr window, uint message, IntPtr w, IntPtr l, IntPtr data) {
            if (message == CREATED) {
                if (Small != IntPtr.Zero) SendMessageW(window, SETICON, IntPtr.Zero, Small);
                SetForegroundWindow(window);
            }
            // The helper is started hidden, and Windows then keeps the first window of a program hidden as well.
            if (message == TIMER && !(Seen = IsWindowVisible(window))) {
                ShowWindow(window, SHOW);
                SetForegroundWindow(window);
                return 0;
            }
            if (message == TIMER && closeWhen != "" && File.Exists(closeWhen)) SendMessageW(window, CLICK, (IntPtr)CANCEL, IntPtr.Zero);
            return 0;
        };
        // Closable, which is what CANCEL needs, and a callback for the timer.
        Config config = new Config { Flags = 0x0008 | 0x0800, Title = title, Heading = heading, Text = text, Icon = (IntPtr)65533,
            ButtonCount = (uint)buttons.Length, Buttons = list, DefaultButton = 100, Call = call };
        config.Size = (uint)Marshal.SizeOf(typeof(Config));
        // Version 6 of the common controls, which has the task dialog, is chosen by a manifest; this one is Windows Forms'.
        Context context = new Context { Flags = 0x008, Source = themed, Resource = (IntPtr)101 };
        context.Size = Marshal.SizeOf(typeof(Context));
        IntPtr cookie = IntPtr.Zero;
        IntPtr handle = CreateActCtxW(ref context);
        bool active = handle != (IntPtr)(-1) && ActivateActCtx(handle, out cookie);
        try {
            int pressed;
            int failed = TaskDialogIndirect(ref config, out pressed, IntPtr.Zero, IntPtr.Zero);
            if (failed != 0) Marshal.ThrowExceptionForHR(failed);
            return pressed >= 100 ? pressed - 100 : -1;
        } finally {
            if (active) DeactivateActCtx(0, cookie);
            Marshal.FreeHGlobal(list);
            GC.KeepAlive(call);
        }
    }
}
'@

# Answers the place of the pressed button in $Buttons, or -1 when the box was closed or $CloseWhen, a file, came to be. The title bar has the icon of $Program.
function Show-Box([string]$Title, [string]$Heading, [string]$Text, [string[]]$Buttons, [string]$CloseWhen = '', [string]$Program = '') {
    Add-Type -AssemblyName System.Windows.Forms
    try {
        if (-not ('DreyBox' -as [type])) { Add-Type -TypeDefinition $boxSource; [DreyBox]::SetProcessDPIAware() | Out-Null }
        Add-Type -AssemblyName System.Drawing
        if ($Program -and (Test-Path -LiteralPath $Program)) { $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($Program); [DreyBox]::Small = $icon.Handle }
        return [DreyBox]::Show($Title, $Heading, $Text, $Buttons, $CloseWhen, [System.Windows.Forms.Form].Assembly.Location)
    }
    catch {
        # Yes, No and Cancel stand for the buttons in their order.
        $kind = @('OK', 'OKCancel', 'YesNoCancel')[$Buttons.Count - 1]
        $names = for ($i = 0; $i -lt $Buttons.Count; $i++) { "$(@(@('OK'), @('OK', 'Cancel'), @('Yes', 'No', 'Cancel'))[$Buttons.Count - 1][$i]) = $($Buttons[$i])" }
        $said = [System.Windows.Forms.MessageBox]::Show("$Heading`n`n$Text`n`n$($names -join "`n")", $Title, $kind, 'Information', 'Button1', 'DefaultDesktopOnly') # which Windows shows itself, so it is seen too
        return @{ OK = 0; Yes = 0; No = 1; Cancel = $Buttons.Count - 1 }["$said"]
    }
}
