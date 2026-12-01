package com.shixu.todo

import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.annotation.RequiresApi
import androidx.appfunctions.AppFunctionDeclaration
import androidx.appfunctions.AppFunctionSerializable
import androidx.appfunctions.AppFunctionService
import androidx.appfunctions.AppFunctionServiceEntryPoint
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * 拾序 AppFunctions 抽象基类 — 暴露任务操作给 Android 系统级 AI。
 *
 * 架构说明：
 * - @AppFunctionServiceEntryPoint 注解让 KSP 编译器扫描 @AppFunctionDeclaration 方法并生成 XML schema
 * - 每个注解方法暴露一个工具给 Gemini 等系统 AI
 * - 实际执行通过 TaskBridge 桥接到 WebView 内的 JS 任务引擎（localStorage 数据）
 * - 数据不离开设备，不经过任何云端
 */
@RequiresApi(Build.VERSION_CODES.SIXTEEN)
@AppFunctionServiceEntryPoint(
    serviceName = "com.shixu.todo.TaskAppFunctionService",
    appFunctionXmlFileName = "task_app_function_service"
)
abstract class BaseTaskAppFunctionService : AppFunctionService() {

    /**
     * 创建一个新任务。
     *
     * @param title 任务标题（必填，最多 120 字符）
     * @param date 目标日期，格式 YYYY-MM-DD；为空则默认今天
     * @param time 目标时间，格式 HH:mm；为空则无时间
     * @param category 分类：工作 / 生活 / 学习；为空则默认"生活"
     * @param priority 优先级：high / medium / low；为空则默认"medium"
     * @return 创建结果，包含成功状态和任务信息
     */
    @AppFunctionDeclaration(
        description = "创建一个新任务，可设置标题、日期、时间、分类和优先级。",
        isDescribedByKDoc = true
    )
    suspend fun createTask(
        title: String,
        date: String? = null,
        time: String? = null,
        category: String? = null,
        priority: String? = null
    ): TaskResult = TaskBridge.createTask(title, date, time, category, priority)

    /**
     * 按标题关键词完成任务。
     *
     * @param query 任务标题关键词（至少 2 个字符）
     * @return 完成结果，包含被完成的任务信息
     */
    @AppFunctionDeclaration(
        description = "按标题关键词完成（标记为已完成）匹配的任务。",
        isDescribedByKDoc = true
    )
    suspend fun completeTask(query: String): TaskResult = TaskBridge.completeTask(query)

    /**
     * 按标题关键词删除任务。
     *
     * @param query 任务标题关键词（至少 2 个字符）
     * @return 删除结果，包含被删除的任务信息
     */
    @AppFunctionDeclaration(
        description = "按标题关键词删除匹配的任务。",
        isDescribedByKDoc = true
    )
    suspend fun deleteTask(query: String): TaskResult = TaskBridge.deleteTask(query)

    /**
     * 列出任务清单。
     *
     * @param date 筛选特定日期（YYYY-MM-DD）；为空则列出全部
     * @param status 筛选状态：pending / completed / all；默认 all
     * @return 任务列表，按日期和时间排序
     */
    @AppFunctionDeclaration(
        description = "列出任务清单，可按日期和状态筛选。",
        isDescribedByKDoc = true
    )
    suspend fun listTasks(
        date: String? = null,
        status: String? = "all"
    ): List<TaskSummary> = TaskBridge.listTasks(date, status)

    /**
     * 获取今天的任务汇总。
     *
     * @return 今日任务统计和列表
     */
    @AppFunctionDeclaration(
        description = "获取今天的任务汇总，包括完成进度和任务列表。",
        isDescribedByKDoc = true
    )
    suspend fun getTodaySummary(): TodaySummary = TaskBridge.getTodaySummary()
}

/**
 * 拾序 AppFunctions Service — 系统通过 manifest 注册此 Service。
 *
 * 继承 BaseTaskAppFunctionService 以获得 @AppFunctionServiceEntryPoint 注解扫描。
 * 生命周期由系统管理，不需要 onBind 返回 Binder。
 */
@RequiresApi(Build.VERSION_CODES.SIXTEEN)
class TaskAppFunctionService : BaseTaskAppFunctionService() {
    override fun onBind(intent: Intent?): IBinder? = null
}

// ── 数据模型（暴露给 AI 的序列化类型）─────────────────────────

@AppFunctionSerializable(isDescribedByKDoc = true)
data class TaskResult(
    /** 操作是否成功 */
    val success: Boolean,
    /** 结果消息 */
    val message: String,
    /** 任务 ID */
    val taskId: String? = null,
    /** 任务标题 */
    val taskTitle: String? = null
)

@AppFunctionSerializable(isDescribedByKDoc = true)
data class TaskSummary(
    /** 任务 ID */
    val id: String,
    /** 任务标题 */
    val title: String,
    /** 目标日期 YYYY-MM-DD */
    val date: String,
    /** 目标时间 HH:mm 或空 */
    val time: String?,
    /** 分类 */
    val category: String,
    /** 优先级 */
    val priority: String,
    /** 是否已完成 */
    val done: Boolean
)

@AppFunctionSerializable(isDescribedByKDoc = true)
data class TodaySummary(
    /** 今日任务总数 */
    val total: Int,
    /** 已完成数 */
    val completed: Int,
    /** 待完成数 */
    val pending: Int,
    /** 完成率百分比 0-100 */
    val completionRate: Int,
    /** 今日任务列表 */
    val tasks: List<TaskSummary>
)
