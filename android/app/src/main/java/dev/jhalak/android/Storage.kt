package dev.jhalak.android

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.text.Collator

/** The folder browser and safe writing. */
object Storage {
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
            .forEach {
                val dir = it.isDirectory
                entries.put(
                    JSONObject()
                        .put("name", it.name)
                        .put("path", it.path)
                        .put("dir", dir)
                        .put("size", if (dir) 0 else it.length())
                        .put("modified", it.lastModified())
                        .put("kind", if (dir) "folder" else Kind.of(it.name).id),
                )
            }
        return entries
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

    /** Files of one kind beside [file], in the order the browser shows them. */
    fun siblings(file: File, kind: Kind): List<File> =
        file.parentFile?.listFiles()
            ?.filter { it.isFile && !it.name.startsWith(".") && Kind.of(it.name) == kind }
            ?.sortedWith { a, b -> naturally(a.name, b.name) }
            ?: listOf(file)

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
