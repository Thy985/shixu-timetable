package com.shixu.todo

import android.app.Activity
import android.os.Bundle
import android.view.View
import android.view.inputmethod.EditorInfo
import android.net.http.SslError
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.Toast

/**
 * 课表导入页：内嵌 WebView 加载教务系统，用户手动登录后打开课表页，点「提取课表」，
 * 当前页面 HTML 经 [CourseImportResultHolder] 交给主 WebView 解析成清单任务。
 *
 * 安全：教务系统是外部不可信页面，此 WebView 不注册任何 JavascriptInterface，
 * 不允许 file:// 访问，避免把原生桥接暴露给第三方页面。
 */
class CourseImportActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var urlInput: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_course_import)
        // targetSdk 36 强制 edge-to-edge：让根布局自己吃掉状态栏/导航栏/输入法内边距。
        window.setDecorFitsSystemWindows(false)
        val root = findViewById<android.view.ViewGroup>(android.R.id.content)
        root.setOnApplyWindowInsetsListener { view, insets ->
            val bars = insets.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout())
            val ime = insets.getInsets(android.view.WindowInsets.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            insets
        }
        webView = findViewById(R.id.course_web_view)
        urlInput = findViewById(R.id.course_url_input)
        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            blockNetworkLoads = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(false)
            setBuiltInZoomControls(false)
        }
        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
                val url = request?.url?.toString() ?: "unknown"
                val desc = error?.description?.toString() ?: "unknown"
                val code = error?.errorCode
                android.util.Log.println(android.util.Log.ERROR, "ShixuDebug", "CourseImport: onReceivedError url=$url desc=$desc code=$code")
            }
            override fun onReceivedSslError(view: WebView?, handler: SslErrorHandler?, error: SslError?) {
                super.onReceivedSslError(view, handler, error)
                android.util.Log.println(android.util.Log.ERROR, "ShixuDebug", "CourseImport: onReceivedSslError error=${error?.url} primary=${error?.primaryError}")
                handler?.cancel()
            }
        }
        findViewById<Button>(R.id.course_open_button).setOnClickListener { openUrl() }
        urlInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO) { openUrl(); true } else false
        }
        findViewById<Button>(R.id.course_extract_button).setOnClickListener { extractHtml() }
    }

    private fun openUrl() {
        val raw = urlInput.text.toString().trim()
        if (raw.isEmpty()) { toast("请输入教务系统网址"); return }
        val normalized = if (raw.startsWith("http://") || raw.startsWith("https://")) raw else "https://$raw"
        android.util.Log.println(android.util.Log.INFO, "ShixuDebug", "CourseImport: openUrl=$normalized")
        webView.loadUrl(normalized)
    }

    private fun extractHtml() {
        android.util.Log.println(android.util.Log.INFO, "ShixuDebug", "CourseImport: extractHtml invoked")
        webView.evaluateJavascript("(function(){return document.documentElement.outerHTML})()") { result ->
            val html = unwrap(result)
            android.util.Log.println(
                android.util.Log.INFO, "ShixuDebug",
                "CourseImport: extracted htmlLength=${html.length} head=${html.take(120).replace('\n', ' ')}"
            )
            if (html.isBlank()) {
                toast("页面还没有内容，先登录并打开课表页")
                return@evaluateJavascript
            }
            // 调试：落盘 HTML 供本地分析真实教务系统结构（内部目录，run-as 可读）。
            // 页面含学号/姓名/CSRF token，只在可调试包落盘，release 不写用户数据。
            if ((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
                runCatching {
                    val dir = getDir("debug", 0)
                    java.io.File(dir, "page.html").writeText(html)
                    android.util.Log.println(android.util.Log.INFO, "ShixuDebug",
                        "CourseImport: html dumped to ${java.io.File(dir, "page.html").absolutePath}")
                }
            }
            CourseImportResultHolder.set(html)
            toast("已提取课表，回到清单页自动导入")
            finish()
        }
    }

    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

    /** evaluateJavascript 的回调结果是 JSON 字符串字面量（含转义），包进数组再解析还原。 */
    private fun unwrap(quoted: String?): String {
        if (quoted.isNullOrBlank()) return ""
        return try { org.json.JSONArray("[$quoted]").getString(0) } catch (_: Exception) { quoted }
    }
}

/** 课表 HTML 跨 Activity 传递：进程内静态、单次消费。 */
object CourseImportResultHolder {
    @Volatile
    private var pending: String? = null

    @JvmStatic
    fun set(html: String) {
        pending = html
    }

    @JvmStatic
    fun consume(): String? {
        val value = pending
        pending = null
        return value
    }
}
