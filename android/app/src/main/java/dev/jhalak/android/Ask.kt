package dev.jhalak.android

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * The questions that take a moment: folders, the library, searching, comics. The page fetches them,
 * so it keeps drawing and answering touches meanwhile. Nothing here changes a file.
 */
object Ask {
    fun answer(context: Context, url: Uri): WebResourceResponse? {
        val question = url.path?.takeIf { url.host == Page.HOST && it.startsWith("/ask/") }?.removePrefix("/ask/") ?: return null
        fun given(name: String) = url.getQueryParameter(name).orEmpty()
        val reply: () -> Any = when (question) {
            "list" -> ({ Storage.list(File(given("path"))) ?: JSONObject.NULL })
            "search" -> ({ Storage.search(context, given("text"), given("folder").ifEmpty { null }) })
            "library" -> ({ Storage.library(context, given("shelf")) })
            "comic" -> ({ comic(context, given("id")) })
            "siblings" -> ({ siblings(given("id"), given("sort")) })
            else -> return Page.missing()
        }
        // Made when read, off the thread that answers requests
        return Page.response("application/json", Page.later { reply().toString().byteInputStream() })
    }

    /** Page sizes of an open comic, and the chapters either side of it. */
    private fun comic(context: Context, id: String): JSONObject = runCatching {
        val doc = Docs.get(id)!!
        val result = JSONObject()
            .put("pages", Comics.sizes(Comics.pages(context, doc)))
            .put("folder", doc.file?.isDirectory == true)
        doc.file?.let { file ->
            val chapters = Comics.chapters(file)
            val at = chapters.indexOf(file)
            fun put(key: String, chapter: File?) = chapter?.let { result.put(key, JSONObject().put("name", it.name).put("path", it.path)) }
            if (at >= 0) {
                put("previous", chapters.getOrNull(at - 1))
                put("next", chapters.getOrNull(at + 1))
            }
        }
        result
    }.getOrElse { JSONObject().put("error", it.message ?: "This comic cannot be opened") }

    /** Pictures of the same folder, for swiping. */
    private fun siblings(id: String, sort: String): JSONObject {
        val doc = Docs.get(id)
        val files = doc?.file?.let { Storage.siblings(it, doc.kind, sort) }
        val docs = JSONArray()
        if (files == null) {
            doc?.let { docs.put(it.json()) }
            return JSONObject().put("docs", docs).put("index", 0)
        }
        files.forEach { docs.put(if (it == doc.file) doc.json() else Docs.fromFile(it).json()) }
        return JSONObject().put("docs", docs).put("index", files.indexOf(doc.file).coerceAtLeast(0))
    }
}
