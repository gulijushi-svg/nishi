package com.fengkao.timetable

import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test

class AccountTasksTest {
    @Test fun purgeWaitsForTheLastWriteAndRejectsDelayedOldWork() = runBlocking {
        val tasks = AccountTasks()
        val stale = tasks.ticket()
        val ready = CompletableDeferred<Unit>()
        val values = mutableListOf("old")
        val job = launch {
            tasks.run {
                ready.complete(Unit)
                try {
                    awaitCancellation()
                } finally {
                    withContext(NonCancellable) { yield(); values.add("late") }
                }
            }
        }
        ready.await()
        tasks.purge { values.clear() }
        assertTrue(job.isCancelled)
        assertTrue(runCatching { tasks.run(stale) { values.add("stale") } }.exceptionOrNull() is CancellationException)
        tasks.run { values.add("new") }
        assertEquals(listOf("new"), values)
    }
}
