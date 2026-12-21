using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Web;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace Tossy
{
    /// <summary>
    /// La petite fenêtre de Tossy, ouverte depuis la zone de notification. Elle affiche l'interface du serveur
    /// (la même que dans le navigateur) et reste chargée quand elle est cachée : Tossy reçoit en arrière-plan.
    /// Les fichiers reçus sont enregistrés directement dans le dossier choisi, sans boîte de dialogue.
    /// </summary>
    sealed class MainForm : Form
    {
        static readonly Color Floor = Color.FromArgb(0xE1, 0x0D, 0x67);
        const string SharePath = "/__tossy_share/";

        readonly TrayApp tray;
        readonly WebView2 web;
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        CoreWebView2Environment env;
        CoreWebView2 core;
        bool quitting;

        enum Page { None, Setup, Offline, App }
        Page page = Page.None;
        string appOrigin;          // serveur de la page chargée
        string bridgeScriptId;
        readonly Timer retryTimer = new Timer { Interval = 20000 };

        // Fichiers enregistrés : adresse de téléchargement → chemin sur le disque.
        readonly Dictionary<string, string> saved = new Dictionary<string, string>();
        readonly Dictionary<string, string> saving = new Dictionary<string, string>();
        readonly HashSet<string> openWhenSaved = new HashSet<string>();
        readonly HashSet<string> reserved = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string lastSaved;
        DateTime lastSavedAt;

        // « Envoyer vers → Tossy » : fichiers servis à la page à l'adresse /__tossy_share/<id>.
        readonly Dictionary<string, string> shareFiles = new Dictionary<string, string>();
        Dictionary<string, object> pendingShare;

        public MainForm(TrayApp tray)
        {
            this.tray = tray;
            Text = "Tossy";
            Icon = AppIcon.Large();
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            FormBorderStyle = FormBorderStyle.Sizable;
            MaximizeBox = false;
            MinimizeBox = false;
            TopMost = true; // reste visible pendant qu'on glisse des fichiers depuis l'Explorateur
            BackColor = Floor;
            AutoScaleMode = AutoScaleMode.None;

            web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Floor };
            Controls.Add(web);
            retryTimer.Tick += async (s, e) => { if (page == Page.Offline) await RetryAsync(); };
            SystemEvents.PowerModeChanged += OnPowerModeChanged;
        }

        float Dpi => DeviceDpi / 96f;

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.StyleTitleBar(Handle, Floor.R, Floor.G, Floor.B);
        }

        // ================================================================ démarrage du moteur web

        /// <summary>Crée la fenêtre (cachée) et charge l'interface, pour recevoir même sans l'ouvrir.</summary>
        public async void Start()
        {
            ApplySize();
            CreateControl();
            try
            {
                var loader = Embedded.LoaderFolder();
                if (loader != null) CoreWebView2Environment.SetLoaderDllFolderPath(loader);
                // Caché, l'onglet ne doit pas être ralenti ni mis en veille : il reçoit les fichiers.
                var options = new CoreWebView2EnvironmentOptions(
                    "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
                env = await CoreWebView2Environment.CreateAsync(null, Paths.WebData, options);
                await web.EnsureCoreWebView2Async(env);
            }
            catch (Exception ex)
            {
                Log.Write("WebView2 : " + ex);
                var missing = ex is WebView2RuntimeNotFoundException;
                MessageBox.Show(
                    missing
                        ? L.T("Tossy a besoin de Microsoft Edge WebView2, absent de ce PC. Installe-le depuis le site de Microsoft (« WebView2 Runtime »), puis relance Tossy.",
                              "Tossy needs Microsoft Edge WebView2, which is missing on this PC. Install it from Microsoft's website (\"WebView2 Runtime\"), then start Tossy again.")
                        : L.T("Tossy n'a pas pu démarrer : ", "Tossy could not start: ") + ex.Message,
                    "Tossy", MessageBoxButtons.OK, MessageBoxIcon.Error);
                if (missing) Process.Start(new ProcessStartInfo("https://developer.microsoft.com/microsoft-edge/webview2/") { UseShellExecute = true });
                tray.Quit();
                return;
            }

            core = web.CoreWebView2;
            var st = core.Settings;
            st.IsStatusBarEnabled = false;          // pas d'adresse affichée en bas au survol d'un lien
            st.IsZoomControlEnabled = false;
            st.IsSwipeNavigationEnabled = false;
            st.IsPasswordAutosaveEnabled = false;
#if !DEBUG
            st.AreBrowserAcceleratorKeysEnabled = false; // ni F5, ni Ctrl+P, ni Ctrl+F : une appli, pas un navigateur
            st.AreDevToolsEnabled = false;
#endif
            core.ContextMenuRequested += OnContextMenu;
            core.NavigationStarting += OnNavigationStarting;
            core.NavigationCompleted += OnNavigationCompleted;
            core.NewWindowRequested += OnNewWindow;
            core.DownloadStarting += OnDownloadStarting;
            core.WebMessageReceived += OnWebMessage;
            core.WebResourceRequested += OnWebResource;
            core.ProcessFailed += (s, e) =>
            {
                Log.Write("Moteur web : " + e.ProcessFailedKind + " " + e.Reason);
                // Le moteur entier s'est arrêté : Tossy redémarre (sans fenêtre) pour continuer à recevoir.
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) tray.Restart();
                else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited
                      || e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive) core.Reload();
            };

            if (Settings.Server == null) ShowSetup(prefill: false);
            else LoadApp();
        }

        void ApplySize()
        {
            int w = Settings.Width > 0 ? Settings.Width : 440, h = Settings.Height > 0 ? Settings.Height : 680;
            MinimumSize = new Size((int)(340 * Dpi), (int)(420 * Dpi));
            Size = new Size((int)(w * Dpi), (int)(h * Dpi));
        }

        // ================================================================ fenêtre

        public void Toggle()
        {
            if (Visible) HidePopup();
            else ShowPopup();
        }

        public void ShowPopup()
        {
            if (!Visible)
            {
                PlaceNearTray();
                Show();
            }
            TopMost = true;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            Native.SetForegroundWindow(Handle);
            web.Focus();
        }

        public void HidePopup()
        {
            if (!Visible) return;
            Settings.Width = (int)(Width / Dpi);
            Settings.Height = (int)(Height / Dpi);
            Hide();
        }

        /// <summary>Dans le coin de l'écran où se trouve l'icône de Tossy (côté droit de la barre des tâches).</summary>
        void PlaceNearTray()
        {
            var screen = Screen.FromPoint(Cursor.Position);
            Rectangle wa = screen.WorkingArea, b = screen.Bounds;
            int margin = (int)(12 * Dpi);
            int w = Math.Min(Width, wa.Width - 2 * margin), h = Math.Min(Height, wa.Height - 2 * margin);
            Size = new Size(w, h);
            bool taskbarLeft = wa.Left > b.Left, taskbarTop = wa.Top > b.Top;
            Location = new Point(
                taskbarLeft ? wa.Left + margin : wa.Right - w - margin,
                taskbarTop ? wa.Top + margin : wa.Bottom - h - margin);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // La croix cache la fenêtre : Tossy continue de recevoir. « Quitter » est dans le menu de l'icône.
            if (!quitting && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HidePopup();
                return;
            }
            base.OnFormClosing(e);
        }

        public void Shutdown()
        {
            quitting = true;
            SystemEvents.PowerModeChanged -= OnPowerModeChanged;
            if (Visible) HidePopup();
            Close();
        }

        // ================================================================ pages : configuration, hors ligne, appli

        public void ShowSetup(bool prefill)
        {
            if (core == null) return;
            page = Page.Setup;
            retryTimer.Stop();
            var value = prefill ? (Settings.Server ?? "").Replace("https://", "") : "";
            core.NavigateToString(Pages.Setup(value, canCancel: Settings.Server != null));
            ShowPopup();
        }

        void ShowOffline()
        {
            page = Page.Offline;
            core.NavigateToString(Pages.Offline(Settings.Server));
            retryTimer.Start();
        }

        async void LoadApp()
        {
            var server = Settings.Server;
            if (server == null) { ShowSetup(false); return; }
            retryTimer.Stop();
            if (appOrigin != server) await InstallBridge(server);
            page = Page.App;
            core.Navigate(server + "/");
        }

        async Task RetryAsync()
        {
            if (Settings.Server != null && await IsTossyServer(Settings.Server)) LoadApp();
        }

        void OnPowerModeChanged(object sender, PowerModeChangedEventArgs e)
        {
            // Au réveil du PC, si le serveur était injoignable, on réessaie tout de suite.
            if (e.Mode == PowerModes.Resume && page == Page.Offline) BeginInvoke(new Action(async () => await RetryAsync()));
        }

        static async Task<bool> IsTossyServer(string origin)
        {
            try
            {
                using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(8) })
                {
                    var r = await http.GetAsync(origin + "/api/health");
                    return r.IsSuccessStatusCode && (await r.Content.ReadAsStringAsync()).Contains("\"ok\":true");
                }
            }
            catch { return false; }
        }

        /// <summary>« tossy.example.com » → « https://tossy.example.com » (http:// gardé s'il est écrit).</summary>
        static string Normalize(string input)
        {
            var s = (input ?? "").Trim();
            if (s.Length == 0) return null;
            if (!s.Contains("://")) s = "https://" + s;
            return Uri.TryCreate(s, UriKind.Absolute, out var u) && (u.Scheme == "https" || u.Scheme == "http") && u.Host.Length > 0
                ? OriginOf(s) : null;
        }

        static string OriginOf(string url)
        {
            if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || (u.Scheme != "https" && u.Scheme != "http")) return null;
            return u.IsDefaultPort ? u.Scheme + "://" + u.Host.ToLowerInvariant() : u.Scheme + "://" + u.Host.ToLowerInvariant() + ":" + u.Port;
        }

        // ================================================================ pont avec la page (window.TossyDesktop)

        async Task InstallBridge(string server)
        {
            if (bridgeScriptId != null) core.RemoveScriptToExecuteOnDocumentCreated(bridgeScriptId);
            if (appOrigin != null) core.RemoveWebResourceRequestedFilter(appOrigin + SharePath + "*", CoreWebView2WebResourceContext.All);
            appOrigin = server;
            // Les demandes du service worker de la page passent aussi par ici.
            core.AddWebResourceRequestedFilter(server + SharePath + "*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            var init = json.Serialize(new Dictionary<string, object>
            {
                ["origin"] = server,
                ["name"] = Environment.MachineName,
                ["version"] = Paths.Version,
            });
            bridgeScriptId = await core.AddScriptToExecuteOnDocumentCreatedAsync(Pages.BridgeScript.Replace("__INIT__", init));
        }

        void Post(object message)
        {
            if (core != null && page == Page.App) core.PostWebMessageAsJson(json.Serialize(message));
        }

        public void PostState() => Post(new Dictionary<string, object>
        {
            ["type"] = "state",
            ["state"] = new Dictionary<string, object> { ["folder"] = Settings.Folder, ["autostart"] = Settings.Autostart },
        });

        void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> m;
            try { m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); } catch { return; }
            if (m == null || !(m.TryGetValue("type", out var t) && t is string type)) return;
            string Str(string k) => m.TryGetValue(k, out var v) ? v as string ?? "" : "";

            if (page == Page.Setup || page == Page.Offline)
            {
                // Écrans de l'appli elle-même (pas une page du serveur).
                if (OriginOf(e.Source) != null) return;
                switch (type)
                {
                    case "setup": CheckServer(Str("server")); break;
                    case "cancel": if (Settings.Server != null) LoadApp(); break;
                    case "retry": LoadApp(); break;
                    case "change-server": ShowSetup(prefill: true); break;
                    case "hide": HidePopup(); break;
                }
                return;
            }

            // Page du serveur choisi, et seulement elle.
            if (page != Page.App || OriginOf(e.Source) != appOrigin) return;
            switch (type)
            {
                case "hello":
                    PostState();
                    if (pendingShare != null) Post(new Dictionary<string, object> { ["type"] = "share", ["share"] = pendingShare });
                    break;
                case "share-taken": pendingShare = null; break;
                case "copy":
                    try { Clipboard.SetText(Str("text")); } catch { /* presse-papiers occupé */ }
                    break;
                case "notify":
                    if (!Visible || !ContainsFocus) tray.Notify(Str("title"), Str("body"), OnNotificationClick);
                    break;
                case "open": OpenSaved(Str("url")); break;
                case "open-folder": TrayApp.OpenFolder(); break;
                case "pick-folder": PickFolder(); break;
                case "autostart": tray.SetAutostart(m.TryGetValue("on", out var on) && on is bool b && b); break;
                case "change-server": ShowSetup(prefill: true); break;
                case "hide": HidePopup(); break;
            }
        }

        async void CheckServer(string input)
        {
            var origin = Normalize(input);
            if (origin == null || !await IsTossyServer(origin))
            {
                if (page == Page.Setup)
                    core.PostWebMessageAsJson(json.Serialize(new Dictionary<string, object>
                    {
                        ["type"] = "setup-error",
                        ["message"] = L.T("Ce n'est pas l'adresse d'un serveur Tossy, ou il est injoignable.",
                                          "This is not the address of a Tossy server, or it can't be reached."),
                    }));
                return;
            }
            Settings.Server = origin;
            LoadApp();
        }

        void OnNotificationClick()
        {
            // Juste après un fichier enregistré : l'Explorateur s'ouvre dessus. Sinon : la fenêtre de Tossy.
            if (lastSaved != null && (DateTime.Now - lastSavedAt).TotalMinutes < 5 && File.Exists(lastSaved))
                Process.Start(new ProcessStartInfo("explorer.exe", "/select,\"" + lastSaved + "\"") { UseShellExecute = true });
            else ShowPopup();
        }

        public void PickFolder()
        {
            var owner = Visible ? this : null;
            var dir = FolderPicker.Pick(owner, L.T("Dossier où arrivent les fichiers reçus", "Folder for received files"), Settings.Folder);
            if (dir == null) return;
            Settings.Folder = dir;
            PostState();
            tray.Notify(L.T("Dossier de réception", "Received files folder"), dir, TrayApp.OpenFolder);
        }

        // ================================================================ fichiers reçus : enregistrés dans le dossier

        void OnDownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            var op = e.DownloadOperation;
            var url = op.Uri;
            var name = SafeName(Path.GetFileName(e.ResultFilePath));
            string path;
            try
            {
                Directory.CreateDirectory(Settings.Folder);
                path = UniquePath(Settings.Folder, name);
            }
            catch (Exception)
            {
                e.Cancel = true;
                tray.Notify(L.T("Enregistrement impossible", "Could not save"), L.T("Dossier inaccessible : ", "Folder not available: ") + Settings.Folder, PickFolder);
                return;
            }
            e.ResultFilePath = path;
            e.Handled = true; // pas de fenêtre de téléchargement
            reserved.Add(path);
            saving[url] = path;
            op.StateChanged += (s, _) =>
            {
                if (op.State == CoreWebView2DownloadState.InProgress) return;
                reserved.Remove(path);
                saving.Remove(url);
                if (op.State == CoreWebView2DownloadState.Completed)
                {
                    saved[url] = op.ResultFilePath;
                    lastSaved = op.ResultFilePath;
                    lastSavedAt = DateTime.Now;
                    if (openWhenSaved.Remove(url)) OpenPath(op.ResultFilePath);
                }
                else
                {
                    openWhenSaved.Remove(url);
                    if (op.InterruptReason != CoreWebView2DownloadInterruptReason.UserCanceled)
                        tray.Notify(L.T("Enregistrement impossible", "Could not save"), name, null);
                }
            };
        }

        /// <summary>« Ouvrir » dans l'activité : ouvre le fichier enregistré avec l'appli de Windows qui convient.</summary>
        void OpenSaved(string url)
        {
            if (saved.TryGetValue(url, out var path) && File.Exists(path)) { OpenPath(path); return; }
            openWhenSaved.Add(url);
            if (!saving.ContainsKey(url)) Post(new Dictionary<string, object> { ["type"] = "open-missing", ["url"] = url });
        }

        void OpenPath(string path)
        {
            try { Process.Start(new ProcessStartInfo(path) { UseShellExecute = true }); }
            catch (Exception)
            {
                Process.Start(new ProcessStartInfo("explorer.exe", "/select,\"" + path + "\"") { UseShellExecute = true });
            }
        }

        string UniquePath(string dir, string name)
        {
            var baseName = Path.GetFileNameWithoutExtension(name);
            var ext = Path.GetExtension(name);
            var path = Path.Combine(dir, name);
            for (int i = 2; File.Exists(path) || reserved.Contains(path); i++)
                path = Path.Combine(dir, baseName + " (" + i + ")" + ext);
            return path;
        }

        static string SafeName(string name)
        {
            var invalid = Path.GetInvalidFileNameChars();
            var s = new string((name ?? "").Select(c => invalid.Contains(c) ? '_' : c).ToArray()).Trim().TrimStart('.');
            if (s.Length > 150) s = s.Substring(0, 150);
            return s.Length == 0 ? L.T("fichier", "file") : s;
        }

        // ================================================================ « Envoyer vers → Tossy »

        public void ShareFiles(string[] paths)
        {
            var files = new List<object>();
            bool skipped = false;
            foreach (var p in paths)
            {
                if (!File.Exists(p)) { skipped |= Directory.Exists(p); continue; }
                var id = Guid.NewGuid().ToString("N");
                shareFiles[id] = p;
                var name = Path.GetFileName(p);
                files.Add(new Dictionary<string, object>
                {
                    ["id"] = id, ["name"] = name, ["mime"] = MimeMapping.GetMimeMapping(name), ["size"] = new FileInfo(p).Length,
                });
            }
            if (skipped)
                tray.Notify("Tossy", L.T("Les dossiers ne peuvent pas être envoyés : choisis les fichiers qu'ils contiennent.",
                                         "Folders can't be sent: pick the files inside them instead."), null);
            if (files.Count == 0) return;
            pendingShare = new Dictionary<string, object> { ["files"] = files, ["text"] = "" };
            ShowPopup();
            Post(new Dictionary<string, object> { ["type"] = "share", ["share"] = pendingShare });
        }

        void OnWebResource(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            var uri = e.Request.Uri;
            if (appOrigin == null || !uri.StartsWith(appOrigin + SharePath, StringComparison.OrdinalIgnoreCase)) return;
            var id = Uri.UnescapeDataString(uri.Substring(appOrigin.Length + SharePath.Length).Split('?')[0]);
            if (shareFiles.TryGetValue(id, out var path) && File.Exists(path))
            {
                try
                {
                    var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16, FileOptions.SequentialScan);
                    e.Response = env.CreateWebResourceResponse(fs, 200, "OK",
                        "Content-Type: " + MimeMapping.GetMimeMapping(path) + "\r\nContent-Length: " + fs.Length + "\r\nCache-Control: no-store");
                    return;
                }
                catch (Exception) { /* fichier verrouillé : 404 */ }
            }
            e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store");
        }

        // ================================================================ navigation, fenêtres, menus

        void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            var uri = e.Uri ?? "";
            if (uri.StartsWith("data:") || uri.StartsWith("about:")) return;
            if (page == Page.App && OriginOf(uri) == appOrigin) return;
            // Tout autre site s'ouvre dans le navigateur de Windows.
            e.Cancel = true;
            if (OriginOf(uri) != null) OpenExternal(uri);
        }

        void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (page != Page.App || OriginOf(core.Source) != appOrigin) return;
            // Serveur éteint, ou proxy qui répond sans lui (502, 503…) : écran « injoignable », nouvel essai régulier.
            if ((!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) || e.HttpStatusCode >= 500)
                ShowOffline();
        }

        void OnNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            // Crafty a besoin d'une vraie fenêtre ouverte par la page (elles s'échangent le fichier).
            if (e.Name == "tossy-crafty") { TopMost = false; return; }
            e.Handled = true;
            if (OriginOf(e.Uri) != null) OpenExternal(e.Uri);
        }

        static void OpenExternal(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }

        void OnContextMenu(object sender, CoreWebView2ContextMenuRequestedEventArgs e)
        {
            // Pas de menu « Précédent / Actualiser / Inspecter » : seulement couper-copier-coller là où ça sert.
            var target = e.ContextMenuTarget;
            if (!target.IsEditable && !target.HasSelection) { e.Handled = true; return; }
            var keep = new HashSet<string> { "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "undo", "redo" };
            for (int i = e.MenuItems.Count - 1; i >= 0; i--)
            {
                var item = e.MenuItems[i];
                if (item.Kind != CoreWebView2ContextMenuItemKind.Separator && !keep.Contains(item.Name)) e.MenuItems.RemoveAt(i);
            }
        }
    }
}
