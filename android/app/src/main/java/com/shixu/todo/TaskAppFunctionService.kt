package com.shixu.todo

import android.app.Service
import android.content.Intent
import android.os.IBinder
import androidx.annotation.RequiresApi
import androidx.appfunctions.AppFunctionDeclaration
import androidx.appfunctions.AppFunctionSerializable
import androidx.appfunctions.AppFunctionService
import androidx.appfunctions.AppFunctionServiceEntryPoint

/**
 * 拾序 AppFunctions 抽象基类 — 暴露任务操作给 Android 系统级 AI。
 *
 * 架构说明：
 * - @AppFunctionServiceEntryPoint 注解让 KSP 编译器扫描 @AppFunctionDeclaration 方法并生成 XML schema
 * - 每个注解方法暴露一个工具给 Gemini 等系统 AI
 * - 实际执行通过 TaskBridge 桥接到 WebView 内的 JS 任务引擎（localStorage 数据）
 * - 数据不离开设备，不经过任何云端
 */
@RequiresApi(36)
@AppFunctionServiceEntryPoint(
    serviceName = "TaskAppFunctionService",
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
    @AppFunctionDeclaration(isDescribedByKDoc = true)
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
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun completeTask(query: String): TaskResult = TaskBridge.completeTask(query)

    /**
     * 按标题关键词恢复任务（撤销完成）。
     *
     * @param query 任务标题关键词（至少 2 个字符）
     * @return 恢复结果
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun reopenTask(query: String): TaskResult = TaskBridge.reopenTask(query)

    /**
     * 把逾期任务顺延到今天。
     *
     * @param query 任务标题关键词（至少 2 个字符）
     * @return 顺延结果
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun postponeTask(query: String): TaskResult = TaskBridge.postponeTask(query)

    /**
     * 按标题关键词改期任务。
     *
     * @param query 任务标题关键词（至少 2 个字符）
     * @param date 目标日期 YYYY-MM-DD（必填）
     * @param time 目标时间 HH:mm；可选
     * @return 改期结果
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun updateTask(
        query: String,
        date: String,
        time: String? = null
    ): TaskResult = TaskBridge.updateTask(query, date, time)

    /**
     * 按标题关键词删除任务。
     *
     * @param query 任务标题关键词（至少 2 个字符）
     * @return 删除结果，包含被删除的任务信息
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun deleteTask(query: String): TaskResult = TaskBridge.deleteTask(query)

    /**
     * 关键词搜索任务（标题或备注匹配）。
     *
     * @param query 搜索关键词（至少 2 个字符）
     * @return 匹配的任务列表
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun searchTasks(query: String): List<TaskSummary> = TaskBridge.searchTasks(query)

    /**
     * 查看本周安排。
     *
     * @param startDate 本周起始日期 YYYY-MM-DD；为空则取今天所在周的周一
     * @return 7 天内的任务列表
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun getWeekSchedule(startDate: String? = null): List<TaskSummary> =
        TaskBridge.getWeekSchedule(startDate)

    /**
     * 列出任务清单。
     *
     * @param date 筛选特定日期（YYYY-MM-DD）；为空则列出全部
     * @param status 筛选状态：pending / completed / all；默认 all
     * @return 任务列表，按日期和时间排序
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun listTasks(
        date: String? = null,
        status: String? = "all"
    ): List<TaskSummary> = TaskBridge.listTasks(date, status)

    /**
     * 获取今天的任务汇总。
     *
     * @return 今日任务统计和列表
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun getTodaySummary(): TodaySummary = TaskBridge.getTodaySummary()

    /**
     * 查看已逾期且未完成的任务（日期早于今天）。
     *
     * @return 逾期任务列表，按日期从早到晚排序
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun getOverdueTasks(): List<TaskSummary> = TaskBridge.getOverdueTasks()

    // ── 记录 ──────────────────────────────────────────────────

    /**
     * 保存一条随手记录（一句话、想法或刚发生的事）。
     *
     * @param content 记录内容（必填，最多 2000 字符）
     * @return 保存结果，包含记录 ID 和内容
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun createRecord(content: String): RecordResult = TaskBridge.createRecord(content)

    /**
     * 按内容关键词搜索记录。
     *
     * @param query 搜索关键词（至少 1 个字符）
     * @return 匹配的记录列表，按时间从新到旧
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun searchRecords(query: String): List<RecordSummary> = TaskBridge.searchRecords(query)

    /**
     * 列出最近的记录。
     *
     * @param date 只看某一天的记录（YYYY-MM-DD）；为空则不限日期
     * @param limit 最多返回条数（默认 20，最大 100）
     * @return 记录列表，按时间从新到旧
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun listRecords(
        date: String? = null,
        limit: Int? = null
    ): List<RecordSummary> = TaskBridge.listRecords(date, limit)

    /**
     * 按内容关键词删除一条记录；关键词匹配到多条时会要求更具体。
     *
     * @param query 记录内容关键词（至少 2 个字符）
     * @return 删除结果
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun deleteRecord(query: String): RecordResult = TaskBridge.deleteRecord(query)

    // ── 课程表 ────────────────────────────────────────────────

    /**
     * 查看今天要上的课（按当前学期周次过滤单双周）。
     *
     * @return 今天的课程列表，按节次排序
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun getTodayCourses(): List<CourseSummary> = TaskBridge.getTodayCourses()

    /**
     * 查看某一周的课表。
     *
     * @param week 学期周次（1-25）；为空则使用当前周
     * @return 该周课程列表，按星期和节次排序
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun getWeekTimetable(week: Int? = null): List<CourseSummary> =
        TaskBridge.getWeekTimetable(week)

    /**
     * 搜索课程（按课程名、教师或地点）。
     *
     * @param query 关键词；为空则列出全部课程
     * @return 课程列表，按星期和节次排序
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun listCourses(query: String? = null): List<CourseSummary> = TaskBridge.listCourses(query)

    /**
     * 往课表里添加一门课程。
     *
     * @param title 课程名称（必填，最多 120 字符）
     * @param weekday 星期：1=周一 … 7=周日，0=未标注；为空则未标注
     * @param period 开始节次（1-20）；为空则未标注
     * @param endPeriod 结束节次（1-20）；为空则与开始节次相同
     * @param teacher 教师（可选）
     * @param location 地点（可选）
     * @param weeks 周次，如 1-16周 / 1-16周(单)；为空表示全周
     * @return 添加结果，包含课程 ID 和名称
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun createCourse(
        title: String,
        weekday: Int? = null,
        period: Int? = null,
        endPeriod: Int? = null,
        teacher: String? = null,
        location: String? = null,
        weeks: String? = null
    ): CourseResult = TaskBridge.createCourse(title, weekday, period, endPeriod, teacher, location, weeks)

    /**
     * 按课程名关键词删除课程；匹配到多门时会要求更具体的名称。
     * 对应的课程任务会一并从今天和日程中移除。
     *
     * @param query 课程名关键词（至少 2 个字符）
     * @return 删除结果
     */
    @AppFunctionDeclaration(isDescribedByKDoc = true)
    suspend fun deleteCourse(query: String): CourseResult = TaskBridge.deleteCourse(query)
}

