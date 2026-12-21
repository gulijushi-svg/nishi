package com.fengkao.timetable

import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.EmptyCoroutineContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** App-process barrier shared by foreground imports and background WorkManager tasks.
 * A cancelled blocking HTTP call may still complete. Wait for it before deleting the owner's files.
 */
internal class AccountTasks {
    private val jobs = mutableSetOf<Job>()
    private val mutex = Mutex()
    private var closing = false
    private var generation = 0L

    fun ticket(): Long = synchronized(jobs) { generation }

    suspend fun <T> run(ticket: Long = ticket(), block: suspend CoroutineScope.() -> T): T = coroutineScope {
        val job = checkNotNull(coroutineContext[Job])
        synchronized(jobs) {
            if (closing || ticket != generation) throw CancellationException("Account changed")
            jobs.add(job)
        }
        try {
            block()
        } finally {
            synchronized(jobs) { jobs.remove(job) }
        }
    }

    suspend fun purge(clean: suspend () -> Unit) = mutex.withLock {
        withContext(NonCancellable) {
            val old = synchronized(jobs) {
                closing = true
                generation++
                jobs.toList()
            }
            try {
                old.forEach { it.cancel() }
                old.joinAll()
                clean()
            } finally {
                synchronized(jobs) {
                    generation++
                    closing = false
                }
            }
        }
    }
}

internal val academicTasks = AccountTasks()

internal fun CoroutineScope.launchAcademic(
    context: CoroutineContext = EmptyCoroutineContext,
    block: suspend CoroutineScope.() -> Unit,
): Job {
    val ticket = academicTasks.ticket()
    return launch(context) { academicTasks.run(ticket, block) }
}
