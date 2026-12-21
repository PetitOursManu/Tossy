using System.Net;

namespace Tossy
{
    /// <summary>Les écrans propres à l'appli (adresse du serveur, serveur injoignable) et le pont avec la page.</summary>
    static class Pages
    {
        /// <summary>
        /// Injecté dans chaque page avant ses scripts. N'agit que sur la page du serveur choisi :
        /// la page y trouve window.TossyDesktop (nom du PC, presse-papiers, notifications, dossier de réception…).
        /// </summary>
        public const string BridgeScript = @"(() => {
  const init = __INIT__;
  if (location.origin !== init.origin || window.TossyDesktop || !window.chrome || !chrome.webview) return;
  const wv = chrome.webview;
  const post = (m) => wv.postMessage(m);
  const state = { folder: '', autostart: true };
  let share = null;
  wv.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.type === 'state') { Object.assign(state, m.state || {}); window.tossyDesktopState && window.tossyDesktopState(); }
    else if (m.type === 'share') { share = m.share; window.tossyDesktopShare && window.tossyDesktopShare(); }
    else if (m.type === 'open-missing') window.tossyDesktopOpenMissing && window.tossyDesktopOpenMissing(m.url);
  });
  window.TossyDesktop = Object.freeze({
    deviceName: () => init.name,
    deviceKind: () => 'desktop',
    version: () => init.version,
    server: () => init.origin,
    folder: () => state.folder,
    autostart: () => state.autostart,
    takeShare: () => { const s = share; share = null; if (s) post({ type: 'share-taken' }); return s ? JSON.stringify(s) : null; },
    copy: (text) => post({ type: 'copy', text: String(text) }),
    notify: (title, body) => post({ type: 'notify', title: String(title), body: String(body || '') }),
    open: (url) => post({ type: 'open', url: new URL(url, location.href).href }),
    openFolder: () => post({ type: 'open-folder' }),
    pickFolder: () => post({ type: 'pick-folder' }),
    setAutostart: (on) => post({ type: 'autostart', on: !!on }),
    changeServer: () => post({ type: 'change-server' }),
    hide: () => post({ type: 'hide' }),
  });
  // Échap cache la fenêtre (sauf s'il y a une boîte de dialogue ouverte : Échap la ferme).
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) post({ type: 'hide' });
  });
  post({ type: 'hello' });
})();";

        const string Style = @"
:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { display: flex; align-items: center; justify-content: center; padding: 24px; background: #E10D67; color: #3A0620;
  font: 15px/1.45 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; -webkit-user-select: none; user-select: none; }
.card { width: 100%; max-width: 380px; background: #FFF4EA; border-radius: 26px; padding: 28px 26px 24px; box-shadow: 0 18px 0 -10px rgba(58,6,32,.28); }
img { display: block; width: 64px; height: 64px; border-radius: 16px; margin: 0 0 14px; }
h1 { margin: 0 0 6px; font: 800 24px/1.15 'Segoe UI Variable Display', 'Segoe UI', sans-serif; letter-spacing: -0.02em; }
p { margin: 0 0 16px; color: #8C5A71; }
input { width: 100%; padding: 13px 14px; border: 0; border-radius: 14px; background: #fff; color: #3A0620; font: inherit;
  box-shadow: inset 0 0 0 1px #EBCFDB; -webkit-user-select: text; user-select: text; }
input:focus { outline: none; box-shadow: inset 0 0 0 2px #E10D67; }
.row { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
button { flex: 1; border: 0; border-radius: 14px; padding: 12px 16px; font: 700 15px 'Segoe UI', sans-serif; cursor: pointer;
  background: #FBEAF1; color: #3A0620; transition: transform .08s ease, filter .15s ease; }
button:hover { filter: brightness(.97); }
button:active { transform: scale(.97); }
button.primary { background: #F26B00; color: #fff; }
button:disabled { opacity: .6; cursor: default; }
.error { color: #D1263A; font-size: 13px; font-weight: 600; margin: 10px 0 0; min-height: 1em; }
.error:empty { display: none; }
small { display: block; margin-top: 14px; color: #B08499; font-size: 12.5px; }
";

        static string H(string s) => WebUtility.HtmlEncode(s ?? "");
        static string Js(string s) => new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(s ?? "");

        public static string Setup(string value, bool canCancel) => @"<!doctype html><html lang='" + (L.Fr ? "fr" : "en") + @"'><head><meta charset='utf-8'>
<style>" + Style + @"</style></head><body>
<form class='card' id='f'>
  <img src='" + AppIcon.PngDataUri() + @"' alt=''>
  <h1>" + H(L.T("Ton serveur Tossy", "Your Tossy server")) + @"</h1>
  <p>" + H(L.T("L'adresse de ton Tossy, par exemple tossy.example.com.", "The address of your Tossy, for example tossy.example.com.")) + @"</p>
  <input id='server' value='" + H(value) + @"' placeholder='tossy.example.com' autocomplete='off' spellcheck='false' autofocus>
  <p class='error' id='err'></p>
  <div class='row'>
    " + (canCancel ? "<button type='button' id='cancel'>" + H(L.T("Annuler", "Cancel")) + "</button>" : "") + @"
    <button class='primary' id='go'>" + H(L.T("Continuer", "Continue")) + @"</button>
  </div>
  <small>" + H(L.T("Tossy reste dans la zone de notification, en bas à droite : clique sur son icône pour l'ouvrir.",
                   "Tossy stays in the notification area, bottom right: click its icon to open it.")) + @"</small>
</form>
<script>
const go = document.getElementById('go'), err = document.getElementById('err');
document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault();
  err.textContent = '';
  go.disabled = true; go.textContent = " + Js(L.T("Vérification…", "Checking…")) + @";
  chrome.webview.postMessage({ type: 'setup', server: document.getElementById('server').value });
});
chrome.webview.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'setup-error') { err.textContent = e.data.message; go.disabled = false; go.textContent = " + Js(L.T("Continuer", "Continue")) + @"; }
});
document.getElementById('cancel')?.addEventListener('click', () => chrome.webview.postMessage({ type: 'cancel' }));
addEventListener('keydown', (e) => { if (e.key === 'Escape') chrome.webview.postMessage({ type: 'hide' }); });
addEventListener('contextmenu', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
</script></body></html>";

        public static string Offline(string server) => @"<!doctype html><html lang='" + (L.Fr ? "fr" : "en") + @"'><head><meta charset='utf-8'>
<style>" + Style + @"</style></head><body>
<div class='card'>
  <img src='" + AppIcon.PngDataUri() + @"' alt=''>
  <h1>" + H(L.T("Serveur injoignable", "Server unreachable")) + @"</h1>
  <p>" + H(L.T("Tossy n'arrive pas à joindre " + (server ?? "").Replace("https://", "") + ". Il réessaie tout seul régulièrement.",
               "Tossy can't reach " + (server ?? "").Replace("https://", "") + ". It keeps trying on its own.")) + @"</p>
  <div class='row'>
    <button id='change'>" + H(L.T("Changer de serveur", "Change server")) + @"</button>
    <button class='primary' id='retry'>" + H(L.T("Réessayer", "Try again")) + @"</button>
  </div>
</div>
<script>
document.getElementById('retry').addEventListener('click', () => chrome.webview.postMessage({ type: 'retry' }));
document.getElementById('change').addEventListener('click', () => chrome.webview.postMessage({ type: 'change-server' }));
addEventListener('keydown', (e) => { if (e.key === 'Escape') chrome.webview.postMessage({ type: 'hide' }); });
addEventListener('contextmenu', (e) => e.preventDefault());
</script></body></html>";
    }
}
