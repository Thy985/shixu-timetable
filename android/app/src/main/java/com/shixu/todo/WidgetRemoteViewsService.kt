package com.shixu.todo

import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.RemoteViewsService

/**
 * 组件列表的 RemoteViews 工厂：把快照里"今天"的课程与待办铺进 ListView。
 *
 * 用 ListView + RemoteViewsService 而不是静态塞几行：RemoteViews 没有
 * RecyclerView/动态循环，List 是组件里唯一能按数据条数展开的容器。
 * 数据量本身很小（一天通常 ≤ 10 条），不需要分页。
 */
class WidgetRemoteViewsService : RemoteViewsService() {

    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
        WidgetViewsFactory(applicationContext)

    private class WidgetViewsFactory(private val context: Context) : RemoteViewsFactory {

        private var rows: List<Row> = emptyList()

        override fun onCreate() = Unit

        /** 系统在 notifyAppWidgetViewDataChanged 时回调这里重读快照。 */
        override fun onDataSetChanged() {
            rows = loadRows(context)
        }

        override fun onDestroy() {
            rows = emptyList()
        }

        override fun getCount(): Int = rows.size

        override fun getViewAt(position: Int): RemoteViews? {
            val row = rows.getOrNull(position) ?: return null
            val views = RemoteViews(context.packageName, row.layoutId)
            views.setTextViewText(R.id.row_title, row.title)
            views.setTextViewText(R.id.row_subtitle, row.subtitle)
            views.setViewVisibility(R.id.row_subtitle, if (row.subtitle.isEmpty()) android.view.View.GONE else android.view.View.VISIBLE)
            views.setTextViewText(R.id.row_badge, row.badge)
            views.setViewVisibility(R.id.row_badge, if (row.badge.isEmpty()) android.view.View.GONE else android.view.View.VISIBLE)
            views.setViewVisibility(R.id.row_done, if (row.done) android.view.View.VISIBLE else android.view.View.GONE)
            // 已完成的条目降低对比度：与 App 内清单同一视觉语义，不靠"删掉"表达完成。
            if (row.done) views.setTextColor(R.id.row_title, context.getColor(R.color.widget_muted))
            // 配合 Provider 的 setPendingIntentTemplate：没有 fill-in intent 时行点击无响应。
            views.setOnClickFillInIntent(R.id.row_root, Intent())
            return views
        }

        override fun getLoadingView(): RemoteViews? = null

        override fun getViewTypeCount(): Int = 2

        override fun getItemId(position: Int): Long = position.toLong()

        override fun hasStableIds(): Boolean = false

        private fun loadRows(context: Context): List<Row> {
            val json = WidgetSnapshotStore.read(context) ?: return emptyList()
            val snapshot = ShixuWidgetProvider.parseSnapshot(json) ?: return emptyList()
            val today = ShixuWidgetProvider.findToday(snapshot) ?: return emptyList()
            val rows = mutableListOf<Row>()
            for (course in today.courses) {
                val subtitle = listOf(course.daypartLabel, course.periodLabel, course.timeLabel, course.locationLabel)
                    .filter { it.isNotBlank() }
                    .joinToString(" · ")
                rows += Row(
                    layoutId = R.layout.widget_row_course,
                    title = course.title,
                    subtitle = subtitle,
                    badge = "课",
                    done = course.done
                )
            }
            for (task in today.tasks) {
                rows += Row(
                    layoutId = R.layout.widget_row_task,
                    title = task.title,
                    subtitle = task.time,
                    badge = "",
                    done = task.done
                )
            }
            return rows
        }
    }

    private data class Row(
        val layoutId: Int,
        val title: String,
        val subtitle: String,
        val badge: String,
        val done: Boolean
    )
}
