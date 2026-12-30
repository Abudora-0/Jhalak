package dev.jhalak.android

import android.app.Activity
import android.app.AlertDialog
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.widget.Toast
import androidx.annotation.RequiresApi
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Deleting a file, always after asking. From Android 11 it goes to the trash, where it stays for 30 days.
 * The question is a native one, so nothing on the page can answer it.
 */
object Trash {
    /** [removed] runs once the file is gone, with words to say so. [kept] runs when it stays. */
    fun ask(activity: Activity, file: File, removed: (String) -> Unit, kept: () -> Unit = {}) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return forGood(activity, file, "It cannot be got back.", removed, kept)
        confirm(activity, "Move to trash?", "${file.name}\n\nAndroid keeps it for 30 days, then deletes it.", "Move to trash", kept) {
            thread {
                val done = runCatching { trash(activity, file) }.getOrDefault(false)
                activity.runOnUiThread {
                    if (activity.isDestroyed) return@runOnUiThread
                    if (done) removed("Moved to trash")
                    else forGood(activity, file, "This file cannot go to the trash. Once deleted it cannot be got back.", removed, kept)
                }
            }
        }
    }

    private fun forGood(activity: Activity, file: File, warning: String, removed: (String) -> Unit, kept: () -> Unit) {
        confirm(activity, "Delete for good?", "${file.name}\n\n$warning", "Delete", kept) {
            if (file.delete()) {
                MediaScannerConnection.scanFile(activity, arrayOf(file.path), null, null)
                removed("Deleted")
            } else {
                Toast.makeText(activity, "${file.name} could not be deleted", Toast.LENGTH_LONG).show()
                kept()
            }
        }
    }

    private fun confirm(activity: Activity, title: String, message: String, yes: String, no: () -> Unit, action: () -> Unit) {
        var chosen = false
        AlertDialog.Builder(activity, R.style.Theme_Jhalak_Dialog)
            .setTitle(title)
            .setMessage(message)
            .setNegativeButton("Cancel", null)
            .setPositiveButton(yes) { _, _ ->
                chosen = true
                action()
            }
            .setOnDismissListener { if (!chosen) no() }
            .show()
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun trash(context: Context, file: File): Boolean {
        val entry = indexed(context, file) ?: return false
        context.contentResolver.update(entry, ContentValues().apply { put(MediaStore.MediaColumns.IS_TRASHED, 1) }, null, null)
        return !file.exists()
    }

    /** The file's entry in Android's index, which is what can be trashed. */
    private fun indexed(context: Context, file: File): Uri? {
        val files = MediaStore.Files.getContentUri("external")
        context.contentResolver.query(files, arrayOf(MediaStore.MediaColumns._ID), "${MediaStore.MediaColumns.DATA} = ?", arrayOf(file.path), null)?.use {
            if (it.moveToFirst()) return ContentUris.withAppendedId(files, it.getLong(0))
        }
        // Not indexed yet: have it read now
        val wait = CountDownLatch(1)
        var found: Uri? = null
        MediaScannerConnection.scanFile(context, arrayOf(file.path), null) { _, uri ->
            found = uri
            wait.countDown()
        }
        wait.await(5, TimeUnit.SECONDS)
        return found
    }
}
