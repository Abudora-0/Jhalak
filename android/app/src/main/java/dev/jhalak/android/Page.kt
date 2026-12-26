package dev.jhalak.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.webkit.MimeTypeMap
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer

/** Everything the page may load: its own files and the open document. */
object Page {
    private const val HOST = "appassets.androidplatform.net"
    const val URL = "https://$HOST/assets/web/index.html"

    fun loader(context: Context): WebViewAssetLoader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .addPathHandler("/doc/") { id -> Docs.get(id)?.let { document(context, it) } ?: missing() }
        .addPathHandler("/rel/") { path -> beside(context, path) ?: missing() }
        .build()

    fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun document(context: Context, doc: Doc): WebResourceResponse? = runCatching {
        val extension = Kind.extensionOf(doc.name)
        if (extension == "heic" || extension == "heif") response("image/jpeg", jpeg(doc.open(context)))
        else response(mimeOf(extension), doc.open(context))
    }.getOrNull()

    /** A picture a Markdown file links to, from its own folder or below. */
    private fun beside(context: Context, path: String): WebResourceResponse? {
        val folder = Docs.get(path.substringBefore('/'))?.file?.parentFile?.canonicalFile ?: return null
        val file = File(folder, path.substringAfter('/')).canonicalFile
        if (!file.path.startsWith(folder.path + File.separator) || Kind.of(file.name) != Kind.IMAGE) return null
        return document(context, Docs.fromFile(file))
    }

    private fun mimeOf(extension: String) =
        if (extension == "svg") "image/svg+xml"
        else MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"

    // Opened on its own, a document must not run anything
    private fun response(mime: String, data: InputStream) =
        WebResourceResponse(mime, null, 200, "OK", mapOf("Content-Security-Policy" to "sandbox", "Cache-Control" to "no-store"), data)

    /** WebView cannot show HEIC, Android can. */
    private fun jpeg(input: InputStream): InputStream {
        val source = ImageDecoder.createSource(ByteBuffer.wrap(input.use { it.readBytes() }))
        val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val largest = maxOf(info.size.width, info.size.height)
            if (largest > 4096) decoder.setTargetSampleSize((largest + 4095) / 4096)
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 92, out)
        bitmap.recycle()
        return ByteArrayInputStream(out.toByteArray())
    }
}
