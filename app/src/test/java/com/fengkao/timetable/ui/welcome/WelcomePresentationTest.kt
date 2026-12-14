package com.fengkao.timetable.ui.welcome

import org.junit.Assert.*
import org.junit.Test

class WelcomePresentationTest {
    @Test fun cachedTimetableAloneDoesNotClaimAnAcademicConnection() {
        assertEquals(TeachingPhase.CONNECT, teachingPhase(false, false, true, "  "))
        assertEquals(TeachingPhase.CONNECT, teachingPhase(false, false, false, "student"))
        assertEquals(TeachingPhase.READY, teachingPhase(false, false, true, "student"))
    }

    @Test fun failedReauthenticationStillOffersRecoveryAndDeferral() {
        assertEquals(TeachingPhase.FAILED, teachingPhase(false, true, true, "student"))
        assertEquals(TeachingPhase.FAILED, teachingPhase(false, true, false, ""))
    }

    @Test fun pendingRequestTakesPriorityOverPreviousResults() {
        assertEquals(TeachingPhase.SYNCING, teachingPhase(true, true, true, "student"))
        assertEquals(TeachingPhase.SYNCING, teachingPhase(true, false, false, ""))
    }

    @Test fun expiredLearningSessionIsNotConnectedUntilRenewed() {
        assertFalse(learningSessionReady(true, true))
        assertFalse(learningSessionReady(false, false))
        assertTrue(learningSessionReady(true, false))
    }
}
