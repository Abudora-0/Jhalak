package dev.jhalak.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONArray
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.zip.ZipFile

/** The pictures of a comic in reading order, from a CBZ or from a folder of images. */
class Pages(val names: List<String>, private val zip: ZipFile?, private val read: (String) -> InputStream) {
    fun open(index: Int) = read(names[index])
    fun close() {
        zip?.close()
    }
}

object Comics {
    private const val MOST_OPEN = 3
    private val order = Comparator<String> { a, b -> Storage.naturally(a, b) }

    // The chapter being read and its neighbours stay open
    private val opened = object : LinkedHashMap<String, Pages>(8, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Pages>): Boolean {
            if (size <= MOST_OPEN) return false
            eldest.value.close()
            return true
        }
    }

    @Synchronized
    fun pages(context: Context, doc: Doc): Pages = opened.getOrPut(doc.id) {
        val file = doc.file
        when {
            file == null -> zip(copy(context, doc))
            file.isDirectory -> folder(file)
            else -> zip(file)
        }
    }

    private fun isPage(name: String): Boolean {
        val last = name.substringAfterLast('/')
        return !name.startsWith("__MACOSX/") && !last.startsWith(".") && Kind.of(last) == Kind.IMAGE
    }

    fun hasPages(folder: File) = folder.list()?.any(::isPage) == true

    private fun folder(folder: File): Pages {
        val names = folder.list()?.filter(::isPage)?.sortedWith(order).orEmpty()
        if (names.isEmpty()) throw IOException("There are no pictures in this folder.")
        return Pages(names, null) { File(folder, it).inputStream() }
    }

    private fun zip(file: File): Pages {
        val zip = try {
            ZipFile(file)
        } catch (_: IOException) {
            val rar = file.inputStream().use { it.read() == 'R'.code && it.read() == 'a'.code && it.read() == 'r'.code }
            throw IOException(if (rar) "This comic is a RAR archive (CBR). Jhalak reads CBZ." else "This comic is damaged or is not a CBZ file.")
        }
        val names = zip.entries().asSequence().filter { !it.isDirectory && isPage(it.name) }.map { it.name }.sortedWith(order).toList()
        if (names.isEmpty()) {
            zip.close()
            throw IOException("There are no pictures in this comic.")
        }
        return Pages(names, zip) { zip.getInputStream(zip.getEntry(it)) }
    }

    /** A zip needs a real file, so one handed over by another app is copied to the cache. */
    private fun copy(context: Context, doc: Doc): File {
        val folder = File(context.cacheDir, "comics")
        folder.deleteRecursively()
        folder.mkdirs()
        val file = File(folder, "${doc.id}.cbz")
        doc.open(context).use { input -> file.outputStream().use(input::copyTo) }
        return file
    }

    private fun bounds(pages: Pages, index: Int) = BitmapFactory.Options().apply {
        inJustDecodeBounds = true
        runCatching { pages.open(index).use { BitmapFactory.decodeStream(it, null, this) } }
    }

    /** Width and height of every page, so the reader can lay them out before loading any. */
    fun sizes(pages: Pages): JSONArray {
        val sizes = JSONArray()
        pages.names.indices.forEach {
            val page = bounds(pages, it)
            sizes.put(JSONArray().put(page.outWidth).put(page.outHeight))
        }
        return sizes
    }

    /** The top of the first page, for lists. */
    fun cover(file: File): Bitmap {
        val pages = if (file.isDirectory) folder(file) else zip(file)
        try {
            val options = BitmapFactory.Options()
            options.inSampleSize = Integer.highestOneBit((bounds(pages, 0).outWidth / 360).coerceAtLeast(1))
            val page = pages.open(0).use { BitmapFactory.decodeStream(it, null, options) } ?: throw IOException("No cover")
            return Bitmap.createBitmap(page, 0, 0, page.width, minOf(page.height, page.width * 3 / 2))
        } finally {
            pages.close()
        }
    }

    /** The comics read before and after this one: its neighbours in the folder. */
    fun chapters(file: File): List<File> =
        if (!file.isDirectory) Storage.siblings(file, Kind.COMIC)
        else file.parentFile?.listFiles()
            ?.filter { it.isDirectory && !it.name.startsWith(".") && hasPages(it) }
            ?.sortedWith { a, b -> Storage.naturally(a.name, b.name) }
            .orEmpty()
}
