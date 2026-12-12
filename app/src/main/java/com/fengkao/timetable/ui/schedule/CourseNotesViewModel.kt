package com.fengkao.timetable.ui.schedule

import android.app.Application
import android.widget.Toast
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.TimetableApp
import com.fengkao.timetable.data.model.CourseNote
import com.fengkao.timetable.notify.NoteReminders
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

class CourseNotesViewModel(app: Application) : AndroidViewModel(app) {
    private val store = (app as TimetableApp).container.notes
    private val operations = Mutex()
    private val current = MutableStateFlow<List<CourseNote>>(emptyList())
    val notes = current.asStateFlow()
    private val editing = MutableStateFlow(false)
    val saving = editing.asStateFlow()

    init {
        submit(readOnly = true) { store.all() }
    }

    fun save(note: CourseNote, onSaved: () -> Unit) = edit(onSaved) { store.upsert(note) }

    fun delete(id: String, onDeleted: () -> Unit) = edit(onDeleted) { store.delete(id) }

    fun toggle(note: CourseNote) = submit { store.setDone(note.id, !note.done) }

    suspend fun importImage(bytes: ByteArray): String? = withContext(Dispatchers.IO) {
        store.addImageBytes(bytes)
    }

    private fun edit(onSuccess: () -> Unit, operation: () -> List<CourseNote>) {
        if (!editing.compareAndSet(expect = false, update = true)) return
        submit(onSuccess = onSuccess, operation = operation).invokeOnCompletion { editing.value = false }
    }

    private fun submit(
        readOnly: Boolean = false,
        onSuccess: () -> Unit = {},
        operation: () -> List<CourseNote>,
    ) = viewModelScope.launch {
        operations.withLock {
            val updated = try {
                withContext(Dispatchers.IO) { operation() }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                notifyUser(if (readOnly) "笔记读取失败" else "笔记保存失败，请重试")
                return@withLock
            }
            current.value = updated
            onSuccess()
            if (!readOnly) {
                val scheduled = withContext(Dispatchers.IO) {
                    NoteReminders.reschedule(getApplication(), updated)
                }
                if (!scheduled) notifyUser("笔记已保存，提醒设置失败")
            }
        }
    }

    private fun notifyUser(message: String) {
        Toast.makeText(getApplication<Application>(), message, Toast.LENGTH_SHORT).show()
    }
}
