package app.tossy

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * Pont entre la page web de Tossy et Android, visible dans la page sous le nom `TossyAndroid`.
 * Chaque appel vérifie que la page affichée est bien celle du serveur choisi.
 */
class Bridge(private val activity: MainActivity) {

    private class OpenFile(val uri: Uri, val out: OutputStream)
    private val files = ConcurrentHashMap<String, OpenFile>()
    private val notifIds = AtomicInteger(1)

    private fun allowed() = activity.pageIsTrusted()

    // ---------------------------------------------------------------- identité de l'appareil

    @JavascriptInterface
    fun deviceName(): String {
        val custom = runCatching { Settings.Global.getString(activity.contentResolver, Settings.Global.DEVICE_NAME) }.getOrNull()
        if (!custom.isNullOrBlank()) return custom.take(40)
        val brand = Build.MANUFACTURER.replaceFirstChar { it.uppercase() }
        val model = Build.MODEL
        return (if (model.startsWith(brand, ignoreCase = true)) model else "$brand $model").take(40)
    }

    @JavascriptInterface
    fun deviceKind(): String = if (activity.resources.configuration.smallestScreenWidthDp >= 600) "tablet" else "phone"

    @JavascriptInterface
    fun version(): String = activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: ""

    // ---------------------------------------------------------------- serveur

    @JavascriptInterface
    fun server(): String = if (allowed()) activity.serverOrigin.orEmpty() else ""

    @JavascriptInterface
    fun changeServer() {
        if (allowed()) activity.runOnUiThread { activity.showSetup(prefill = true) }
    }

    /** Après une connexion : écrit tout de suite le cookie de session sur le disque. */
    @JavascriptInterface
    fun sessionChanged() {
        CookieManager.getInstance().flush()
    }

    // ---------------------------------------------------------------- partages reçus

    @JavascriptInterface
    fun takeShare(): String? = if (allowed()) activity.shares.takePending() else null

    // ---------------------------------------------------------------- presse-papiers

    @JavascriptInterface
    fun copy(text: String) {
        if (!allowed()) return
        activity.runOnUiThread {
            val cm = activity.getSystemService(ClipboardManager::class.java)
            cm.setPrimaryClip(ClipData.newPlainText("Tossy", text))
        }
    }

    // ---------------------------------------------------------------- notifications

    @JavascriptInterface
    fun notifState(): String = when {
        NotificationManagerCompat.from(activity).areNotificationsEnabled() -> "granted"
        Build.VERSION.SDK_INT >= 33 && activity.prefs.getBoolean("notifAsked", false) -> "denied"
        else -> "default"
    }

    @JavascriptInterface
    fun requestNotifications() {
        if (allowed()) activity.runOnUiThread { activity.askNotifications() }
    }

    /** Affichée seulement quand l'appli n'est pas à l'écran. */
    @JavascriptInterface
    fun notify(title: String, body: String) {
        if (!allowed() || activity.isInForeground) return
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = activity.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, activity.getString(R.string.channel_received), NotificationManager.IMPORTANCE_DEFAULT),
        )
        val open = PendingIntent.getActivity(
            activity, 0,
            Intent(activity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(activity, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tossy)
            .setColor(0xFFF23D5C.toInt())
            .setContentTitle(title.take(120))
            .setContentText(body.take(300))
            .setStyle(NotificationCompat.BigTextStyle().bigText(body.take(300)))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        nm.notify(notifIds.getAndIncrement(), n)
    }

    // ---------------------------------------------------------------- enregistrement des fichiers reçus

    /** Fichier présent dans la page (reçu en direct) : la page l'envoie par morceaux en base64. */
    @JavascriptInterface
    fun beginFile(name: String, mime: String): String {
        if (!allowed()) return ""
        return runCatching {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, safeName(name))
                put(MediaStore.Downloads.MIME_TYPE, mime.ifBlank { "application/octet-stream" })
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Tossy")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = activity.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)!!
            val out = activity.contentResolver.openOutputStream(uri)!!
            UUID.randomUUID().toString().also { files[it] = OpenFile(uri, out) }
        }.getOrDefault("")
    }

    @JavascriptInterface
    fun writeChunk(id: String, base64: String): Boolean {
        val f = files[id] ?: return false
        return runCatching { f.out.write(Base64.decode(base64, Base64.DEFAULT)); true }.getOrElse { abort(id); false }
    }

    @JavascriptInterface
    fun endFile(id: String, open: Boolean): Boolean {
        val f = files.remove(id) ?: return false
        return runCatching {
            f.out.close()
            activity.contentResolver.update(f.uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            activity.runOnUiThread {
                if (open) openFile(f.uri) else Toast.makeText(activity, R.string.saved, Toast.LENGTH_SHORT).show()
            }
            true
        }.getOrElse {
            abort(id, f)
            false
        }
    }

    @JavascriptInterface
    fun abortFile(id: String) = abort(id)

    private fun abort(id: String, known: OpenFile? = null) {
        val f = known ?: files.remove(id) ?: return
        runCatching { f.out.close() }
        runCatching { activity.contentResolver.delete(f.uri, null, null) }
        activity.runOnUiThread { Toast.makeText(activity, R.string.save_failed, Toast.LENGTH_SHORT).show() }
    }

    /** Fichier resté sur le serveur (relais) : téléchargé par l'appli avec la session, sans passer par la page. */
    @JavascriptInterface
    fun downloadUrl(url: String, name: String, mime: String) {
        if (!allowed() || !activity.isServerUrl(url)) return
        val cookie = CookieManager.getInstance().getCookie(url)
        thread(name = "tossy-download") {
            var uri: Uri? = null
            val ok = runCatching {
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 15000
                c.readTimeout = 60000
                if (cookie != null) c.setRequestProperty("Cookie", cookie)
                try {
                    check(c.responseCode == 200) { "HTTP ${c.responseCode}" }
                    val type = mime.ifBlank { c.contentType?.substringBefore(';') ?: "application/octet-stream" }
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, safeName(name))
                        put(MediaStore.Downloads.MIME_TYPE, type)
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Tossy")
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    uri = activity.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)!!
                    c.inputStream.use { input -> activity.contentResolver.openOutputStream(uri!!)!!.use { input.copyTo(it, 256 * 1024) } }
                    activity.contentResolver.update(uri!!, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
                } finally {
                    c.disconnect()
                }
            }.isSuccess
            if (!ok) uri?.let { u -> runCatching { activity.contentResolver.delete(u, null, null) } }
            activity.runOnUiThread {
                Toast.makeText(activity, if (ok) R.string.saved else R.string.save_failed, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun openFile(uri: Uri) {
        val type = activity.contentResolver.getType(uri)
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { activity.startActivity(Intent.createChooser(view, null)) }
            .onFailure { Toast.makeText(activity, R.string.no_app_to_open, Toast.LENGTH_SHORT).show() }
    }

    private fun safeName(name: String): String =
        name.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().trimStart('.').take(150).ifBlank { "fichier" }

    companion object {
        const val CHANNEL = "received"
    }
}
