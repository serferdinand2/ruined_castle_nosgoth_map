// drive.exe: works the editor's window from the command line.
//   drive list                     every window of the editor and the controls in it
//   drive wait <seconds>           until the editor's window is there and not busy
//   drive say <command> ...        types commands into the box at the bottom of the window, each one
//                                  after the editor has finished the one before; @<file> stands for
//                                  the lines of that file
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Drive
{
    delegate bool Each(IntPtr w, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr w, Each f, IntPtr p);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr w);
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr w, int id);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr w);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr w, uint m, IntPtr a, StringBuilder s, uint f, uint ms, out IntPtr r);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr w, uint m, IntPtr a, string s, uint f, uint ms, out IntPtr r);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);
    const uint SetText = 0x0C, Close = 0x10, Click = 0xF5, GetText = 0x0D, KeyDown = 0x100, KeyUp = 0x101;

    static string Class(IntPtr w) { var s = new StringBuilder(200); GetClassName(w, s, 200); return s.ToString(); }
    static string Text(IntPtr w) { var s = new StringBuilder(2000); IntPtr r; SendMessageTimeout(w, GetText, (IntPtr)2000, s, 2, 500, out r); return s.ToString().Replace("\r", "").Replace("\n", " / "); }
    static bool IsEditor(IntPtr w)
    {
        uint id; GetWindowThreadProcessId(w, out id);
        try { string n = Process.GetProcessById((int)id).ProcessName.ToUpper(); return n.StartsWith("UDK") || n.StartsWith("UNSETUP"); } catch { return false; }
    }

    const int CommandBox = 21491;
    static IntPtr box, box_edit;
    static string busy, message;
    static readonly System.Collections.Generic.HashSet<IntPtr> asked = new System.Collections.Generic.HashSet<IntPtr>();

    // looks at the editor's windows: is the main window there, and does a message stand in front of it?
    static void Look()
    {
        box = box_edit = IntPtr.Zero; busy = message = null;
        EnumWindows((w, p) =>
        {
            if (!IsEditor(w) || !IsWindowVisible(w)) return true;
            string title = Text(w);
            if (title == "Content Browser") { PostMessage(w, Close, IntPtr.Zero, IntPtr.Zero); return true; }  // it draws every new material, and that makes the editor crash
            if (title == "Map Check" || title == "Lighting Results") { PostMessage(w, Close, IntPtr.Zero, IntPtr.Zero); return true; }   // only lists of hints, also in the log
            if (Class(w) == "#32770" && title != "WPFFrame") busy = title;
            if (title == "Lighting Build Options" && !asked.Contains(w))
            {   // the light's window comes with everything set; "Build Quality" is the one window.sh wrote into the settings (LIGHT)
                asked.Add(w); PostMessage(GetDlgItem(w, 5100), Click, IntPtr.Zero, IntPtr.Zero);
            }
            if (title == "Overwrite existing file?") PostMessage(GetDlgItem(w, 6002), Click, IntPtr.Zero, IntPtr.Zero);   // a command that went in twice: "Keep All"
            if (title == "Message" || title.StartsWith("Warning"))     // the editor objects to something, or asks, and waits for an answer
                EnumChildWindows(w, (c, q) => { if ((Class(c) == "Static" || Class(c) == "Edit") && Text(c) != "") message = Text(c); return true; }, IntPtr.Zero);
            EnumChildWindows(w, (c, q) =>
            {
                if (GetDlgCtrlID(c) == CommandBox) box = c;
                else if (box != IntPtr.Zero && box_edit == IntPtr.Zero && Class(c) == "Edit" && GetParent(c) == box) box_edit = c;
                return true;
            }, IntPtr.Zero);
            return true;
        }, IntPtr.Zero);
    }

    static void List()
    {
        EnumWindows((w, p) =>
        {
            if (!IsEditor(w)) return true;
            Console.WriteLine("{0} [{1}] \"{2}\"{3}", w, Class(w), Text(w), IsWindowVisible(w) ? "" : " (hidden)");
            EnumChildWindows(w, (c, q) =>
            {
                string t = Text(c), kind = Class(c);
                if (t != "" || kind == "Edit" || kind == "ComboBox") Console.WriteLine("    {0} id {1} [{2}] \"{3}\"", c, GetDlgCtrlID(c), kind, t);
                return true;
            }, IntPtr.Zero);
            return true;
        }, IntPtr.Zero);
    }

    const int LongestCommand = 1800;   // seconds
    const int LongestLight = 4 * 3600; // the final light takes many times as long as the quick one

    // until the editor has answered, with nothing in front of its window and nothing new in its log, for `calm` milliseconds.
    // While it imports a map it answers too, and would start the next command in the middle of that.
    static bool Wait(int seconds, int calm)
    {
        var all = Stopwatch.StartNew(); var quiet = Stopwatch.StartNew(); long size = 0;
        while (all.Elapsed.TotalSeconds < seconds)
        {
            if (Process.GetProcessesByName("UDK").Length == 0) { Console.WriteLine("the editor has closed"); return false; }
            Look();
            if (message != null) { Console.WriteLine("the editor says: " + message); return false; }
            IntPtr r;
            bool ready = box_edit != IntPtr.Zero && busy == null && SendMessageTimeout(box_edit, 0, IntPtr.Zero, "", 2, 1000, out r) != IntPtr.Zero;
            long now = calm > 0 && System.IO.File.Exists(Log) ? new System.IO.FileInfo(Log).Length : 0;
            if (!ready || now != size) { quiet.Restart(); size = now; }
            else if (quiet.ElapsedMilliseconds >= calm) return true;
            Thread.Sleep(100);
        }
        Console.WriteLine(box_edit == IntPtr.Zero ? "no editor window" : busy == null ? "the editor doesn't answer" : "in front of the window: " + busy);
        return false;
    }

    // the editor writes every command it takes into its log
    static readonly string Log = System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"..\install\udk\UDKGame\Logs\Launch.log");
    // the text waits until the editor is done with the command before; only then the key follows, so it can't meet an older text
    static void Type(IntPtr box, string text)
    {
        IntPtr r;
        for (int i = 0; i < 60 && SendMessageTimeout(box, SetText, IntPtr.Zero, text, 2, 10000, out r) == IntPtr.Zero; i++) { }
        // the key alone: the editor's own message loop makes the character from it
        PostMessage(box, KeyDown, (IntPtr)13, (IntPtr)1); PostMessage(box, KeyUp, (IntPtr)13, (IntPtr)1);
    }

    static string Since(long from)
    {
        using (var f = new System.IO.FileStream(Log, System.IO.FileMode.Open, System.IO.FileAccess.Read, System.IO.FileShare.ReadWrite | System.IO.FileShare.Delete))
        {
            f.Seek(from, System.IO.SeekOrigin.Begin);
            return new System.IO.StreamReader(f, Encoding.Default).ReadToEnd();
        }
    }

    // Did the editor take the command? Its log says so, but the last line of the log stays in the editor's memory until
    // the next one comes. So numbered marks, which mean nothing to the editor, follow the command. It got lost when a mark
    // is in the log and the command isn't. The clock can't tell: importing a picture takes 10 seconds.
    // A command for the whole map may answer while it works, and a mark in the middle of it makes the editor crash,
    // so there the mark waits until everything is quiet. Building paths says "Build time" at its end, light "Shadowmap texture memory".
    static int mark;
    static bool Taken(IntPtr box, string command, long from)
    {
        double next = 0.3; int first = mark + 1;
        bool map = !command.StartsWith("NEW "), paths = command == "BUILDPATHS", light = command == "BUILDLIGHTING";
        var clock = Stopwatch.StartNew(); var quiet = Stopwatch.StartNew(); long size = 0;
        while (clock.Elapsed.TotalSeconds < (light ? LongestLight : LongestCommand))
        {
            if (Process.GetProcessesByName("UDK").Length == 0) { Console.WriteLine("the editor has closed"); return false; }
            string text = Since(from);
            if (paths ? text.Contains("Log: Build time") : light ? text.Contains("Shadowmap texture memory") : text.Contains("Cmd: " + command) && (!map || quiet.ElapsedMilliseconds > 2500)) return true;
            if (!text.Contains("Cmd: " + command))
                for (int i = first; i <= mark; i++) if (text.Contains("Cmd: MARK " + i + ".")) return false;
            if (map)
            {
                IntPtr r; Look();
                if (message != null) { Console.WriteLine("the editor says: " + message); return false; }
                if (text.Length != size || busy != null || SendMessageTimeout(box, 0, IntPtr.Zero, "", 2, 500, out r) == IntPtr.Zero) { quiet.Restart(); size = text.Length; }
                if (!light && quiet.Elapsed.TotalSeconds > (paths ? 30 : 4)) { Type(box, "MARK " + ++mark + "."); quiet.Restart(); }
                Thread.Sleep(100);
            }
            else if (clock.Elapsed.TotalSeconds > next) { Type(box, "MARK " + ++mark + "."); next = clock.Elapsed.TotalSeconds + 0.5; }
            Thread.Sleep(15);
        }
        return false;
    }

    static int Main(string[] a)
    {
        if (a.Length == 1 && a[0] == "list") { List(); return 0; }
        if (a.Length == 2 && a[0] == "wait") return Wait(int.Parse(a[1]), 1000) ? 0 : 1;
        if (a.Length > 1 && a[0] == "say")
        {
            var all = new System.Collections.Generic.List<string>();
            for (int i = 1; i < a.Length; i++)
                if (a[i].StartsWith("@")) all.AddRange(System.IO.File.ReadAllLines(a[i].Substring(1))); else all.Add(a[i]);
            string before = "";
            foreach (string command in all)
            {
                if (command == "") continue;
                // After a picture the editor still answers for a moment, and only then starts to pack it: two pictures in a row
                // may go in like that, but a command for the map must not. (MAP IMPORTADD 0.2 s after a picture of 2048: the
                // editor crashed when the picture was packed.)
                if (!Wait(LongestCommand, before.StartsWith("NEW ") && command.StartsWith("NEW ") ? 0 : 1000)) return 1;
                before = command;
                long from = new System.IO.FileInfo(Log).Length;
                int tries = 0;
                do
                {
                    if (++tries > 3) { Console.WriteLine("the editor didn't take: " + command); return 1; }
                    Type(box_edit, command);
                } while (!Taken(box_edit, command, from));
            }
            return Wait(LongestCommand, 1000) ? 0 : 1;
        }
        Console.WriteLine("drive list | drive wait <seconds> | drive say <command> ...");
        return 2;
    }
}