// 注意：具体 Service 类由 KSP 编译器生成（实现函数调度与生命周期），
// manifest 注册的 .TaskAppFunctionService 即生成产物，无需手写。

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
    /** 备注；课程任务含节次、教师、地点与周次（如"第1-2节 · 于承敏 · 西10-C125 · 1-16周"） */
    val note: String,
    /** 分类 */
    val category: String,
    /** 优先级 */
    val priority: String,
    /** 是否已完成 */
    val done: Boolean
)

@AppFunctionSerializable(isDescribedByKDoc = true)
data class RecordResult(
    /** 操作是否成功 */
    val success: Boolean,
    /** 结果消息 */
    val message: String,
    /** 记录 ID */
    val recordId: String? = null,
    /** 记录内容 */
    val content: String? = null
)

@AppFunctionSerializable(isDescribedByKDoc = true)
data class RecordSummary(
    /** 记录 ID */
    val id: String,
    /** 记录内容 */
    val content: String,
    /** 创建时间 YYYY-MM-DD HH:mm */
    val createdAt: String,
    /** 来源：manual（手动记录）/ agent（系统 AI 写入） */
    val source: String
)

@AppFunctionSerializable(isDescribedByKDoc = true)
data class CourseResult(
    /** 操作是否成功 */
    val success: Boolean,
    /** 结果消息 */
    val message: String,
    /** 课程 ID */
    val courseId: String? = null,
    /** 课程名称 */
    val courseTitle: String? = null
)

@AppFunctionSerializable(isDescribedByKDoc = true)
data class CourseSummary(
    /** 课程 ID */
    val id: String,
    /** 课程名称 */
    val title: String,
    /** 教师 */
    val teacher: String,
    /** 上课地点（原始值；教务导入的课通常有，手填课程可能为空） */
    val location: String,
    /** 上课地点可读标签；无地点时为"未标注" */
    val locationLabel: String,
    /** 星期：1=周一 … 7=周日，0=未标注 */
    val weekday: Int,
    /** 星期中文标签，如"周一" */
    val weekdayLabel: String,
    /** 开始节次；0 表示未排节次 */
    val period: Int,
    /** 结束节次 */
    val endPeriod: Int,
    /** 节次可读标签，如"第1-2节"；未排节次时为空 */
    val periodLabel: String,
    /** 时段标签："上午"（1-4 节）/"下午"（5-8 节）/"晚上"（9-10 节）；未知为空 */
    val daypartLabel: String,
    /** 周次文本，如"1-16周(单)"；空表示全周 */
    val weeks: String,
    /** 开始时间 HH:mm 或空（教务网格导入的课没有钟点时间） */
    val startTime: String,
    /** 结束时间 HH:mm 或空 */
    val endTime: String,
    /** 钟点时间可读标签，如"08:00-09:40"；无时间信息时为空 */
    val timeLabel: String,
    /** 一句话完整安排，如"周一 上午 第1-2节 · 1-16周 · 西10-C125"；直接向用户转述即可 */
    val scheduleLabel: String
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
