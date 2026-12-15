package com.fengkao.timetable.ui

import com.fengkao.timetable.ui.profile.ManualSyncRoute
import com.fengkao.timetable.ui.profile.manualSyncRoute
import java.security.GeneralSecurityException
import java.util.concurrent.CancellationException
import org.junit.Assert.*
import org.junit.Test

class AcademicSyncTest {
    @Test fun expiredKeystoreKeyRequiresLearningConfirmationOrLogin() {
        val password = usableAcademicPassword("student", "nonempty") { throw GeneralSecurityException("key reset") }
        assertNull(password)
        assertEquals(ManualSyncRoute.LEARNING, manualSyncRoute("student", password != null, true))
        assertEquals(ManualSyncRoute.CONNECT, manualSyncRoute("student", password != null, false))
    }

    @Test fun absentCredentialsDoNotTouchKeystore() {
        for ((account, encrypted) in listOf("" to "saved", "student" to " ", " " to "")) {
            assertNull(usableAcademicPassword(account, encrypted) { throw AssertionError("decrypt should not run") })
        }
    }

    @Test fun malformedCiphertextAndBlankPasswordAreUnavailable() {
        assertNull(usableAcademicPassword("student", "corrupt") { throw IllegalArgumentException("malformed data") })
        assertNull(usableAcademicPassword("student", "saved") { "   " })
    }

    @Test fun recheckCanInvalidatePreviouslyUsableCredentialsWithoutChangingSources() {
        var available = true
        val decrypt: (String) -> String = { if (available) " secret " else error("access lost") }
        val first = usableAcademicPassword("student", "saved", decrypt)
        assertEquals(" secret ", first)
        assertEquals(ManualSyncRoute.ACADEMIC, manualSyncRoute("student", first != null, true))
        available = false
        assertNull(usableAcademicPassword("student", "saved", decrypt))
    }

    @Test(expected = CancellationException::class)
    fun cancelledChecksDoNotTriggerFallback() {
        usableAcademicPassword("student", "saved") { throw CancellationException() }
    }
}
