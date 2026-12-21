using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;

namespace Tossy
{
    /// <summary>
    /// Les DLL de WebView2 voyagent dans l'exe : les DLL .NET sont chargées depuis les ressources,
    /// le chargeur natif est extrait dans le dossier de données de Tossy.
    /// </summary>
    static class Embedded
    {
        public static void Init()
        {
            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                var name = new AssemblyName(e.Name).Name;
                using (var res = Assembly.GetExecutingAssembly().GetManifestResourceStream("lib/" + name + ".dll"))
                {
                    if (res == null) return null;
                    var bytes = new byte[res.Length];
                    res.Read(bytes, 0, bytes.Length);
                    return Assembly.Load(bytes);
                }
            };
        }

        /// <summary>Dossier contenant WebView2Loader.dll pour l'architecture du processus (extrait au besoin).</summary>
        public static string LoaderFolder()
        {
            string arch;
            switch (RuntimeInformation.ProcessArchitecture)
            {
                case Architecture.Arm64: arch = "arm64"; break;
                case Architecture.X86: arch = "x86"; break;
                default: arch = "x64"; break;
            }
            var version = Assembly.GetExecutingAssembly().GetName().Version.ToString();
            var dir = Path.Combine(Paths.Data, "bin", version, arch);
            var file = Path.Combine(dir, "WebView2Loader.dll");
            using (var res = Assembly.GetExecutingAssembly().GetManifestResourceStream("native/" + arch + "/WebView2Loader.dll"))
            {
                if (res == null) return null;
                if (!File.Exists(file) || new FileInfo(file).Length != res.Length)
                {
                    Directory.CreateDirectory(dir);
                    var tmp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
                    using (var f = File.Create(tmp)) res.CopyTo(f);
                    try { File.Copy(tmp, file, true); } catch (IOException) { /* déjà là, utilisé par une autre instance */ }
                    try { File.Delete(tmp); } catch { }
                }
            }
            return dir;
        }

        public static Stream Resource(string name) => Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
    }
}
