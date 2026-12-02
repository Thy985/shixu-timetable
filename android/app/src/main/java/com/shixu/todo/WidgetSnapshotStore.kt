package com.shixu.todo

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.File

/**
 * 桌面组件的数据源：Web 层算好的 7 天快照，落盘在应用私有目录。
 *
 * 为什么走文件：组件运行在独立进程，读不到 WebView 的 localStorage，
 * 也不能执行页面 JS。Web 层是唯一知道课表与任务状态的地方，
 * 由它经 ShixuWidgetNative 桥把快照推给这里，组件只读文件渲染。
 *
 * 写入做两件事：
 * 1. 校验（合法 JSON + version=1 + days 数组），坏数据一律拒绝，
 *    避免组件拿到半截内容后崩溃或显示乱码；
 * 2. 先写临时文件再 rename，避免组件在写入中途读到不完整文件。
 */
internal object WidgetSnapshotStore {

    private const val FILE_NAME = "widget-snapshot.json"
    private const val MAX_BYTES = 256 * 1024
    private const val TAG = "ShixuWidget"

    private val lock = Any()

    fun file(context: Context): File = File(context.filesDir, FILE_NAME)

    /** 由 JS 桥调用；返回是否接受这份快照（false 时组件保留旧数据）。 */
    fun write(context: Context, json: String?): Boolean {
        val payload = json ?: return false
        if (payload.length > MAX_BYTES) {
            Log.w(TAG, "snapshot rejected: ${payload.length} chars > $MAX_BYTES")
            return false
        }
        val root = try {
            JSONObject(payload)
        } catch (_: Exception) {
            Log.w(TAG, "snapshot rejected: malformed JSON")
            return false
        }
        if (root.optInt("version", 0) != 1 || root.optJSONArray("days") == null) {
            Log.w(TAG, "snapshot rejected: unexpected shape")
            return false
        }
        synchronized(lock) {
            return try {
                val tmp = File(context.filesDir, "$FILE_NAME.tmp")
                tmp.writeText(payload, Charsets.UTF_8)
                tmp.renameTo(file(context))
            } catch (exception: Exception) {
                Log.w(TAG, "snapshot write failed", exception)
                false
            }
        }
    }

    fun read(context: Context): String? {
        return try {
            val target = file(context)
            if (target.exists()) target.readText(Charsets.UTF_8) else null
        } catch (_: Exception) {
            null
        }
    }
}
