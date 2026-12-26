package dev.jhalak.android

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** The last files opened. Only those that can be opened again are kept. */
object Recents {
    private const val MOST = 20

    private fun prefs(context: Context) = context.getSharedPreferences("recents", Context.MODE_PRIVATE)

    private fun read(context: Context): List<JSONObject> {
        val saved = JSONArray(prefs(context).getString("list", "[]"))
        return (0 until saved.length()).map(saved::getJSONObject)
    }

    /** [keep] says the system picker gave lasting permission for the address. */
    fun add(context: Context, doc: Doc, keep: Boolean = false) {
        val key = doc.file?.path ?: doc.uri.toString().takeIf { keep } ?: return
        val entry = JSONObject().put("key", key).put("name", doc.name).put("kind", doc.kind.id)
        val list = listOf(entry) + read(context).filter { it.getString("key") != key }
        prefs(context).edit().putString("list", JSONArray(list.take(MOST)).toString()).apply()
    }

    fun list(context: Context): JSONArray =
        JSONArray(read(context).filter { val key = it.getString("key"); key.startsWith("content:") || File(key).exists() })

    fun open(context: Context, key: String): Doc? =
        if (key.startsWith("content:")) Docs.fromUri(context, Uri.parse(key), null)?.takeIf { doc -> runCatching { doc.open(context).close() }.isSuccess }
        else File(key).takeIf { it.isFile || Comics.hasPages(it) }?.let(Docs::fromFile)

    fun clear(context: Context) = prefs(context).edit().clear().apply()
}
