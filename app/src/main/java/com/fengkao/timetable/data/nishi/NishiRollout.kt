package com.fengkao.timetable.data.nishi

import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

enum class NishiDomain {
    ELECTRICITY,
    CLASSROOM,
    XUEXITONG,
    PICKUP,
    POCKET,
    CREDIT,
}

enum class NishiRolloutMode {
    NATIVE_ONLY,
    SHADOW,
    NISHI_PRIMARY,
}

/**
 * Strictly payload-free rollout counters.
 * Never store or log raw JSON, student IDs, phone numbers, tokens, or pickup codes.
 */
data class NishiShadowStats(
    val invocations: Long,
    val matches: Long,
    val mismatches: Long,
    val shadowErrors: Long,
)

object NishiRollout {
    private class DomainCounters {
        val invocations = AtomicLong(0L)
        val matches = AtomicLong(0L)
        val mismatches = AtomicLong(0L)
        val shadowErrors = AtomicLong(0L)

        fun snapshot(): NishiShadowStats = NishiShadowStats(
            invocations = invocations.get(),
            matches = matches.get(),
            mismatches = mismatches.get(),
            shadowErrors = shadowErrors.get(),
        )

        fun reset() {
            invocations.set(0L)
            matches.set(0L)
            mismatches.set(0L)
            shadowErrors.set(0L)
        }
    }

    @Volatile
    private var defaultMode: NishiRolloutMode = NishiRolloutMode.NISHI_PRIMARY

    private val modes = ConcurrentHashMap<NishiDomain, NishiRolloutMode>().apply {
        for (domain in NishiDomain.entries) {
            put(domain, NishiRolloutMode.NISHI_PRIMARY)
        }
    }

    private val counters = ConcurrentHashMap<NishiDomain, DomainCounters>().apply {
        for (domain in NishiDomain.entries) {
            put(domain, DomainCounters())
        }
    }

    fun modeOf(domain: NishiDomain): NishiRolloutMode =
        modes[domain] ?: defaultMode

    fun setMode(domain: NishiDomain, mode: NishiRolloutMode) {
        modes[domain] = mode
    }

    fun setAll(mode: NishiRolloutMode) {
        defaultMode = mode
        for (domain in NishiDomain.entries) {
            modes[domain] = mode
        }
    }

    fun statsOf(domain: NishiDomain): NishiShadowStats =
        countersFor(domain).snapshot()

    fun resetStats() {
        for (domain in NishiDomain.entries) {
            countersFor(domain).reset()
        }
    }

    /** Instant 1-call rollback of all domains to [NishiRolloutMode.NATIVE_ONLY]. */
    fun resetAll() {
        setAll(NishiRolloutMode.NATIVE_ONLY)
    }

    @PublishedApi
    internal fun recordInvocation(domain: NishiDomain) {
        countersFor(domain).invocations.incrementAndGet()
    }

    @PublishedApi
    internal fun recordMatch(domain: NishiDomain) {
        countersFor(domain).matches.incrementAndGet()
    }

    @PublishedApi
    internal fun recordMismatch(domain: NishiDomain) {
        countersFor(domain).mismatches.incrementAndGet()
    }

    @PublishedApi
    internal fun recordShadowError(domain: NishiDomain) {
        countersFor(domain).shadowErrors.incrementAndGet()
    }

    private fun countersFor(domain: NishiDomain): DomainCounters =
        counters.computeIfAbsent(domain) { DomainCounters() }

    inline fun <T> execute(
        domain: NishiDomain,
        native: () -> T,
        generated: () -> T,
        equivalent: (T, T) -> Boolean = { a, b -> a == b },
    ): T = when (modeOf(domain)) {
        NishiRolloutMode.NATIVE_ONLY -> native()
        NishiRolloutMode.SHADOW -> {
            val nativeResult = native()
            recordInvocation(domain)
            val generatedAttempt = runCatching { generated() }
            if (generatedAttempt.isSuccess) {
                val generatedResult = generatedAttempt.getOrThrow()
                val matched = runCatching { equivalent(nativeResult, generatedResult) }.getOrDefault(false)
                if (matched) recordMatch(domain) else recordMismatch(domain)
            } else {
                recordShadowError(domain)
            }
            nativeResult
        }
        NishiRolloutMode.NISHI_PRIMARY -> {
            // Generated NishiLang is the path the app uses. Native remains the
            // rollback: resetAll() switches every domain to NATIVE_ONLY, and a
            // throwing generated parser falls back to native for that call.
            recordInvocation(domain)
            val generatedAttempt = runCatching { generated() }
            if (generatedAttempt.isSuccess) {
                generatedAttempt.getOrThrow()
            } else {
                recordShadowError(domain)
                native()
            }
        }
    }
}
