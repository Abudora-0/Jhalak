package dev.jhalak.android

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** The window for everything but video: one WebView showing the bundled page. */
class MainActivity : ComponentActivity() {
    private lateinit var frame: FrameLayout
    private lateinit var web: WebView
    private var booted = false

    /** Text waiting for the place the system save dialog returns. */
    private var copy: ByteArray? = null

    private val picker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) picked(uri)
    }
    private val creator = registerForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { uri ->
        val bytes = copy
        copy = null
        val result = JSONObject()
        if (uri != null && bytes != null) {
            runCatching { contentResolver.openOutputStream(uri, "wt")!!.use { it.write(bytes) } }
                .onSuccess { result.put("saved", true) }
                .onFailure { result.put("error", it.message ?: "Could not save") }
        }
        call("jhalakSaved", result)
    }
    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        call("jhalakResume")
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        web = WebView(this)
        web.setBackgroundColor(Color.TRANSPARENT)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100 // documents keep their layout, pinch zooms
        }
        web.addJavascriptInterface(Bridge(), "Native")
        web.webViewClient = client()
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) Log.d("Jhalak", "${message.messageLevel()} ${message.message()}")
                return true
            }
        }

        frame = FrameLayout(this)
        frame.addView(web)
        setContentView(frame)
        bars(false)
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            val space = insets.getInsets(types)
            view.setPadding(space.left, space.top, space.right, space.bottom)
            WindowInsetsCompat.CONSUMED
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("window.jhalakBack ? window.jhalakBack() : false") { if (it != "true") finish() }
            }
        })
        web.loadUrl(Page.URL)
    }

    override fun onResume() {
        super.onResume()
        if (booted) call("jhalakResume")
    }

    override fun onDestroy() {
        frame.removeAllViews()
        web.destroy()
        super.onDestroy()
    }

    private fun client() = object : WebViewClient() {
        private val loader = Page.loader(applicationContext)

        // The page is offline: whatever the loader does not know does not exist
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
            loader.shouldInterceptRequest(request.url) ?: if (request.url.scheme == "data" || request.url.scheme == "blob") null else Page.missing()

        // Links in documents open in the browser, and only when tapped
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.hasGesture() && request.url.scheme in listOf("http", "https", "mailto")) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (_: ActivityNotFoundException) {
                    Toast.makeText(this@MainActivity, "No app can open this link", Toast.LENGTH_SHORT).show()
                }
            }
            return true
        }

        // A very large document can take the renderer down. The app stays up.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Toast.makeText(this@MainActivity, "This file is too large to show", Toast.LENGTH_LONG).show()
            finish()
            return true
        }
    }

    private fun call(function: String, argument: JSONObject? = null) {
        web.evaluateJavascript("window.$function && window.$function(${argument ?: ""})", null)
    }

    private fun bars(light: Boolean) {
        frame.setBackgroundColor(Color.parseColor(if (light) "#ffffff" else "#160d2a"))
        WindowCompat.getInsetsController(window, frame).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    private fun play(doc: Doc) {
        val intent = Intent(this, PlayerActivity::class.java)
        if (doc.file != null) intent.putExtra(PlayerActivity.PATH, doc.file.path)
        else intent.setData(doc.uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        startActivity(intent)
    }

    private fun picked(uri: Uri) {
        val kept = runCatching { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }.isSuccess
        Thread {
            val doc = Docs.fromUri(this, uri, null)
            runOnUiThread {
                when {
                    doc == null -> Toast.makeText(this, "That file cannot be read", Toast.LENGTH_SHORT).show()
                    doc.kind == Kind.VIDEO -> play(doc)
                    else -> {
                        Recents.add(this, doc, kept)
                        call("jhalakOpen", doc.json())
                    }
                }
            }
        }.start()
    }

    /** What the page can ask for. These run off the main thread. */
    private inner class Bridge {
        /** The file this window was opened with, if any. */
        @JavascriptInterface
        fun boot(): String {
            booted = true
            val result = JSONObject().put("access", Storage.hasAccess(this@MainActivity))
            val uri = intent.data.takeIf { intent.action == Intent.ACTION_VIEW } ?: return result.toString()
            val doc = runCatching { Docs.fromUri(this@MainActivity, uri, intent.type) }.getOrNull()
            when (doc?.kind) {
                null -> result.put("error", "This file cannot be read")
                Kind.VIDEO -> runOnUiThread { play(doc); finish() }
                else -> {
                    Recents.add(this@MainActivity, doc)
                    result.put("doc", doc.json())
                }
            }
            return result.toString()
        }

        @JavascriptInterface
        fun hasAccess() = Storage.hasAccess(this@MainActivity)

        @JavascriptInterface
        fun requestAccess() = runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")))
            } else {
                permissions.launch(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE))
            }
        }

        @JavascriptInterface
        fun roots(): String = Storage.roots(this@MainActivity).toString()

        /** "null" when the folder cannot be read. */
        @JavascriptInterface
        fun list(path: String): String = Storage.list(File(path))?.toString() ?: "null"

        @JavascriptInterface
        fun recents(): String = Recents.list(this@MainActivity).toString()

        @JavascriptInterface
        fun clearRecents() = Recents.clear(this@MainActivity)

        /** "null" when there is nothing for the page to show, as for a video. */
        @JavascriptInterface
        fun openPath(path: String): String =
            shown(File(path).takeIf { it.canRead() && (it.isFile || Comics.hasPages(it)) }?.let(Docs::fromFile))

        @JavascriptInterface
        fun openRecent(key: String): String = shown(Recents.open(this@MainActivity, key))

        private fun shown(doc: Doc?): String {
            if (doc == null) return JSONObject().put("error", "That file is no longer there").toString()
            if (doc.kind == Kind.VIDEO) {
                runOnUiThread { play(doc) }
                return "null"
            }
            Recents.add(this@MainActivity, doc, doc.file == null)
            return doc.json().toString()
        }

        @JavascriptInterface
        fun pick() = runOnUiThread { picker.launch(arrayOf("*/*")) }

        /** By name, below [folder], or everywhere when it is empty. */
        @JavascriptInterface
        fun search(text: String, folder: String): String =
            Storage.search(this@MainActivity, text, folder.ifEmpty { null }).toString()

        @JavascriptInterface
        fun share(id: String) = runOnUiThread { Docs.get(id)?.let { share(this@MainActivity, it) } }

        /** Every file of one sort, for the library. */
        @JavascriptInterface
        fun library(shelf: String): String = Storage.library(this@MainActivity, shelf).toString()

        /** Page sizes of an open comic, and the chapters either side of it. */
        @JavascriptInterface
        fun comic(id: String): String = runCatching {
            val doc = Docs.get(id)!!
            val result = JSONObject()
                .put("pages", Comics.sizes(Comics.pages(this@MainActivity, doc)))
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
        }.getOrElse { JSONObject().put("error", it.message ?: "This comic cannot be opened") }.toString()

        /** While a comic is read the screen stays on and the system bars are away. */
        @JavascriptInterface
        fun reading(active: Boolean) = runOnUiThread {
            if (active) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            WindowCompat.getInsetsController(window, frame).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (active) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
            }
        }

        /** Pictures of the same folder, for swiping. */
        @JavascriptInterface
        fun siblings(id: String, sort: String): String {
            val doc = Docs.get(id)
            val files = doc?.file?.let { Storage.siblings(it, doc.kind, sort) }
            val result = JSONObject()
            val docs = JSONArray()
            if (files == null) {
                doc?.let { docs.put(it.json()) }
                return result.put("docs", docs).put("index", 0).toString()
            }
            files.forEach { docs.put(if (it == doc.file) doc.json() else Docs.fromFile(it).json()) }
            return result.put("docs", docs).put("index", files.indexOf(doc.file).coerceAtLeast(0)).toString()
        }

        /** Saves edited text over the file, or as a copy beside it. */
        @JavascriptInterface
        fun save(id: String, text: String, overwrite: Boolean): String {
            val doc = Docs.get(id) ?: return JSONObject().put("error", "The file is no longer open").toString()
            val bytes = text.toByteArray(Charsets.UTF_8)
            val file = doc.file
            // Without a real path there is nothing to replace safely: only a copy, where the user says
            if (file == null || !Storage.hasAccess(this@MainActivity)) {
                if (overwrite) return JSONObject().put("error", "This file can only be saved as a copy").toString()
                copy = bytes
                runOnUiThread { creator.launch(doc.name) }
                return JSONObject().put("pending", true).toString()
            }
            return runCatching {
                val target = if (overwrite) file else Storage.copyName(file)
                Storage.write(target, bytes)
                JSONObject().put("saved", true).put("doc", Docs.fromFile(target).json())
            }.getOrElse { JSONObject().put("error", it.message ?: "Could not save") }.toString()
        }

        @JavascriptInterface
        fun setBars(light: Boolean) = runOnUiThread { bars(light) }

        @JavascriptInterface
        fun close() = runOnUiThread { finish() }
    }
}
