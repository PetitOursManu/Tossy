using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace Tossy
{
    /// <summary>L'icône dans la zone de notification, son menu, et les notifications Windows.</summary>
    sealed class TrayApp : ApplicationContext
    {
        readonly NotifyIcon icon;
        readonly MainForm form;
        readonly ToolStripMenuItem autostartItem;
        Action balloonClick;

        public TrayApp(bool background, string[] files)
        {
            form = new MainForm(this);

            var menu = new ContextMenuStrip();
            var open = new ToolStripMenuItem(L.T("Ouvrir Tossy", "Open Tossy"), null, (s, e) => form.ShowPopup());
            open.Font = new Font(open.Font, FontStyle.Bold);
            menu.Items.Add(open);
            menu.Items.Add(L.T("Ouvrir le dossier de réception", "Open the received files folder"), null, (s, e) => OpenFolder());
            menu.Items.Add(L.T("Changer de dossier de réception…", "Change the received files folder…"), null, (s, e) => form.PickFolder());
            autostartItem = new ToolStripMenuItem(L.T("Lancer au démarrage de Windows", "Start with Windows"), null, (s, e) => SetAutostart(!Settings.Autostart));
            menu.Items.Add(autostartItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(L.T("Changer de serveur…", "Change server…"), null, (s, e) => form.ShowSetup(prefill: true));
            menu.Items.Add(L.T("Quitter Tossy", "Quit Tossy"), null, (s, e) => Quit());
            menu.Opening += (s, e) => autostartItem.Checked = Settings.Autostart;

            icon = new NotifyIcon
            {
                Icon = AppIcon.Small(),
                Text = "Tossy",
                ContextMenuStrip = menu,
                Visible = true,
            };
            icon.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) form.Toggle(); };
            icon.BalloonTipClicked += (s, e) => { var a = balloonClick; balloonClick = null; a?.Invoke(); };
            icon.BalloonTipClosed += (s, e) => balloonClick = null;

            Ipc.Listen(SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext(), OnMessage);

            form.Start();
            if (files.Length > 0) form.ShareFiles(files);
            else if (!background || Settings.Server == null) form.ShowPopup();
        }

        void OnMessage(string[] msg)
        {
            switch (msg[0])
            {
                case "show": form.ShowPopup(); break;
                case "files": form.ShareFiles(msg.Skip(1).ToArray()); break;
                case "quit": Quit(); break;
            }
        }

        public void SetAutostart(bool on)
        {
            Settings.Autostart = on;
            try { Installer.ApplyAutostart(); } catch { }
            form.PostState();
        }

        /// <summary>Notification Windows ; <paramref name="onClick"/> est appelé si on clique dessus.</summary>
        public void Notify(string title, string body, Action onClick)
        {
            balloonClick = onClick;
            icon.ShowBalloonTip(6000, title, string.IsNullOrEmpty(body) ? " " : body, ToolTipIcon.None);
        }

        public static void OpenFolder()
        {
            var dir = Settings.Folder;
            try { Directory.CreateDirectory(dir); } catch { }
            Process.Start(new ProcessStartInfo("explorer.exe", "\"" + dir + "\"") { UseShellExecute = true });
        }

        /// <summary>Relance Tossy (sans ouvrir la fenêtre), par exemple après un arrêt du moteur web.</summary>
        public void Restart()
        {
            try { Process.Start(new ProcessStartInfo(Paths.Exe, "--background --restart --no-install") { UseShellExecute = false }); }
            catch (Exception) { return; }
            Quit();
        }

        public void Quit()
        {
            icon.Visible = false;
            icon.Dispose();
            form.Shutdown();
            ExitThread();
        }
    }

    static class AppIcon
    {
        static Icon Load(Size size)
        {
            using (var s = Embedded.Resource("Tossy.ico")) return new Icon(s, size);
        }
        public static Icon Small() => Load(SystemInformation.SmallIconSize);
        public static Icon Large() => Load(SystemInformation.IconSize);

        /// <summary>Le logo en PNG (l'image 256 px du .ico), pour les écrans de l'appli.</summary>
        public static string PngDataUri()
        {
            using (var s = Embedded.Resource("Tossy.ico"))
            using (var ms = new MemoryStream())
            {
                s.CopyTo(ms);
                var b = ms.ToArray();
                int count = BitConverter.ToUInt16(b, 4), best = -1, bestSize = 0;
                for (int i = 0; i < count; i++)
                {
                    int e = 6 + 16 * i, size = b[e] == 0 ? 256 : b[e], o = BitConverter.ToInt32(b, e + 12);
                    bool png = b[o] == 0x89 && b[o + 1] == (byte)'P';
                    if (png && size > bestSize) { best = i; bestSize = size; }
                }
                if (best < 0) return "";
                int len = BitConverter.ToInt32(b, 6 + 16 * best + 8), off = BitConverter.ToInt32(b, 6 + 16 * best + 12);
                return "data:image/png;base64," + Convert.ToBase64String(b, off, len);
            }
        }
    }
}
