// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Duskreader for PC")]
[assembly: AssemblyProduct("Duskreader for PC")]

/// <summary>
/// "Duskreader PC.exe": starts the server with the Java in the runtime folder and no console window, and shows a small
/// window until it answers. Takes -DataDir and -Port, like Start-DuskreaderPC.ps1, and must start the server the same
/// way. Written for the C# 5 compiler that comes with Windows.
/// </summary>
static class DuskreaderLauncher
{
    const string AppName = "Duskreader for PC";

    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DuskreaderPC");
        int port = 4590;
        for (int i = 0; i + 1 < args.Length; i += 2)
        {
            if (args[i].Equals("-DataDir", StringComparison.OrdinalIgnoreCase)) dataDir = Path.GetFullPath(args[i + 1]);
            else if (args[i].Equals("-Port", StringComparison.OrdinalIgnoreCase)) int.TryParse(args[i + 1], out port);
        }

        bool first;
        using (new Mutex(true, "DuskreaderPC-starting-" + port, out first))
        {
            // a second double-click while it is still starting
            if (!first) return 0;
            try
            {
                if (Answers(port))
                {
                    Process.Start("http://localhost:" + port);
                    return 0;
                }
                Process server = StartServer(appDir, dataDir, port);
                using (var window = new StartingWindow(server, port, dataDir)) Application.Run(window);
                return 0;
            }
            catch (Exception e)
            {
                MessageBox.Show(
                    "Duskreader could not start.\n\n" + e.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }
    }

    static Process StartServer(string appDir, string dataDir, int port)
    {
        string java = Path.Combine(appDir, @"runtime\bin\javaw.exe");
        string jar = Path.Combine(appDir, "Duskreader-PC-Server.jar");
        string webUI = Path.Combine(appDir, "webUI");
        foreach (string needed in new[] { java, jar, Path.Combine(webUI, "index.html") })
        {
            if (!File.Exists(needed))
                throw new FileNotFoundException(
                    "This file is missing:\n" + needed + "\n\nUnzip the whole DuskreaderPC folder and start it from there.");
        }

        // Suwayomi serves a custom web interface from the data folder
        string served = Path.Combine(dataDir, "webUI");
        if (Directory.Exists(served)) Directory.Delete(served, true);
        CopyFolder(webUI, served);
        string revision = Path.Combine(served, "revision");
        if (!File.Exists(revision)) File.WriteAllText(revision, "r0");

        // its own temp folder, so a normal Suwayomi running at the same time isn't affected
        string temp = Path.Combine(dataDir, "tmp");
        Directory.CreateDirectory(temp);

        var arguments = new List<string>
        {
            "-Djava.io.tmpdir=" + temp,
            "-Dsuwayomi.tachidesk.config.server.rootDir=" + dataDir,
            "-Dsuwayomi.tachidesk.config.server.port=" + port,
            "-Dsuwayomi.tachidesk.config.server.webUIEnabled=true",
            "-Dsuwayomi.tachidesk.config.server.webUIFlavor=CUSTOM",
            "-Dduskreader.appDir=" + appDir,
            "-jar",
            jar,
        };
        return Process.Start(new ProcessStartInfo(java, string.Join(" ", arguments.ConvertAll(Quote).ToArray()))
        {
            UseShellExecute = false,
            // not the app folder, which an update replaces
            WorkingDirectory = dataDir,
        });
    }

    /// <summary>Quotes an argument the way Windows programs read it back.</summary>
    static string Quote(string argument)
    {
        var quoted = new StringBuilder("\"");
        int backslashes = 0;
        foreach (char c in argument)
        {
            if (c == '\\') { backslashes++; continue; }
            quoted.Append('\\', c == '"' ? backslashes * 2 + 1 : backslashes).Append(c);
            backslashes = 0;
        }
        return quoted.Append('\\', backslashes * 2).Append('"').ToString();
    }

    static void CopyFolder(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (string file in Directory.GetFiles(from)) File.Copy(file, Path.Combine(to, Path.GetFileName(file)), true);
        foreach (string folder in Directory.GetDirectories(from)) CopyFolder(folder, Path.Combine(to, Path.GetFileName(folder)));
    }

    /// <summary>Whether something answers on the port. An error page, such as a login, counts too.</summary>
    internal static bool Answers(int port)
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/");
            request.Proxy = null;
            request.Timeout = 1500;
            request.AllowAutoRedirect = false;
            using (request.GetResponse()) return true;
        }
        catch (WebException e)
        {
            return e.Response != null;
        }
    }
}

/// <summary>Shown until the server answers; it then opens the browser itself.</summary>
class StartingWindow : Form
{
    // a server that listens on another address never answers on this one
    static readonly TimeSpan GiveUpAfter = TimeSpan.FromMinutes(2);

    readonly Process server;
    readonly int port;
    readonly string dataDir;
    readonly DateTime started = DateTime.Now;

    public StartingWindow(Process server, int port, string dataDir)
    {
        this.server = server;
        this.port = port;
        this.dataDir = dataDir;

        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Duskreader for PC";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10);
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(400, 150);
        Controls.Add(new Label
        {
            Text = "Starting Duskreader…",
            Font = new Font("Segoe UI Semibold", 13),
            Location = new Point(20, 18),
            AutoSize = true,
        });
        Controls.Add(new Label
        {
            Text = "Your browser opens when it's ready. To close Duskreader later, right-click its icon next to the clock "
                + "and choose Quit.",
            Location = new Point(22, 52),
            Size = new Size(356, 44),
        });
        Controls.Add(new ProgressBar
        {
            Style = ProgressBarStyle.Marquee,
            Location = new Point(24, 112),
            Size = new Size(352, 14),
        });
        new Thread(WaitForServer) { IsBackground = true }.Start();
    }

    void WaitForServer()
    {
        while (!server.HasExited && DateTime.Now - started < GiveUpAfter)
        {
            if (DuskreaderLauncher.Answers(port)) break;
            Thread.Sleep(400);
        }
        bool failed = server.HasExited && server.ExitCode != 0;
        try
        {
            Invoke((MethodInvoker)delegate
            {
                if (failed)
                {
                    Hide();
                    MessageBox.Show(
                        "Duskreader stopped while it was starting.\n\nIts log is in:\n" + Path.Combine(dataDir, "logs"),
                        Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                Close();
            });
        }
        catch (InvalidOperationException)
        {
            // the window was closed first
        }
    }
}
