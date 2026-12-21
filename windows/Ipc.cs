using System;
using System.IO;
using System.IO.Pipes;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Tossy
{
    /// <summary>
    /// Une seule copie de Tossy tourne : un second lancement (raccourci, « Envoyer vers ») lui passe sa demande
    /// par un tube nommé, propre à la session de l'utilisateur.
    /// </summary>
    static class Ipc
    {
        static string PipeName => "Tossy.Windows." + WindowsIdentity.GetCurrent().User?.Value;

        public static bool Send(string[] message)
        {
            try
            {
                using (var pipe = new NamedPipeClientStream(".", PipeName, PipeDirection.Out))
                {
                    pipe.Connect(3000);
                    var bytes = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(message));
                    pipe.Write(bytes, 0, bytes.Length);
                    pipe.Flush();
                    return true;
                }
            }
            catch (Exception) { return false; }
        }

        /// <summary>Écoute les demandes ; <paramref name="onMessage"/> est appelé sur le fil de l'interface.</summary>
        public static void Listen(SynchronizationContext ui, Action<string[]> onMessage)
        {
            var t = new Thread(() =>
            {
                while (true)
                {
                    try
                    {
                        using (var pipe = new NamedPipeServerStream(PipeName, PipeDirection.In, 1, PipeTransmissionMode.Byte))
                        {
                            pipe.WaitForConnection();
                            using (var ms = new MemoryStream())
                            {
                                pipe.CopyTo(ms);
                                var msg = new JavaScriptSerializer().Deserialize<string[]>(Encoding.UTF8.GetString(ms.ToArray()));
                                if (msg != null && msg.Length > 0) ui.Post(_ => onMessage(msg), null);
                            }
                        }
                    }
                    catch (Exception) { Thread.Sleep(500); }
                }
            }) { IsBackground = true, Name = "tossy-ipc" };
            t.Start();
        }
    }
}
