using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Tossy
{
    /// <summary>
    /// Installation sans droits administrateur, dans le profil : Tossy.exe est copié dans
    /// %LOCALAPPDATA%\Programs\Tossy, avec un raccourci dans le menu Démarrer, une entrée dans
    /// « Envoyer vers », le lancement à l'ouverture de session et une ligne dans Paramètres → Applications.
    /// Relancer un Tossy.exe plus récent met à jour la copie installée.
    /// </summary>
    static class Installer
    {
        static string Dir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Tossy");
        static string InstalledExe => Path.Combine(Dir, "Tossy.exe");
        static string StartMenuLink => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Tossy.lnk");
        static string SendToLink => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.SendTo), "Tossy.lnk");
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Tossy";

        static bool SamePath(string a, string b) =>
            string.Equals(Path.GetFullPath(a).TrimEnd('\\'), Path.GetFullPath(b).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);

        /// <summary>Renvoie true si la copie installée a été lancée à notre place (on s'arrête alors).</summary>
        public static bool InstallAndRelaunch(string[] args)
        {
            if (SamePath(Paths.Exe, InstalledExe))
            {
                try { RegisterShell(); } catch { /* pas bloquant */ }
                return false;
            }
            try
            {
                bool identical = File.Exists(InstalledExe) && File.ReadAllBytes(InstalledExe).SequenceEqual(File.ReadAllBytes(Paths.Exe));
                if (!identical)
                {
                    StopRunning();
                    Directory.CreateDirectory(Dir);
                    File.Copy(Paths.Exe, InstalledExe, true);
                }
                Process.Start(new ProcessStartInfo(InstalledExe, string.Join(" ", args.Select(Quote))) { UseShellExecute = false });
                return true;
            }
            catch (Exception)
            {
                return false; // pas installable (dossier verrouillé…) : Tossy tourne là où il est
            }
        }

        static string Quote(string a) => "\"" + a.Replace("\"", "\\\"") + "\"";

        /// <summary>Demande à la copie en cours de s'arrêter, et attend qu'elle l'ait fait.</summary>
        static void StopRunning()
        {
            if (!Mutex.TryOpenExisting(Program.MutexName, out var m)) return;
            m.Dispose();
            Ipc.Send(new[] { "quit" });
            for (int i = 0; i < 50; i++)
            {
                Thread.Sleep(100);
                if (!Mutex.TryOpenExisting(Program.MutexName, out m)) break;
                m.Dispose();
            }
            Thread.Sleep(300); // le temps que l'exe soit libéré
        }

        static void RegisterShell()
        {
            Shortcut(StartMenuLink, "", "Tossy");
            Shortcut(SendToLink, "", "Tossy");
            using (var k = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                k.SetValue("DisplayName", "Tossy");
                k.SetValue("DisplayIcon", InstalledExe + ",0");
                k.SetValue("DisplayVersion", Paths.Version);
                k.SetValue("Publisher", "Tossy");
                k.SetValue("InstallLocation", Dir);
                k.SetValue("UninstallString", Quote(InstalledExe) + " --uninstall");
                k.SetValue("NoModify", 1);
                k.SetValue("NoRepair", 1);
                k.SetValue("EstimatedSize", (int)(new FileInfo(InstalledExe).Length / 1024));
            }
            ApplyAutostart();
        }

        /// <summary>Inscrit (ou retire) Tossy du lancement à l'ouverture de session, selon le réglage.</summary>
        public static void ApplyAutostart()
        {
            using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (Settings.Autostart) k.SetValue("Tossy", Quote(Paths.Exe) + " --background");
                else k.DeleteValue("Tossy", false);
            }
        }

        static void Shortcut(string path, string arguments, string description)
        {
            var type = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(type);
            object lnk = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
            var lt = lnk.GetType();
            lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { Paths.Exe });
            lt.InvokeMember("Arguments", BindingFlags.SetProperty, null, lnk, new object[] { arguments });
            lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { Path.GetDirectoryName(Paths.Exe) });
            lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { Paths.Exe + ",0" });
            lt.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { description });
            lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
        }

        public static void Uninstall()
        {
            StopRunning();
            var folder = Settings.Folder;
            using (var k = Registry.CurrentUser.CreateSubKey(RunKey)) k.DeleteValue("Tossy", false);
            try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
            foreach (var f in new[] { StartMenuLink, SendToLink }) try { File.Delete(f); } catch { }
            Settings.DeleteAll();
            // Moteur web et session : effacés (le moteur peut mettre un instant à se fermer).
            for (int i = 0; i < 10 && Directory.Exists(Paths.Data); i++)
            {
                try { Directory.Delete(Paths.Data, true); } catch { Thread.Sleep(500); }
            }
            MessageBox.Show(
                L.T("Tossy est désinstallé.\n\nLes fichiers reçus restent dans " + folder + ".",
                    "Tossy has been uninstalled.\n\nReceived files are still in " + folder + "."),
                "Tossy", MessageBoxButtons.OK, MessageBoxIcon.Information);
            if (SamePath(Path.GetDirectoryName(Paths.Exe), Dir))
            {
                // L'exe ne peut pas s'effacer lui-même pendant qu'il tourne : cmd s'en charge une fois ce message fermé.
                Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q " + Quote(Dir))
                    { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden });
            }
        }
    }
}
