package app.tossy

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.LayerDrawable
import android.view.Gravity
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.lifecycle.Lifecycle
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * L'appli Tossy : l'interface est celle du serveur Tossy (la même que dans le navigateur),
 * affichée dans une WebView ; l'appli ajoute ce qu'un site ne peut pas faire seul
 * (menu « Partager », enregistrement dans Téléchargements, notifications).
 */
class MainActivity : ComponentActivity() {

    lateinit var prefs: SharedPreferences
    val shares = ShareInbox()
    private lateinit var bridge: Bridge

    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    /** Fenêtre ouverte par la page (window.open), ex. Crafty pour y ouvrir un fichier reçu. */
    private var popup: WebView? = null
    private lateinit var setup: View
    private lateinit var offline: View
    private lateinit var serverInput: EditText
    private lateinit var setupError: TextView
    private lateinit var setupGo: Button

    /** Origine du serveur choisi, ex. https://tossy.example.com */
    val serverOrigin: String? get() = prefs.getString(KEY_SERVER, null)

    /** Origine de la page affichée (mise à jour à chaque navigation, lue depuis le pont JavaScript). */
    @Volatile private var pageOrigin: String? = null

    val isInForeground: Boolean get() = lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val pickFiles = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        fileCallback?.onReceiveValue(uris.toTypedArray())
        fileCallback = null
    }
    private val notifPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        web.evaluateJavascript("window.tossyAndroidNotif && tossyAndroidNotif()", null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Barre d'état sur le framboise de l'en-tête : icônes claires, en clair comme en sombre.
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        prefs = getSharedPreferences("tossy", MODE_PRIVATE)
        bridge = Bridge(this)

        root = findViewById(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            // Derrière la barre d'état, le framboise de l'en-tête de Tossy ; ailleurs, le fond de l'appli.
            v.background = LayerDrawable(arrayOf(ColorDrawable(getColor(R.color.bg)), ColorDrawable(getColor(R.color.status_bg)))).apply {
                setLayerGravity(1, Gravity.TOP or Gravity.FILL_HORIZONTAL)
                setLayerHeight(1, bars.top)
            }
            WindowInsetsCompat.CONSUMED
        }

        web = findViewById(R.id.web)
        web.overScrollMode = View.OVER_SCROLL_NEVER // pas d'effet d'étirement en haut ou en bas
        web.defaultFocusHighlightEnabled = false // pas de cadre de focus d'Android autour de la page
        setup = findViewById(R.id.setup)
        offline = findViewById(R.id.offline)
        serverInput = findViewById(R.id.serverInput)
        setupError = findViewById(R.id.setupError)
        setupGo = findViewById(R.id.setupGo)

        setupGo.setOnClickListener { checkServer() }
        serverInput.setOnEditorActionListener { _, action, _ -> (action == EditorInfo.IME_ACTION_GO).also { if (it) checkServer() } }
        findViewById<Button>(R.id.retry).setOnClickListener { loadApp() }
        findViewById<Button>(R.id.changeServer).setOnClickListener { showSetup(prefill = true) }
        onBackPressedDispatcher.addCallback(this) { onBack() }

        setupWebView()
        if (savedInstanceState == null) shares.take(this, intent)
        if (serverOrigin == null) showSetup(prefill = false) else loadApp()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (shares.take(this, intent) && web.isVisible) {
            web.evaluateJavascript("window.tossyAndroidShare && tossyAndroidShare()", null)
        }
    }

    override fun onStart() {
        super.onStart()
        web.onResume()
    }

    override fun onStop() {
        // La page passe en « cachée » (elle envoie alors des notifications) mais le JavaScript
        // continue : la connexion au serveur reste ouverte tant qu'Android le permet.
        web.onPause()
        CookieManager.getInstance().flush()
        super.onStop()
    }

    // ---------------------------------------------------------------- WebView

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        CookieManager.getInstance().setAcceptCookie(true)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportZoom(false)
            builtInZoomControls = false
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = true
            userAgentString = "$userAgentString TossyAndroid/${bridge.version()}"
            // window.open (au toucher seulement) : ouvert dans une fenêtre de l'appli, voir onCreateWindow.
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
        }
        web.addJavascriptInterface(bridge, "TossyAndroid")

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (isServerUrl(url.toString())) return false
                // Liens vers d'autres sites (ex. un lien reçu) : ouverts dans le navigateur.
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                pageOrigin = originOf(url)
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
                pageOrigin = originOf(url)
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                interceptShare(request)

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showOffline()
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame && response.statusCode >= 500) showOffline()
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return runCatching { pickFiles.launch(arrayOf("*/*")); true }.getOrElse { fileCallback = null; false }
            }

            override fun onPermissionRequest(request: PermissionRequest) = request.deny()

            override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
                if (!isUserGesture || !pageIsTrusted()) return false
                val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
                transport.webView = openPopup()
                resultMsg.sendToTarget()
                return true
            }
        }

        // Fichiers reçus par lien direct (relais) : si la page déclenche un téléchargement classique.
        web.setDownloadListener { url, _, contentDisposition, mime, _ ->
            if (url.startsWith("http")) {
                bridge.downloadUrl(url, android.webkit.URLUtil.guessFileName(url, contentDisposition, mime), mime ?: "")
            }
        }

        // Le service worker de la page fait aussi des requêtes : même interception pour lui.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) {
            ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(object : ServiceWorkerClientCompat() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = interceptShare(request)
            })
        }
    }

    /** Sert le contenu d'un fichier partagé à la page : /__tossy_share/<id> */
    private fun interceptShare(request: WebResourceRequest): WebResourceResponse? {
        val url = request.url
        val path = url.path ?: return null
        if (!path.startsWith(SHARE_PATH) || !isServerUrl(url.toString())) return null
        val item = shares.get(path.removePrefix(SHARE_PATH))
        val stream = item?.let { runCatching { contentResolver.openInputStream(it.uri) }.getOrNull() }
            ?: return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))
        return WebResourceResponse(item.mime, null, 200, "OK", mapOf("Cache-Control" to "no-store"), stream)
    }

    /**
     * Fenêtre secondaire par-dessus Tossy (même stockage de cookies que l'appli) : sert à Crafty, qui reçoit
     * le fichier par postMessage depuis la page qui l'a ouverte. Elle n'a pas accès au pont TossyAndroid.
     */
    @SuppressLint("SetJavaScriptEnabled")
    private fun openPopup(): WebView {
        closePopup()
        val w = WebView(this)
        w.overScrollMode = View.OVER_SCROLL_NEVER
        with(w.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
        }
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme
                if (scheme == "http" || scheme == "https") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onCloseWindow(window: WebView) = closePopup()
            override fun onPermissionRequest(request: PermissionRequest) = request.deny()
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return runCatching { pickFiles.launch(arrayOf("*/*")); true }.getOrElse { fileCallback = null; false }
            }
        }
        w.setBackgroundColor(getColor(R.color.bg))
        root.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        popup = w
        return w
    }

    private fun closePopup() {
        val w = popup ?: return
        popup = null
        root.removeView(w)
        w.stopLoading()
        w.destroy()
    }

    fun pageIsTrusted(): Boolean {
        val server = serverOrigin ?: return false
        return pageOrigin == server
    }

    fun isServerUrl(url: String): Boolean {
        val server = serverOrigin ?: return false
        return originOf(url) == server
    }

    private fun loadApp() {
        val server = serverOrigin ?: return showSetup(prefill = false)
        hideKeyboard()
        setup.isVisible = false
        offline.isVisible = false
        web.isVisible = true
        web.loadUrl("$server/")
    }

    private fun showOffline() {
        web.isVisible = false
        setup.isVisible = false
        offline.isVisible = true
    }

    fun showSetup(prefill: Boolean) {
        web.isVisible = false
        offline.isVisible = false
        setup.isVisible = true
        setupError.isVisible = false
        setupGo.isEnabled = true
        setupGo.setText(R.string.setup_go)
        if (prefill) serverOrigin?.let { serverInput.setText(it.removePrefix("https://")) }
    }

    private fun onBack() {
        popup?.let { if (it.canGoBack()) it.goBack() else closePopup(); return }
        when {
            setup.isVisible && serverOrigin != null -> loadApp()
            web.isVisible -> web.evaluateJavascript(CLOSE_DIALOG_JS) { closed ->
                if (closed != "true") moveTaskToBack(true)
            }
            else -> moveTaskToBack(true)
        }
    }

    // ---------------------------------------------------------------- adresse du serveur

    private fun checkServer() {
        val origin = normalize(serverInput.text.toString())
        if (origin == null) {
            setupError.setText(R.string.setup_bad)
            setupError.isVisible = true
            return
        }
        setupError.isVisible = false
        setupGo.isEnabled = false
        setupGo.setText(R.string.setup_checking)
        thread {
            val ok = runCatching {
                val c = URL("$origin/api/health").openConnection() as HttpURLConnection
                c.connectTimeout = 8000
                c.readTimeout = 8000
                try {
                    c.responseCode == 200 && c.inputStream.bufferedReader().use { it.readText() }.contains("\"ok\":true")
                } finally {
                    c.disconnect()
                }
            }.getOrDefault(false)
            runOnUiThread {
                setupGo.isEnabled = true
                setupGo.setText(R.string.setup_go)
                if (ok) {
                    if (origin != serverOrigin) {
                        prefs.edit().putString(KEY_SERVER, origin).apply()
                        web.clearHistory()
                    }
                    loadApp()
                } else {
                    setupError.setText(R.string.setup_bad)
                    setupError.isVisible = true
                }
            }
        }
    }

    fun askNotifications() {
        prefs.edit().putBoolean("notifAsked", true).apply()
        if (Build.VERSION.SDK_INT >= 33) notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        else web.evaluateJavascript("window.tossyAndroidNotif && tossyAndroidNotif()", null)
    }

    private fun hideKeyboard() {
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(serverInput.windowToken, 0)
    }

    companion object {
        private const val KEY_SERVER = "server"
        private const val SHARE_PATH = "/__tossy_share/"
        private const val CLOSE_DIALOG_JS =
            "(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return true}return false})()"

        /** « tossy.example.com » → « https://tossy.example.com » (http:// gardé s'il est écrit). */
        fun normalize(input: String): String? {
            var s = input.trim()
            if (s.isEmpty()) return null
            if (!s.contains("://")) s = "https://$s"
            val uri = runCatching { Uri.parse(s) }.getOrNull() ?: return null
            if (uri.scheme != "https" && uri.scheme != "http") return null
            if (uri.host.isNullOrBlank()) return null
            return originOf(s)
        }

        fun originOf(url: String): String? {
            val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return null
            val scheme = uri.scheme?.lowercase() ?: return null
            val host = uri.host?.lowercase() ?: return null
            val port = uri.port
            val defaultPort = (scheme == "https" && port == 443) || (scheme == "http" && port == 80)
            return if (port == -1 || defaultPort) "$scheme://$host" else "$scheme://$host:$port"
        }
    }
}
