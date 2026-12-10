package app.tossy

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Ce qui arrive par « Partager → Tossy ». La page web récupère la liste avec takeShare(),
 * puis le contenu de chaque fichier à l'adresse /__tossy_share/<id> (servie par l'appli).
 */
class ShareInbox {
    data class Item(val id: String, val uri: Uri, val name: String, val mime: String, val size: Long)

    private val items = ConcurrentHashMap<String, Item>()
    @Volatile private var pending: JSONObject? = null

    /** Lit un Intent de partage. Renvoie true s'il contenait quelque chose. */
    fun take(context: Context, intent: Intent?): Boolean {
        if (intent == null) return false
        val uris = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(intent.streamExtra())
            Intent.ACTION_SEND_MULTIPLE -> intent.streamListExtra()
            else -> return false
        }
        val text = (intent.getCharSequenceExtra(Intent.EXTRA_TEXT) ?: intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: "").toString().trim()

        val files = JSONArray()
        for (uri in uris) {
            val item = describe(context, uri, intent.type)
            items[item.id] = item
            files.put(JSONObject().put("id", item.id).put("name", item.name).put("mime", item.mime).put("size", item.size))
        }
        if (files.length() == 0 && text.isEmpty()) return false
        pending = JSONObject().put("files", files).put("text", text)
        return true
    }

    /** Le partage en attente (JSON), une seule fois. */
    fun takePending(): String? = synchronized(this) { pending?.toString().also { pending = null } }

    fun get(id: String): Item? = items[id]

    private fun describe(context: Context, uri: Uri, type: String?): Item {
        var name = uri.lastPathSegment?.substringAfterLast('/') ?: "fichier"
        var size = -1L
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 && !c.isNull(it) }?.let { name = c.getString(it) }
                    c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
                }
            }
        }
        val mime = context.contentResolver.getType(uri) ?: type?.takeUnless { it.contains('*') } ?: "application/octet-stream"
        return Item(UUID.randomUUID().toString(), uri, name, mime, size)
    }

    @Suppress("DEPRECATION")
    private fun Intent.streamExtra(): Uri? =
        if (Build.VERSION.SDK_INT >= 33) getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else getParcelableExtra(Intent.EXTRA_STREAM)

    @Suppress("DEPRECATION")
    private fun Intent.streamListExtra(): List<Uri> =
        (if (Build.VERSION.SDK_INT >= 33) getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else getParcelableArrayListExtra(Intent.EXTRA_STREAM)) ?: emptyList()
}
