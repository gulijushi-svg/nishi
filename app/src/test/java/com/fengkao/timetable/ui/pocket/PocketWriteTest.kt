package com.fengkao.timetable.ui.pocket

import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class PocketWriteTest {
    @Test fun successfulReceiptPrecedesFailedReadAndNeverReplays() = runBlocking {
        val calls = mutableListOf<String>()
        val result = submitPocketWrite<String>(
            write = { calls += "write"; "签到成功" },
            accepted = { calls += it },
            read = { calls += "read"; throw IOException("synthetic timeout") },
        )
        assertEquals(listOf("write", "签到成功", "read"), calls)
        assertNull(result.detail)
        assertTrue("签到成功" in result.message && "刷新失败" in result.message)
        assertFalse("签到失败" in result.message)
    }

    @Test fun cancellationDoesNotUndoReceiptOrRetry() = runBlocking {
        var accepted = false
        val error = runCatching {
            submitPocketWrite<String>({ "已报名" }, { accepted = true }, { throw CancellationException() })
        }.exceptionOrNull()
        assertTrue(accepted && error is CancellationException)
    }
}
