package com.fengkao.timetable.ui.profile

import org.junit.Assert.*
import org.junit.Test

class SyncPresentationTest {
    @Test fun automaticUpdatesRequireBothSavedCredentialsAndOptIn() {
        assertEquals(AutoSyncStatus.OFF, autoSyncStatus(false, "student", true))
        assertEquals(AutoSyncStatus.MISSING_CREDENTIALS, autoSyncStatus(true, "student", false))
        assertEquals(AutoSyncStatus.MISSING_CREDENTIALS, autoSyncStatus(true, "  ", true))
        assertEquals(AutoSyncStatus.ENABLED, autoSyncStatus(true, "student", true))
    }

    @Test fun successfulImportsAreNotErrors() {
        for (message in listOf("课表已从教务网页导入", "课表已导入，成绩暂未公布", "课表和成绩已导入")) {
            assertEquals(SyncPresentation("已同步", note = message),
                syncPresentation(false, 10L, false, null, message, null))
        }
    }

    @Test fun learningFailureIsShownOnceEvenWhenThereIsAnOlderCache() {
        val failure = "学习通课表导入失败"
        assertEquals(SyncPresentation("同步失败", error = failure),
            syncPresentation(false, 10L, false, failure, failure, null))
    }

    @Test fun newestManualSuccessDoesNotHideBackgroundIssues() {
        assertEquals(SyncPresentation("后台同步异常", "导入成功", "需要重新登录"),
            syncPresentation(false, 10L, false, null, "导入成功", "需要重新登录"))
    }

    @Test fun busyStatusDoesNotPresentAStaleFailureAsCurrent() {
        assertEquals(SyncPresentation("同步中"), syncPresentation(true, 0L, true, "失败", null, "失败"))
    }

    @Test fun noDataAndFailedFetchAreDifferent() {
        assertEquals(SyncPresentation("未同步"), syncPresentation(false, 0L, false, null, null, null))
        assertNotNull(syncPresentation(false, 0L, true, null, null, null).error)
    }

    @Test fun syncRoutesPreferAcademicThenExplicitLearningImportThenSignIn() {
        assertEquals(ManualSyncRoute.ACADEMIC, manualSyncRoute("student", true, true))
        assertEquals(ManualSyncRoute.LEARNING, manualSyncRoute("student", false, true))
        assertEquals(ManualSyncRoute.LEARNING, manualSyncRoute("", true, true))
        assertEquals(ManualSyncRoute.CONNECT, manualSyncRoute("student", false, false))
        assertEquals(ManualSyncRoute.CONNECT, manualSyncRoute(" ", true, false))
    }
}
