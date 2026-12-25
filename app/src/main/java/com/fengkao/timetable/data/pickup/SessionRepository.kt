package com.fengkao.timetable.data.pickup

import com.fengkao.timetable.data.pickup.model.Credential
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.PlatformLoginState
import com.fengkao.timetable.data.pickup.platform.api.PlatformAdapter
import com.fengkao.timetable.data.pickup.storage.PickupCredentialStore
import com.fengkao.timetable.data.pickup.storage.SavedCredential
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

/** 每次登录分配独立的 capturedAt。只有该次登录发出的请求可以回写，续期保留登录标识。 */
class SessionRepository(
    private val store: PickupCredentialStore,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
) {
    private val _credentials = MutableStateFlow(Platform.entries.mapNotNull { platform ->
        store.load(platform.name)?.let { saved ->
            val loaded = Credential(platform, saved.token, saved.extra, saved.capturedAt)
            val current = if (platform == Platform.TAOBAO && StationLease.current(loaded) == null) {
                // No proof of ownership for a pre-upgrade profile: never adopt old cookies blindly.
                val migrated = StationLease.bind(loaded, null)
                runCatching { store.save(saved.copy(extra = migrated.extra)) }
                migrated
            } else loaded
            platform to current
        }
    }.toMap())
    val credentials = _credentials.asStateFlow()
    private var pendingStorageWarning: String? = store.consumeStorageWarning()

    @Synchronized
    fun consumeStorageWarning(): String? = pendingStorageWarning.also { pendingStorageWarning = null }

    private val _loginStates = MutableStateFlow(Platform.entries.associateWith {
        PlatformLoginState(it, loggedIn = it in credentials.value)
    })
    val loginStates = _loginStates.asStateFlow()
    private var lastCapturedAt = credentials.value.values.maxOfOrNull { it.capturedAt } ?: 0L
    private var lastVerifyAt = 0L
    private var verification: Job? = null

    fun isCurrent(cred: Credential): Boolean =
        credentials.value[cred.platform]?.capturedAt == cred.capturedAt

    @Synchronized
    fun verifyAll(adapters: Map<Platform, PlatformAdapter>, force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastVerifyAt in 0 until 600_000L) return
        val targets = Platform.entries.mapNotNull { platform ->
            val adapter = adapters[platform] ?: return@mapNotNull null
            val cred = credentials.value[platform] ?: return@mapNotNull null
            Triple(platform, adapter, cred)
        }
        if (targets.isEmpty()) return
        verification?.cancel()
        verification = scope.launch {
            val anyChecked = AtomicBoolean(false)
            coroutineScope {
                targets.map { (platform, adapter, cred) ->
                    async {
                        val previous = loginStates.value[platform]
                        val alive = try {
                            adapter.checkAlive(cred)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (_: PlatformError.NeedRelogin) {
                            false
                        } catch (_: Exception) {
                            // 网络或限流失败不能证明登录失效。
                            return@async
                        }
                        anyChecked.set(true)
                        synchronized(this@SessionRepository) {
                            if (loginStates.value[platform] === previous) markChecked(cred, alive)
                        }
                    }
                }.awaitAll()
            }
            if (anyChecked.get()) {
                synchronized(this@SessionRepository) {
                    lastVerifyAt = System.currentTimeMillis()
                }
            }
        }
    }

    @Synchronized
    fun markChecked(cred: Credential, alive: Boolean) {
        if (!isCurrent(cred)) return
        val p = cred.platform
        _loginStates.value = loginStates.value + (p to PlatformLoginState(
            p, loggedIn = alive, needRelogin = !alive, lastCheckAt = System.currentTimeMillis(),
        ))
    }

    private fun save(cred: Credential) {
        store.save(SavedCredential(cred.platform.name, cred.token, cred.extra, cred.capturedAt))
        _credentials.value = credentials.value + (cred.platform to cred)
    }

    @Synchronized
    fun upsert(cred: Credential) = upsertVerified(cred, null)

    @Synchronized
    internal fun upsertVerified(cred: Credential, candidate: StationLease?) {
        val bound = if (cred.platform == Platform.TAOBAO) {
            StationLease.bind(cred, credentials.value[cred.platform], candidate)
        } else cred
        val current = bound.copy(capturedAt = maxOf(cred.capturedAt, lastCapturedAt + 1))
        lastCapturedAt = current.capturedAt
        save(current)
        _loginStates.value = loginStates.value + (cred.platform to PlatformLoginState(cred.platform, true))
        lastVerifyAt = 0L
    }

    @Synchronized
    internal fun invalidateVerification(platform: Platform) {
        verification?.cancel()
        lastVerifyAt = 0L
        val previous = loginStates.value[platform] ?: return
        _loginStates.value = loginStates.value + (platform to previous.copy(lastCheckAt = 0L))
    }

    /** 同一会话的并发响应中，只有仍持有当前 Cookie 的请求可以续期。 */
    @Synchronized
    fun updateTokenQuietly(platform: Platform, expectedToken: String, newToken: String) {
        val current = credentials.value[platform] ?: return
        val clean = newToken.trim()
        if (expectedToken != current.token || clean.isEmpty() || clean == current.token) return
        // 后台续期写盘失败不能中断正常业务响应
        runCatching { save(current.copy(token = clean)) }
    }

    @Synchronized
    fun rememberSfSegment(cred: Credential, segment: String) {
        if (cred.platform != Platform.SF || segment.length != 10 || !isCurrent(cred)) return
        val current = credentials.value.getValue(Platform.SF)
        if (current.extra["staticSeg"] == segment) return
        save(current.copy(extra = current.extra + ("staticSeg" to segment)))
    }

    @Synchronized
    fun clear(platform: Platform) {
        store.clear(platform.name)
        _credentials.value = credentials.value - platform
        _loginStates.value = loginStates.value + (platform to PlatformLoginState(platform, false))
        lastVerifyAt = 0L
    }
}
