using System;
using System.IO;

namespace Tossy
{
    /// <summary>Journal minimal (%LOCALAPPDATA%\Tossy\tossy.log), pour comprendre un souci après coup.</summary>
    static class Log
    {
        static readonly object gate = new object();

        public static void Write(string message)
        {
            try
            {
                lock (gate)
                {
                    Directory.CreateDirectory(Paths.Data);
                    var file = Environment.GetEnvironmentVariable("TOSSY_LOG") ?? Path.Combine(Paths.Data, "tossy.log");
                    if (File.Exists(file) && new FileInfo(file).Length > 512 * 1024) File.Delete(file);
                    File.AppendAllText(file, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + message + Environment.NewLine);
                }
            }
            catch { /* le journal ne doit jamais gêner */ }
        }
    }
}
