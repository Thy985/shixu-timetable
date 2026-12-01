package com.shixu.todo

import android.app.Service
import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/**
 * TaskBridge — 原生层 ↔ WebView JS 层的双向桥接（单例）。
 *
 * 设计原因：任务数据存在 WebView 的 localStorage 中（app.js 的 L2 层），
 * AppFunctions 在原生层运行。通过 evaluateJavascript 桥接，两侧共享同一份数据。
 *
 * 通信协议：
 * - 原生 → JS：evaluateJavascript 调用 window.ShixuAppFunctionBridge.<method>(args, callbackId)
 * - JS → 原生：ShixuAppFunctionNative.callback(callbackId, resultJson)
 * - 每个调用有唯一 callbackId，用 CompletableDeferred 挂起等待 JS 回调
 */
internal object TaskBridge {

    private const val CALLBACK_TIMEOUT_MS = 15_000L
    private var webView: WebView? = null
    private val pendingCallbacks = mutableMapOf<String, CompletableDeferred<String>>()
    private var callbackCounter = 0L

    /** 由 MainActivity 在 WebView 初始化后注入 */
    fun attachWebView(webView: WebView) {
        this.webView = webView
        webView.addJavascriptInterface(CallbackInterface(), "ShixuAppFunctionNative")
    }

    fun dispose() {
        webView = null
        pendingCallbacks.forEach { (_, deferred) ->
            deferred.complete("""{"success":false,"message":"Service 已销毁"}""")
        }
        pendingCallbacks.clear()
    }

    // ── 公开 API ───────────────────────────────────────────────

    suspend fun createTask(
        title: String,
        date: String?,
        time: String?,
        category: String?,
        priority: String?
    ): TaskResult = withContext(Dispatchers.Main) {
        callJs("createTask", buildCreateTaskArgs(title, date, time, category, priority))
            .toTaskResult()
    }

    suspend fun completeTask(query: String): TaskResult =
        withContext(Dispatchers.Main) {
            callJs("completeTask", jsonObject("query" to query)).toTaskResult()
        }

    suspend fun deleteTask(query: String): TaskResult =
        withContext(Dispatchers.Main) {
            callJs("deleteTask", jsonObject("query" to query)).toTaskResult()
        }

    suspend fun listTasks(date: String?, status: String?): List<TaskSummary> =
        withContext(Dispatchers.Main) {
            val args = jsonObject("date" to date, "status" to status)
            parseTaskList(callJs("listTasks", args))
        }

    suspend fun getTodaySummary(): TodaySummary = withContext(Dispatchers.Main) {
        parseTodaySummary(callJs("getTodaySummary", jsonObject()))
    }

    // ── 内部通信 ───────────────────────────────────────────────

    private suspend fun callJs(method: String, args: JSONObject): String {
        val wv = webView ?: return """{"success":false,"message":"WebView 未初始化"}"""
        val callbackId = "af${callbackCounter++}"
        val deferred = CompletableDeferred<String>()
        pendingCallbacks[callbackId] = deferred

        val argsJson = args.toString().replace("'", "\\'")
        val js = """
            (function() {
                var bridge = window.ShixuAppFunctionBridge;
                if (!bridge || typeof bridge.$method !== 'function') {
                    window.ShixuAppFunctionNative.callback('$callbackId',
                        '{"success":false,"message":"JS bridge 未就绪"}');
                    return;
                }
                try {
                    bridge.$method(JSON.parse('$argsJson'), '$callbackId');
                } catch(e) {
                    window.ShixuAppFunctionNative.callback('$callbackId',
                        '{"success":false,"message":"JS 调用异常: ' + e.message + '"}');
                }
            })();
        """.trimIndent()

        wv.evaluateJavascript(js, null)

        val result = withTimeoutOrNull(CALLBACK_TIMEOUT_MS) {
            deferred.await()
        } ?: """{"success":false,"message":"桥接超时"}"""

        pendingCallbacks.remove(callbackId)
        return result
    }

    /** JS 侧回调入口（由 JavascriptInterface 调用） */
    @JavascriptInterface
    fun onJsCallback(callbackId: String, resultJson: String) {
        val deferred = pendingCallbacks.remove(callbackId) ?: return
        deferred.complete(resultJson)
    }

    // ── 参数构建 ───────────────────────────────────────────────

    private fun buildCreateTaskArgs(
        title: String, date: String?, time: String?,
        category: String?, priority: String?
    ) = jsonObject(
        "title" to title, "date" to date, "time" to time,
        "category" to category, "priority" to priority
    )

    private fun jsonObject(vararg pairs: Pair<String, Any?>): JSONObject {
        val obj = JSONObject()
        pairs.forEach { (k, v) -> if (v != null) obj.put(k, v) }
        return obj
    }

    // ── 结果解析 ───────────────────────────────────────────────

    private fun String.toTaskResult(): TaskResult {
        return try {
            val obj = JSONObject(this)
            TaskResult(
                success = obj.optBoolean("success", false),
                message = obj.optString("message", ""),
                taskId = obj.optString("taskId", null),
                taskTitle = obj.optString("taskTitle", null)
            )
        } catch (_: Exception) {
            TaskResult(success = false, message = "解析结果失败")
        }
    }

    private fun parseTaskList(json: String): List<TaskSummary> {
        return try {
            val arr = JSONArray(json)
            (0 until arr.length()).map { i ->
                val obj = arr.getJSONObject(i)
                TaskSummary(
                    id = obj.optString("id", ""),
                    title = obj.optString("title", ""),
                    date = obj.optString("date", ""),
                    time = obj.optString("time", null),
                    category = obj.optString("category", "生活"),
                    priority = obj.optString("priority", "medium"),
                    done = obj.optBoolean("done", false)
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun parseTodaySummary(json: String): TodaySummary {
        return try {
            val obj = JSONObject(json)
            val tasksArr = JSONArray(obj.optString("tasks", "[]"))
            val tasks = (0 until tasksArr.length()).map { i ->
                val t = tasksArr.getJSONObject(i)
                TaskSummary(
                    id = t.optString("id", ""),
                    title = t.optString("title", ""),
                    date = t.optString("date", ""),
                    time = t.optString("time", null),
                    category = t.optString("category", "生活"),
                    priority = t.optString("priority", "medium"),
                    done = t.optBoolean("done", false)
                )
            }
            TodaySummary(
                total = obj.optInt("total", 0),
                completed = obj.optInt("completed", 0),
                pending = obj.optInt("pending", 0),
                completionRate = obj.optInt("completionRate", 0),
                tasks = tasks
            )
        } catch (_: Exception) {
            TodaySummary(0, 0, 0, 0, emptyList())
        }
    }

    /** JavascriptInterface — 暴露给 JS 调用的原生对象 */
    class CallbackInterface {
        @JavascriptInterface
        fun callback(callbackId: String, resultJson: String) {
            TaskBridge.onJsCallback(callbackId, resultJson)
        }
    }
}
