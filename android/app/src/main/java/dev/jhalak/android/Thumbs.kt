package dev.jhalak.android

import android.content.Context
import android.graphics.Bitmap
import android.media.ThumbnailUtils
import android.util.Size
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

/** Small pictures for the folder grid, kept in the cache folder. */
object Thumbs {
    private val size = Size(384, 384)

    fun of(context: Context, file: File): File {
        val name = UUID.nameUUIDFromBytes("${file.path}:${file.lastModified()}:${file.length()}".toByteArray())
        val cached = File(context.cacheDir, "thumbs/$name.jpg")
        if (cached.isFile) return cached

        val kind = if (file.isDirectory) Kind.COMIC else Kind.of(file.name)
        val bitmap = when (kind) {
            Kind.COMIC -> Comics.cover(file)
            Kind.VIDEO -> ThumbnailUtils.createVideoThumbnail(file, size, null)
            else -> ThumbnailUtils.createImageThumbnail(file, size, null)
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 82, out)
        bitmap.recycle()
        cached.parentFile!!.mkdirs()
        Storage.write(cached, out.toByteArray())
        return cached
    }
}
