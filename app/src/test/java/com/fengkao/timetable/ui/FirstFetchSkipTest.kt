package com.fengkao.timetable.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class FirstFetchSkipTest {
    @Test
    fun deferringFailedLoginLeavesNoErrorForTheNextForm() {
        val failed = MainUiState(
            firstFetchFailed = true,
            loginError = "密码错误",
            fetchLogs = listOf("正在登录", "获取失败：密码错误"),
        )
        val skipped = failed.afterSkippingFirstFetch()

        assertFalse(skipped.firstFetchFailed)
        assertFalse(skipped.firstFetchActive)
        assertFalse(skipped.loggedIn)
        assertNull(skipped.loginError)
        assertTrue(skipped.fetchLogs.isEmpty())
        assertSame(failed.settings, skipped.settings)
    }

    @Test
    fun dismissesMirroredErrorButKeepsUnrelatedMessagesAndSession() {
        val failed = MainUiState(
            loggedIn = true,
            firstFetchFailed = true,
            loginError = "学习通导入失败",
            syncMessage = "学习通导入失败",
            backgroundSyncError = "上次自动同步失败",
        )
        val skipped = failed.afterSkippingFirstFetch()
        assertTrue(skipped.loggedIn)
        assertNull(skipped.syncMessage)
        assertEquals(failed.backgroundSyncError, skipped.backgroundSyncError)
        val other = failed.copy(syncMessage = "已保留本地课表")
        assertEquals(other.syncMessage, other.afterSkippingFirstFetch().syncMessage)
    }

    @Test
    fun staleSkipCannotDismissARetryOrAnotherLoginError() {
        val retry = MainUiState(loginBusy = true, firstFetchActive = true, fetchLogs = listOf("重新登录"))
        val importing = MainUiState(firstFetchFailed = true, syncing = true)
        val otherError = MainUiState(loginError = "请填写学号")
        for (state in listOf(retry, importing, otherError)) {
            assertSame(state, state.afterSkippingFirstFetch())
        }
    }
}
