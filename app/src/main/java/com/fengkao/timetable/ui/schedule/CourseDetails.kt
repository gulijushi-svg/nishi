package com.fengkao.timetable.ui.schedule

import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fengkao.timetable.data.model.CourseBlock
import com.fengkao.timetable.data.model.CourseNote
import com.fengkao.timetable.data.model.PeriodTime

@Composable
internal fun CourseDetails(
    course: CourseBlock,
    periodTimes: List<PeriodTime>,
    model: CourseNotesViewModel,
    onDismiss: () -> Unit,
    onHide: () -> Unit,
    previewFirst: Boolean,
) {
    val context = LocalContext.current
    val notes by model.notes.collectAsStateWithLifecycle()
    val saving by model.saving.collectAsStateWithLifecycle()
    var selected by remember(course.stableKey) { mutableStateOf<CourseNote?>(null) }
    var editing by remember(course.stableKey) { mutableStateOf(false) }
    val viewed = selected
    fun closeNote() {
        editing = false
        selected = null
    }
    when {
        editing -> NoteEditorSheet(
            courseName = course.name,
            existing = selected,
            saving = saving,
            onDismiss = ::closeNote,
            onSave = { note ->
                model.save(note) {
                    closeNote()
                    Toast.makeText(context, "已保存", Toast.LENGTH_SHORT).show()
                }
            },
            onDelete = { model.delete(it, ::closeNote) },
            onImportImage = model::importImage,
        )
        viewed != null -> NoteViewSheet(
            courseName = course.name,
            note = notes.firstOrNull { it.id == viewed.id } ?: viewed,
            onDismiss = ::closeNote,
            onEdit = {
                selected = notes.firstOrNull { it.id == viewed.id } ?: viewed
                editing = true
            },
            onDelete = { model.delete(viewed.id, ::closeNote) },
        )
        else -> CourseDetailSheet(
            course = course,
            periodTimes = periodTimes,
            notes = notes.filter { it.course == course.name },
            onDismiss = onDismiss,
            onAddNote = { editing = true },
            onOpenNote = {
                selected = it
                editing = !previewFirst
            },
            onToggleNoteDone = { model.toggle(it) },
            onHide = {
                onHide()
                onDismiss()
            },
        )
    }
}
