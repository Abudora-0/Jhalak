package dev.jhalak.android

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider

/** Hands the open file to another app. */
fun share(context: Context, doc: Doc) {
    val uri = doc.file?.let { FileProvider.getUriForFile(context, "${context.packageName}.files", it) } ?: doc.uri
    val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(Kind.extensionOf(doc.name)) ?: "*/*"
    val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)
    send.clipData = ClipData.newRawUri(doc.name, uri)
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    context.startActivity(Intent.createChooser(send, doc.name))
}
