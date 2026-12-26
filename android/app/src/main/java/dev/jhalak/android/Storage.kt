package dev.jhalak.android

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.text.Collator

/** The folder browser and safe writing. */
object Storage {
    private const val MOST_FOUND = 200
    private const val MOST_SHELVED = 3000

    private val shelves = mapOf(
        "comics" to listOf(Kind.COMIC),
        "documents" to listOf(Kind.PDF, Kind.WORD, Kind.DOC, Kind.SHEET, Kind.SLIDES, Kind.PPT),
        "pictures" to listOf(Kind.IMAGE),
        "videos" to listOf(Kind.VIDEO),
    )

    fun hasAccess(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager()
        else context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

    /** Phone storage first, then any memory card. */
    fun roots(context: Context): JSONArray {
        val main = Environment.getExternalStorageDirectory()
        val roots = JSONArray().put(JSONObject().put("name", "Phone storage").put("path", main.path))
        context.getExternalFilesDirs(null).filterNotNull().drop(1).forEach {
            val path = it.path.substringBefore("/Android/data/")
            if (path != main.path) roots.put(JSONObject().put("name", "Memory card").put("path", path))
        }
        return roots
    }

    private val byName = Collator.getInstance().apply { strength = Collator.SECONDARY }

    /** Folders, then files, hidden ones left out. Null when the folder cannot be read. */
    fun list(folder: File): JSONArray? {
        val files = folder.listFiles() ?: return null
        val order = Comparator<File> { a, b -> naturally(a.name, b.name) }
        val entries = JSONArray()
        files.filter { !it.name.startsWith(".") }
            .sortedWith(compareBy<File> { !it.isDirectory }.then(order))
            .forEach { entries.put(entry(it)) }
        return entries
    }

    private fun entry(file: File): JSONObject {
        val dir = file.isDirectory
        return JSONObject()
            .put("name", file.name)
            .put("path", file.path)
            .put("dir", dir)
            .put("size", if (dir) 0 else file.length())
            .put("modified", file.lastModified())
            .put("kind", if (dir) "folder" else Kind.of(file.name).id)
    }

    /** Names holding [text], in [folder] and below or anywhere, newest first. Asks Android's file index. */
    fun search(context: Context, text: String, folder: String?): JSONArray {
        fun literal(value: String) = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        var where = "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ? ESCAPE '\\'"
        val values = mutableListOf("%${literal(text)}%")
        if (folder != null) {
            where += " AND ${MediaStore.MediaColumns.DATA} LIKE ? ESCAPE '\\'"
            values.add("${literal(folder)}/%")
        }
        return query(context, where, values, MOST_FOUND)
    }

    /** Every file of one sort on the phone, newest first, for the library. */
    fun library(context: Context, shelf: String): JSONArray {
        val extensions = shelves[shelf].orEmpty().flatMap(Kind::extensionsOf)
        if (extensions.isEmpty()) return JSONArray()
        val where = extensions.joinToString(" OR ", "(", ")") { "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?" }
        return query(context, where, extensions.map { "%.$it" }, MOST_SHELVED)
    }

    private fun query(context: Context, where: String, values: List<String>, most: Int): JSONArray {
        val found = JSONArray()
        context.contentResolver.query(
            MediaStore.Files.getContentUri("external"),
            arrayOf(MediaStore.MediaColumns.DATA),
            where,
            values.toTypedArray(),
            "${MediaStore.MediaColumns.DATE_MODIFIED} DESC",
        )?.use {
            while (found.length() < most && it.moveToNext()) {
                val file = File(it.getString(0) ?: continue)
                if (file.isFile && !file.path.contains("/.")) found.put(entry(file))
            }
        }
        return found
    }

    /** "2" before "10", as file managers sort. */
    fun naturally(a: String, b: String): Int {
        var i = 0
        var j = 0
        while (i < a.length && j < b.length) {
            if (a[i].isDigit() && b[j].isDigit()) {
                val x = a.substring(i).takeWhile(Char::isDigit)
                val y = b.substring(j).takeWhile(Char::isDigit)
                val trimmedX = x.trimStart('0')
                val trimmedY = y.trimStart('0')
                val result = if (trimmedX.length != trimmedY.length) trimmedX.length - trimmedY.length else trimmedX.compareTo(trimmedY)
                if (result != 0) return result
                i += x.length
                j += y.length
            } else {
                val result = byName.compare(a[i].toString(), b[j].toString())
                if (result != 0) return result
                i++
                j++
            }
        }
        return (a.length - i) - (b.length - j)
    }

    /** Files of one kind beside [file], in the order the browser shows them: "name", "newest" or "size". */
    fun siblings(file: File, kind: Kind, sort: String = "name"): List<File> {
        val files = file.parentFile?.listFiles()
            ?.filter { it.isFile && !it.name.startsWith(".") && Kind.of(it.name) == kind }
            ?.sortedWith { a, b -> naturally(a.name, b.name) }
            ?: return listOf(file)
        return when (sort) {
            "newest" -> files.sortedByDescending { it.lastModified() }
            "size" -> files.sortedByDescending { it.length() }
            else -> files
        }
    }

    /** "notes copy.md", "notes copy 2.md", ... */
    fun copyName(file: File): File {
        val stem = file.name.substringBeforeLast('.').ifEmpty { file.name }
        val extension = file.name.removePrefix(stem)
        return generateSequence(1) { it + 1 }
            .map { File(file.parentFile, if (it == 1) "$stem copy$extension" else "$stem copy $it$extension") }
            .first { !it.exists() }
    }

    /** Writes beside the target first, so a failure never leaves half a file. */
    fun write(target: File, bytes: ByteArray) {
        val temp = File.createTempFile(".jhalak-", ".tmp", target.parentFile)
        try {
            temp.outputStream().use {
                it.write(bytes)
                it.fd.sync()
            }
            if (!temp.renameTo(target)) throw IOException("Could not replace ${target.name}")
        } finally {
            temp.delete()
        }
    }
}
