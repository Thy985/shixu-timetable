package com.shixu.todo

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 拾序桌面组件：今天要上的课 + 今天待办。
 *
 * 数据来源是 Web 层推来的 7 天快照（见 WidgetSnapshotStore）。
 * 组件不自己算课表——周次、单双周、课程任务完成状态都只在 Web 层有唯一口径，
 * 这里只做"取快照里今天那一天 → 摆到 RemoteViews 里"。
 *
 * 刷新时机：
 * - Web 层数据变化 / App 打开时推送快照 → [requestUpdate]；
 * - 系统按 updatePeriodMillis（30 分钟）唤醒 → onUpdate 重新取快照里今天那一天，
 *   跨过午夜后组件能自己翻到新的一天；
 * - 快照已过期（超过 7 天没打开 App）→ 显示"打开拾序更新"，不显示陈旧数据。
 */
class ShixuWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        appWidgetIds.forEach { id -> render(context, appWidgetManager, id) }
    }

    private fun render(context: Context, manager: AppWidgetManager, widgetId: Int) {
        val views = RemoteViews(context.packageName, R.layout.widget_shixu)
        val snapshot = readSnapshot(context)
        val today = snapshot?.let { findToday(it) }

        val header = when {
            snapshot == null -> "打开拾序，把课表放上桌面"
            today == null -> "打开拾序更新今日安排"
            else -> "今天 · ${today.weekdayLabel}"
        }
        views.setTextViewText(R.id.widget_title, header)
        views.setTextViewText(R.id.widget_meta, metaLine(snapshot, today))

        views.setEmptyView(R.id.widget_list, R.id.widget_empty)
        views.setRemoteAdapter(R.id.widget_list, Intent(context, WidgetRemoteViewsService::class.java))
        // ListView 的行由 RemoteViewsService 产出，行点击必须用模板 PendingIntent 才能生效，
        // 否则点某一节课毫无反应——用户直觉是"点进去看详情"。
        views.setOnClickPendingIntent(R.id.widget_root, openApp(context))
        views.setPendingIntentTemplate(R.id.widget_list, openApp(context))

        manager.updateAppWidget(widgetId, views)
        manager.notifyAppWidgetViewDataChanged(widgetId, R.id.widget_list)
    }

    private fun metaLine(snapshot: Snapshot?, day: SnapshotDay?): String {
        if (day == null) return ""
        val courseCount = day.courses.size
        val openTasks = day.tasks.count { !it.done }
        val parts = mutableListOf<String>()
        if (courseCount > 0) parts += "$courseCount 节课"
        if (openTasks > 0) parts += "$openTasks 项待办"
        if (parts.isEmpty()) return "今天没有安排"
        val week = snapshot?.termWeek ?: 0
        return if (week > 0) "第 $week 周 · ${parts.joinToString(" · ")}" else parts.joinToString(" · ")
    }

    private fun openApp(context: Context): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun readSnapshot(context: Context): Snapshot? = try {
        val json = WidgetSnapshotStore.read(context) ?: return null
        parseSnapshot(json)
    } catch (exception: Exception) {
        Log.w(TAG, "snapshot unreadable", exception)
        null
    }

    companion object {
        private const val TAG = "ShixuWidget"

        /** 让所有已放置的组件重新渲染（Web 层推送快照后调用）。没有放置组件时直接返回。 */
        fun requestUpdate(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, ShixuWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val provider = ShixuWidgetProvider()
            ids.forEach { id -> provider.render(context, manager, id) }
        }

        fun todayIso(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

        internal fun findToday(snapshot: Snapshot): SnapshotDay? =
            snapshot.days.firstOrNull { it.date == todayIso() }

        /** 快照是 Web 层产出的结构化 JSON；解析失败返回 null，由调用方显示引导文案。 */
        internal fun parseSnapshot(json: String): Snapshot? = try {
            val root = JSONObject(json)
            val daysJson = root.getJSONArray("days")
            val days = (0 until daysJson.length()).map { index ->
                val day = daysJson.getJSONObject(index)
                val coursesJson = day.optJSONArray("courses") ?: org.json.JSONArray()
                val tasksJson = day.optJSONArray("tasks") ?: org.json.JSONArray()
                val courses = (0 until coursesJson.length()).map { i ->
                    val course = coursesJson.getJSONObject(i)
                    SnapshotCourse(
                        title = course.optString("title", ""),
                        periodLabel = course.optString("periodLabel", ""),
                        daypartLabel = course.optString("daypartLabel", ""),
                        timeLabel = course.optString("timeLabel", ""),
                        locationLabel = course.optString("locationLabel", ""),
                        done = course.optBoolean("done", false)
                    )
                }
                val tasks = (0 until tasksJson.length()).map { i ->
                    val task = tasksJson.getJSONObject(i)
                    SnapshotTask(
                        title = task.optString("title", ""),
                        time = task.optString("time", ""),
                        done = task.optBoolean("done", false)
                    )
                }
                SnapshotDay(
                    date = day.optString("date", ""),
                    weekdayLabel = day.optString("weekdayLabel", ""),
                    courses = courses,
                    tasks = tasks
                )
            }
            Snapshot(days = days, termWeek = root.optInt("termWeek", 0))
        } catch (_: Exception) {
            null
        }
    }
}

internal data class Snapshot(val days: List<SnapshotDay>, val termWeek: Int)

internal data class SnapshotDay(
    val date: String,
    val weekdayLabel: String,
    val courses: List<SnapshotCourse>,
    val tasks: List<SnapshotTask>
)

internal data class SnapshotCourse(
    val title: String,
    val periodLabel: String,
    val daypartLabel: String,
    val timeLabel: String,
    val locationLabel: String,
    val done: Boolean
)

internal data class SnapshotTask(val title: String, val time: String, val done: Boolean)
