package dev.jhalak.android

import java.io.InputStream

/** What a file is shown as. The page uses the lower case name. */
enum class Kind {
    PDF, WORD, DOC, SHEET, SLIDES, PPT, MARKDOWN, TEXT, IMAGE, VIDEO, COMIC, OTHER;

    val id get() = name.lowercase()

    companion object {
        private val byExtension: Map<String, Kind> = buildMap {
            fun add(kind: Kind, extensions: String) = extensions.split(' ').forEach { put(it, kind) }
            add(PDF, "pdf")
            add(COMIC, "cbz cbr")
            add(WORD, "docx docm dotx dotm")
            add(DOC, "doc dot")
            add(SHEET, "xlsx xls xlsm xlsb xltx xltm ods csv tsv")
            add(SLIDES, "pptx pptm ppsx potx")
            add(PPT, "ppt pps pot")
            add(MARKDOWN, "md markdown mdown mkd")
            add(IMAGE, "jpg jpeg jfif png gif webp avif bmp ico svg heic heif")
            add(VIDEO, "mp4 mkv webm mov avi m4v 3gp flv ts mts m2ts mpg mpeg ogv")
            add(
                TEXT,
                "txt log json jsonc json5 xml yaml yml toml ini cfg conf properties env " +
                    "js mjs cjs jsx tsx svelte vue html htm xhtml css scss sass less " +
                    "java kt kts gradle c h cpp cc cxx hpp hh cs go rs swift m mm dart " +
                    "py pyw rb php pl pm lua r jl scala clj ex exs erl hs ml fs " +
                    "sh bash zsh fish ps1 psm1 bat cmd sql graphql proto " +
                    "dockerfile makefile cmake mk diff patch tex rtf srt vtt ass nsh nsi lock " +
                    "gitignore gitattributes editorconfig npmrc htaccess asm s v vhd sol nim zig",
            )
        }

        fun extensionsOf(kind: Kind) = byExtension.filterValues { it == kind }.keys

        fun extensionOf(name: String) = name.substringAfterLast('.', "").lowercase()

        /** By name, then by the type the sender named. [OTHER] may still turn out to be text. */
        fun of(name: String, mime: String? = null): Kind {
            byExtension[extensionOf(name)]?.let { return it }
            // Names such as Makefile, Dockerfile or LICENSE
            if ('.' !in name) byExtension[name.lowercase()]?.let { return it }
            return when {
                mime == null -> OTHER
                mime == "application/pdf" -> PDF
                mime.contains("comicbook") || mime == "application/x-cbz" || mime == "application/x-cbr" -> COMIC
                mime.startsWith("video/") -> VIDEO
                mime.startsWith("image/") -> IMAGE
                mime == "text/markdown" || mime == "text/x-markdown" -> MARKDOWN
                mime == "text/csv" || mime.contains("spreadsheet") || mime.contains("ms-excel") -> SHEET
                mime.contains("wordprocessingml") -> WORD
                mime == "application/msword" -> DOC
                mime.contains("presentationml") -> SLIDES
                mime.contains("ms-powerpoint") -> PPT
                mime.startsWith("text/") || mime == "application/json" || mime == "application/xml" -> TEXT
                else -> OTHER
            }
        }

        /** Settles the cases a name cannot: TypeScript or transport stream, and unknown types. */
        fun sniff(kind: Kind, name: String, open: () -> InputStream?): Kind {
            val ts = extensionOf(name) == "ts"
            if (kind != OTHER && !ts) return kind
            val head = ByteArray(4096)
            val length = try {
                open()?.use { input ->
                    var filled = 0
                    while (filled < head.size) {
                        val read = input.read(head, filled, head.size - filled)
                        if (read < 0) break
                        filled += read
                    }
                    filled
                } ?: 0
            } catch (_: Exception) {
                return kind
            }
            if (ts) return if (length > 188 && head[0] == 0x47.toByte() && head[188] == 0x47.toByte()) VIDEO else TEXT
            val utf16 = length >= 2 && ((head[0] == 0xFF.toByte() && head[1] == 0xFE.toByte()) || (head[0] == 0xFE.toByte() && head[1] == 0xFF.toByte()))
            return if (utf16 || (0 until length).none { head[it] == 0.toByte() }) TEXT else OTHER
        }
    }
}
