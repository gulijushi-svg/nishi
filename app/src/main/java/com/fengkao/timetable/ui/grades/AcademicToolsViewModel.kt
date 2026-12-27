package com.fengkao.timetable.ui.grades

import com.fengkao.timetable.launchAcademic

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.local.Crypto
import com.fengkao.timetable.data.grades.AcademicNotice
import com.fengkao.timetable.data.grades.AcademicOverview
import com.fengkao.timetable.data.grades.AcademicPdfExporter
import com.fengkao.timetable.data.grades.BlockCourse
import com.fengkao.timetable.data.grades.ExamRecord
import com.fengkao.timetable.data.grades.GradeRepository
import com.fengkao.timetable.data.grades.SelectedCourse
import com.fengkao.timetable.data.model.CachedSchedule
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import android.os.Build

data class AcademicToolsState(
    val exams: List<ExamRecord> = emptyList(),
    /** 考试接口至少成功返回过一次；用来区分「确实没考试」和「还没查」。 */
    val examsLoaded: Boolean = false,
    val notices: List<AcademicNotice> = emptyList(),
    val selected: List<SelectedCourse> = emptyList(),
    val blocks: List<BlockCourse> = emptyList(),
    val overview: AcademicOverview? = null,
    val loadingTasks: Set<String> = emptySet(),
    val message: String? = null,
    val error: Boolean = false,
    val pdfPath: String? = null,
) {
    val loading: String? get() = loadingTasks.firstOrNull()
}

class AcademicToolsViewModel(app: Application) : AndroidViewModel(app) {
    private val container get() = (getApplication() as TimetableApp).container
    private val repository get() = container.gradeRepository
    private val _state = MutableStateFlow(AcademicToolsState())
    val state: StateFlow<AcademicToolsState> = _state.asStateFlow()

    fun loadExams() = request("考试信息", { repository.fetchExams() }) {
        _state.update { state -> state.copy(exams = it, examsLoaded = true) }
    }

    fun loadNotices() = request("通知消息", { repository.fetchNotifications() }) {
        _state.update { state -> state.copy(notices = it) }
    }

    fun loadSelected() = request("已选课程", { repository.fetchSelectedCourses() }) {
        _state.update { state -> state.copy(selected = it) }
    }

    fun loadBlocks(block: Int) = request("板块课 $block", { repository.fetchBlockCourses(block) }) {
        _state.update { state -> state.copy(blocks = it) }
    }

    fun loadOverview() = request("学业生涯", { repository.fetchAcademiaOverview() }) {
        _state.update { state -> state.copy(overview = it) }
    }

    fun select(course: BlockCourse, studentId: String) = request("选课", {
        repository.selectCourse(course, studentId)
    }) { message ->
        _state.update { it.copy(message = message) }
    }

    // PDF 绘制与写文件放到 IO 线程，避免在主线程卡顿（课表/成绩较多时可能 ANR）。
    fun exportSchedule(schedule: CachedSchedule) = export("课表", "导出课表失败") {
        AcademicPdfExporter.schedule(getApplication(), schedule)
    }

    fun exportGrades() {
        val label = "导出成绩单"
        if (label in _state.value.loadingTasks) return
        _state.update { it.copy(loadingTasks = it.loadingTasks + label, message = null, error = false) }
        viewModelScope.launchAcademic {
            try {
                val snapshot = withContext(Dispatchers.IO) { container.grades.load() }
                if (snapshot == null) {
                    fail(label, "还没有成绩，无法导出")
                    return@launchAcademic
                }
                val path = withContext(Dispatchers.IO) {
                    AcademicPdfExporter.grades(getApplication(), snapshot)
                }
                val where = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) "下载/泥石 目录" else "Android/data/${getApplication<Application>().packageName}/files/Download/泥石"
                _state.update { it.copy(pdfPath = path, message = "成绩单 PDF 已保存到 $where") }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                fail(label, e.message ?: "导出成绩单失败")
            } finally {
                _state.update { it.copy(loadingTasks = it.loadingTasks - label) }
            }
        }
    }

    private fun export(label: String, failMessage: String, write: () -> String) {
        val key = "导出$label"
        if (key in _state.value.loadingTasks) return
        _state.update { it.copy(loadingTasks = it.loadingTasks + key, message = null, error = false) }
        viewModelScope.launchAcademic {
            try {
                val path = withContext(Dispatchers.IO) { write() }
                // Android 9 及以下写入的是 App 专属目录（Android/data/.../Download/泥石），不是公共“下载”目录，提示要说实话。
                val where = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) "下载/泥石 目录" else "Android/data/${getApplication<Application>().packageName}/files/Download/泥石"
                _state.update { it.copy(pdfPath = path, message = "$label PDF 已保存到 $where") }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                fail(key, e.message ?: failMessage)
            } finally {
                _state.update { it.copy(loadingTasks = it.loadingTasks - key) }
            }
        }
    }

    private fun fail(label: String, message: String) {
        _state.update { it.copy(loadingTasks = it.loadingTasks - label, message = message, error = true) }
    }

    private fun <T> request(
        label: String,
        block: suspend () -> GradeRepository.ApiResult<T>,
        onOk: (T) -> Unit,
    ) {
        if (label in _state.value.loadingTasks) return
        _state.update { it.copy(loadingTasks = it.loadingTasks + label, message = null, error = false) }
        viewModelScope.launchAcademic {
            try {
                if (!repository.hasSession()) {
                    val settings = container.settings.first()
                    val password = withContext(Dispatchers.IO) {
                        runCatching { Crypto.decrypt(settings.passwordEnc) }.getOrNull().orEmpty()
                    }
                    when (val restored = repository.ensureSession(settings.account, password)) {
                        is GradeRepository.ApiResult.Err -> {
                            fail(label, restored.message)
                            return@launchAcademic
                        }
                        is GradeRepository.ApiResult.Ok -> Unit
                    }
                }
                when (val result = block()) {
                    is GradeRepository.ApiResult.Ok -> onOk(result.value)
                    is GradeRepository.ApiResult.Err -> fail(label, result.message)
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                fail(label, if (label == "选课") "选课结果未确认，请先查看已选课程" else "读取失败")
            } finally {
                _state.update { it.copy(loadingTasks = it.loadingTasks - label) }
            }
        }
    }
}
