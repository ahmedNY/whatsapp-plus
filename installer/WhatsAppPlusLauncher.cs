using System;
using System.Diagnostics;
using System.IO;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        bool trayOnly = false;
        foreach (string arg in args)
        {
            if (string.Equals(arg, "--tray-only", StringComparison.OrdinalIgnoreCase))
            {
                trayOnly = true;
            }
        }

        if (trayOnly)
        {
            string nodeExe = Path.Combine(root, "runtime", "node.exe");
            string appCjs = Path.Combine(root, "app", "whatsapp-plus.cjs");
            if (!File.Exists(nodeExe) || !File.Exists(appCjs))
            {
                return;
            }

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = "\"" + appCjs + "\"",
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            psi.EnvironmentVariables["WHATSAPP_PLUS_ROOT"] = root;
            Process.Start(psi);
            return;
        }

        string scriptPath = Path.Combine(root, "scripts", "launch-all.ps1");
        if (!File.Exists(scriptPath))
        {
            return;
        }

        ProcessStartInfo ps = new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File \"" + scriptPath + "\"",
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
        };
        ps.EnvironmentVariables["WHATSAPP_PLUS_ROOT"] = root;
        Process.Start(ps);
    }
}
