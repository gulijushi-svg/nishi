package com.fengkao.timetable.ui

import java.util.concurrent.CancellationException

/** A stored ciphertext is not proof that this installation can still unlock it. */
internal fun usableAcademicPassword(
    account: String,
    encrypted: String,
    decrypt: (String) -> String,
): String? {
    if (account.isBlank() || encrypted.isBlank()) return null
    return try {
        decrypt(encrypted).takeIf { it.isNotBlank() }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        // Missing/reset Keystore key, corrupted ciphertext, etc. Never substitute a different source.
        null
    }
}
