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
import java.nio.file.Files
import java.nio.file.attribute.BasicFileAttributes
import java.text.Collator

/** The folder browser and safe writing. */
object Storage {
    private const val MOST_FOUND = 200
    private const val MOST_FOLDERS = 50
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
        // Each file is read once: phone storage answers slowly, and a camera folder holds thousands
        val entries = files.filter { !it.name.startsWith(".") }
            .mapNotNull { file -> attributes(file)?.let { file to it } }
            .sortedWith { (a, x), (b, y) ->
                if (x.isDirectory != y.isDirectory) { if (x.isDirectory) -1 else 1 } else naturally(a.name, b.name)
            }
        return JSONArray(entries.map { (file, info) -> entry(file, info.isDirectory, info.size(), info.lastModifiedTime().toMillis()) })
    }

    private fun attributes(file: File): BasicFileAttributes? =
        runCatching { Files.readAttributes(file.toPath(), BasicFileAttributes::class.java) }.getOrNull()

    private fun entry(file: File, dir: Boolean, size: Long, modified: Long): JSONObject =
        JSONObject()
            .put("name", file.name)
            .put("path", file.path)
            .put("dir", dir)
            .put("size", if (dir) 0 else size)
            .put("modified", modified)
            .put("kind", if (dir) "folder" else Kind.of(file.name).id)

    /** Folders, then files, with [text] in the name, in [folder] and below or anywhere. Asks Android's file index. */
    fun search(context: Context, text: String, folder: String?): JSONArray {
        val tops = roots(context).let { all -> List(all.length()) { all.getJSONObject(it).getString("path") } }
        val top = folder ?: ""
        val folders = LinkedHashSet<String>()
        val files = mutableListOf<JSONObject>()

        fun literal(value: String) = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        var where = "${MediaStore.MediaColumns.DATA} LIKE ? ESCAPE '\\'"
        val values = mutableListOf("%${literal(text)}%")
        if (folder != null) {
            where += " AND ${MediaStore.MediaColumns.DATA} LIKE ? ESCAPE '\\'"
            values.add("${literal(folder)}/%")
        }

        // A folder is found through anything in it, so the whole path is matched and then each part of it
        rows(context, where, values) { row ->
            if (row.file.path.contains("/.")) return@rows true
            val below = tops.plus(top).filter { row.file.path.startsWith("$it/") }.maxOfOrNull { it.length } ?: return@rows true
            var parent = row.file.parentFile
            while (parent != null && parent.path.length > below) {
                if (parent.name.contains(text, ignoreCase = true)) folders.add(parent.path)
                parent = parent.parentFile
            }
            if (row.file.name.contains(text, ignoreCase = true)) {
                if (row.mime == null && row.file.isDirectory) folders.add(row.file.path)
                else if (files.size < MOST_FOUND && row.file.isFile) files.add(row.entry())
            }
            files.size < MOST_FOUND || folders.size < MOST_FOLDERS
        }

        val found = folders.map(::File).filter { it.isDirectory }.take(MOST_FOLDERS)
            .sortedWith { a, b -> naturally(a.name, b.name) }
            .map { entry(it, true, 0, it.lastModified()) }
        return JSONArray(found + files)
    }

    /** Every file of one sort on the phone, newest first, for the library. */
    fun library(context: Context, shelf: String): JSONArray {
        val extensions = shelves[shelf].orEmpty().flatMap(Kind::extensionsOf)
        if (extensions.isEmpty()) return JSONArray()
        val where = extensions.joinToString(" OR ", "(", ")") { "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?" }
        val found = JSONArray()
        // The index already knows sizes and dates, so thousands of files are listed without reading any
        rows(context, where, extensions.map { "%.$it" }) { row ->
            // Only a folder is without a type
            val folder = row.mime == null && row.file.isDirectory
            if (!folder && !row.file.path.contains("/.")) found.put(row.entry())
            found.length() < MOST_SHELVED
        }
        return found
    }

    private class Row(val file: File, val size: Long, val modified: Long, val mime: String?)

    private fun Row.entry() = entry(file, false, size, modified)

    /** Matching rows of the file index, newest first, until [take] has enough. */
    private fun rows(context: Context, where: String, values: List<String>, take: (Row) -> Boolean) {
        val columns = arrayOf(
            MediaStore.MediaColumns.DATA,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED,
            MediaStore.MediaColumns.MIME_TYPE,
        )
        context.contentResolver.query(
            MediaStore.Files.getContentUri("external"),
            columns,
            where,
            values.toTypedArray(),
            "${MediaStore.MediaColumns.DATE_MODIFIED} DESC",
        )?.use {
            while (it.moveToNext()) {
                val path = it.getString(0) ?: continue
                if (!take(Row(File(path), it.getLong(1), it.getLong(2) * 1000, it.getString(3)))) break
            }
        }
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
                val result = if (a[i] == b[j]) 0 else byName.compare(a[i].toString(), b[j].toString())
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
            ?.filter { !it.name.startsWith(".") && Kind.of(it.name) == kind }
            ?.mapNotNull { found -> attributes(found)?.takeIf { it.isRegularFile }?.let { found to it } }
            ?.sortedWith { a, b -> naturally(a.first.name, b.first.name) }
            ?: return listOf(file)
        val sorted = when (sort) {
            "newest" -> files.sortedByDescending { it.second.lastModifiedTime().toMillis() }
            "size" -> files.sortedByDescending { it.second.size() }
            else -> files
        }
        return sorted.map { it.first }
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
