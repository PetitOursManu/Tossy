using System;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Windows.Forms;

namespace Tossy
{
    static class Program
    {
        public const string MutexName = "Local\\Tossy.Windows.Instance";

        [STAThread]
        static int Main(string[] args)
        {
            // Avant tout appel à WebView2 : ses DLL sont dans l'exe.
            Embedded.Init();
            AppDomain.CurrentDomain.UnhandledException += (s, e) => Log.Write("Erreur : " + e.ExceptionObject);
            Application.ThreadException += (s, e) => Log.Write("Erreur : " + e.Exception);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Log.Write("Démarrage " + Paths.Version + " " + string.Join(" ", args));
            return Run(args);
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static int Run(string[] args)
        {
            var flags = args.Where(a => a.StartsWith("--")).Select(a => a.ToLowerInvariant()).ToList();
            var files = args.Where(a => !a.StartsWith("--")).ToArray();

            if (flags.Contains("--uninstall"))
            {
                Installer.Uninstall();
                return 0;
            }

            // Lancé depuis Téléchargements (ou ailleurs) : s'installe dans le profil puis relance la copie installée.
            if (!flags.Contains("--no-install") && Installer.InstallAndRelaunch(args)) return 0;

            // Relance demandée par Tossy lui-même : attendre que l'ancienne copie soit fermée.
            if (flags.Contains("--restart"))
            {
                for (int i = 0; i < 100 && Mutex.TryOpenExisting(MutexName, out var old); i++) { old.Dispose(); Thread.Sleep(100); }
            }

            using (var mutex = new Mutex(true, MutexName, out bool first))
            {
                if (!first)
                {
                    Log.Write("Déjà lancé : demande transmise");
                    // Déjà lancé : lui passer la demande (afficher la fenêtre, ou envoyer des fichiers).
                    Ipc.Send(files.Length > 0 ? new[] { "files" }.Concat(files).ToArray() : new[] { "show" });
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new TrayApp(background: flags.Contains("--background"), files: files));
                GC.KeepAlive(mutex);
            }
            return 0;
        }
    }
}
