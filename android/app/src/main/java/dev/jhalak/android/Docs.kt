package dev.jhalak.android

import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/** An open file. [file] is set when it has a real path this app can read. */
class Doc(
    val id: String,
    val uri: Uri,
    val name: String,
    val kind: Kind,
    val size: Long,
    val file: File?,
) {
    fun open(context: Context): InputStream =
        file?.inputStream() ?: context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException(name)

    fun json(): JSONObject = JSONObject()
        .put("id", id)
        .put("name", name)
        .put("kind", kind.id)
        .put("size", size)
        .put("path", file?.path ?: JSONObject.NULL)
}

object Docs {
    private val open = ConcurrentHashMap<String, Doc>()
    private val next = AtomicInteger()

    fun get(id: String) = open[id]

    private fun add(uri: Uri, name: String, kind: Kind, size: Long, file: File?): Doc {
        val doc = Doc(next.incrementAndGet().toString(), uri, name, kind, size, file)
        open[doc.id] = doc
        return doc
    }

    /** A folder of pictures opens as a comic. */
    fun fromFile(file: File): Doc {
        if (file.isDirectory) return add(Uri.fromFile(file), file.name, Kind.COMIC, 0, file)
        val kind = Kind.sniff(Kind.of(file.name), file.name) { file.inputStream() }
        return add(Uri.fromFile(file), file.name, kind, file.length(), file)
    }

    /** For what another app or the system picker handed over. */
    fun fromUri(context: Context, uri: Uri, mime: String?): Doc? {
        val file = realFile(context, uri)
        if (uri.scheme == "file") return file?.let(::fromFile)
        var name = file?.name ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        var size = file?.length() ?: -1L
        try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
                if (it.moveToFirst()) {
                    it.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { i -> i >= 0 }?.let { i -> it.getString(i)?.let { n -> name = n } }
                    it.getColumnIndex(OpenableColumns.SIZE).takeIf { i -> i >= 0 && !it.isNull(i) }?.let { i -> size = it.getLong(i) }
                }
            }
        } catch (_: Exception) {
            // Some providers cannot be asked. The address is all there is then.
        }
        val type = mime?.takeIf { it != "*/*" } ?: context.contentResolver.getType(uri)
        val kind = Kind.sniff(Kind.of(name, type), name) { context.contentResolver.openInputStream(uri) }
        // A path is only trusted when it names the same file the sender meant
        val same = file?.takeIf { it.name == name && (size < 0 || it.length() == size) }
        return add(uri, name, kind, size, same)
    }

    private fun realFile(context: Context, uri: Uri): File? {
        val path = try {
            when {
                uri.scheme == "file" -> uri.path
                uri.authority == "com.android.externalstorage.documents" -> {
                    val (volume, rest) = DocumentsContract.getDocumentId(uri).split(':', limit = 2)
                    val root = if (volume == "primary") Environment.getExternalStorageDirectory().path else "/storage/$volume"
                    "$root/$rest"
                }
                uri.authority == MediaStore.AUTHORITY -> dataColumn(context, uri)
                uri.authority?.startsWith("com.android.providers.") == true && DocumentsContract.isDocumentUri(context, uri) ->
                    MediaStore.getMediaUri(context, uri)?.let { dataColumn(context, it) }
                else -> null
            }
        } catch (_: Exception) {
            null
        } ?: return null
        val file = File(path).canonicalFile
        // Shared storage only: another app must not be able to point at this app's own files
        return file.takeIf { it.path.startsWith("/storage/") && it.isFile && it.canRead() }
    }

    private fun dataColumn(context: Context, uri: Uri): String? =
        context.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
}
