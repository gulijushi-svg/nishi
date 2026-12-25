package com.fengkao.timetable.ui.water

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.fengkao.timetable.data.water.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

data class WaterUiState(
    val loggedIn: Boolean = false,
    val configured: Boolean = false,
    val phone: String = "",
    val graphCode: String = "",
    val smsCode: String = "",
    val captcha: Bitmap? = null,
    val busy: Boolean = false,
    val smsSeconds: Int = 0,
    val devices: List<WaterDevice> = emptyList(),
    val selectedId: String = "",
    val message: String? = null,
    val error: Boolean = false,
    val startSeconds: Int = 0,
    val refreshFailed: Boolean = false,
) {
    val device: WaterDevice? get() = devices.firstOrNull { it.id == selectedId }
    val validPhone: Boolean get() = phone.matches(WATER_PHONE_REGEX)
}

private val WATER_PHONE_REGEX = Regex("^1\\d{10}$")
private val WATER_DEVICE_ID_REGEX = Regex("[A-Za-z0-9][A-Za-z0-9_-]{5,63}")

class WaterViewModel(application: Application) : AndroidViewModel(application) {
    private val api = WaterApi()
    private val store = WaterStore(application)
    @Volatile private var token = store.token()
    private val reloginNotice = if (token.isBlank() && store.consumeCredentialInvalidated()) {
        "本机密钥变更，喝水登录已失效，请重新登录"
    } else null
    private var captchaKey = ""
    private var smsPhone = ""
    private var enterJob: Job? = null
    private var smsCountdownJob: Job? = null
    private var startCountdownJob: Job? = null
    private val _state = MutableStateFlow(WaterUiState(
        loggedIn = token.isNotBlank(), configured = api.configured, phone = store.phone(),
        devices = store.devices(), selectedId = store.selectedId(),
        message = reloginNotice, error = reloginNotice != null,
    ))
    val state = _state.asStateFlow()

    private companion object {
        /** 钱包支付失败、可改走支付宝免密的业务码：-82 需要支付、-88 未签约代扣、-20 未绑定一卡通。 */
        val PAYMENT_FALLBACK_CODES = setOf(-82, -88, -20)
    }

    /** 仅移除喝水凭据，保留同一账户的默认设备，不影响其他服务。 */
    fun logout() {
        if (_state.value.busy) return
        enterJob?.cancel()
        smsCountdownJob?.cancel()
        startCountdownJob?.cancel()
        runAction {
            withContext(Dispatchers.IO) { store.expire() }
            token = ""; captchaKey = ""; smsPhone = ""
            _state.update { it.copy(loggedIn = false, captcha = null, graphCode = "", smsCode = "", smsSeconds = 0, startSeconds = 0, message = "已退出喝水账户") }
        }
    }

    /**
     * 进页静默刷新：只同步设备列表，不走 runAction——不置 busy、不抢操作锁。
     * 若走 busy，进页瞬间启动按钮会被禁用变灰、图标换成转圈，刷新完再恢复，
     * 形成肉眼可见的闪烁；状态行的「正在更新设备…」忽隐忽现还会挤动布局。
     * 失败只记 refreshFailed（页面有手动重试入口），不在进页时弹消息。
     */
    fun enter() {
        val currentToken = store.token()
        token = currentToken
        if (currentToken.isBlank()) {
            if (_state.value.loggedIn) {
                _state.update { it.copy(loggedIn = false, captcha = null, graphCode = "", smsCode = "") }
            }
            return
        }
        if (_state.value.busy || enterJob?.isActive == true) return
        enterJob = viewModelScope.launch {
            try { refreshDevices(currentToken) }
            catch (e: CancellationException) { throw e }
            catch (_: WaterSessionExpired) {
                if (store.token() == currentToken) {
                    withContext(Dispatchers.IO) { store.expire() }
                    token = ""
                    _state.update { it.copy(loggedIn = false, captcha = null, graphCode = "", smsCode = "") }
                }
            }
            catch (_: Exception) { /* refreshFailed 已由 refreshDevices 记录 */ }
        }
    }
    fun phone(value: String) {
        captchaKey = ""
        smsPhone = ""
        _state.update { it.copy(phone = value.filter(Char::isDigit).take(11), captcha = null, graphCode = "", smsCode = "", message = null) }
    }
    fun graph(value: String) { _state.update { it.copy(graphCode = value.trim().take(12)) } }
    fun sms(value: String) { _state.update { it.copy(smsCode = value.filter(Char::isDigit).take(8)) } }
    fun message(text: String) { _state.update { it.copy(message = text, error = true) } }

    private fun runAction(action: suspend () -> Unit) {
        if (_state.value.busy) return
        viewModelScope.launch(start = CoroutineStart.UNDISPATCHED) {
            if (!com.fengkao.timetable.widget.ServiceOperationGate.water.tryLock()) {
                message("饮水操作正在进行，请稍后再试")
                return@launch
            }
            _state.update { it.copy(busy = true, message = null, error = false) }
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e is WaterSessionExpired) {
                    withContext(NonCancellable + Dispatchers.IO) { store.expire() }
                    token = ""
                    captchaKey = ""; smsPhone = ""
                    _state.update { it.copy(loggedIn = false, captcha = null, graphCode = "", smsCode = "") }
                }
                _state.update { it.copy(message = e.message ?: "网络连接失败，请重试", error = true) }
            } finally {
                _state.update { it.copy(busy = false) }
                com.fengkao.timetable.widget.ServiceOperationGate.water.unlock()
                withContext(NonCancellable + Dispatchers.IO) {
                    runCatching { com.fengkao.timetable.widget.ServiceWidgetUpdater.updateAll(getApplication()) }
                }
            }
        }
    }

    fun loadCaptcha() {
        if (!_state.value.validPhone) return message("请输入正确的手机号")
        runAction {
            captchaKey = ""
            _state.update { it.copy(captcha = null, graphCode = "") }
            val key = UUID.randomUUID().toString().replace("-", "").take(10)
            val bitmap = withContext(Dispatchers.IO) {
                val bytes = api.captcha(key)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: error("图形验证码解析失败")
            }
            captchaKey = key
            _state.update { it.copy(captcha = bitmap) }
        }
    }

    fun sendSms() {
        val s = _state.value
        if (!s.validPhone || captchaKey.isBlank() || s.graphCode.isBlank() || s.smsSeconds > 0) return
        val key = captchaKey
        runAction {
            withContext(Dispatchers.IO) { api.sendSms(s.phone, s.graphCode, key) }
            smsPhone = s.phone
            _state.update { it.copy(message = "短信已发送，请查收") }
            countdown(60, sms = true)
        }
    }

    fun login() {
        val s = _state.value
        if (!s.validPhone || s.smsCode.isBlank() || smsPhone != s.phone) return message("请先获取短信验证码")
        runAction {
            val newToken = withContext(Dispatchers.IO) { api.login(s.phone, s.smsCode) }
            val (storedDevices, storedSelected) = withContext(Dispatchers.IO) {
                store.saveLogin(newToken, s.phone)
                store.devices() to store.selectedId()
            }
            token = newToken
            _state.update { it.copy(loggedIn = true, captcha = null, graphCode = "", smsCode = "",
                devices = storedDevices, selectedId = storedSelected) }
            refreshDevices(newToken)
        }
    }

    private suspend fun syncDevices(requestToken: String) {
        val remote = withContext(Dispatchers.IO) { api.devices(requestToken) }
        if (requestToken != token || requestToken != store.token()) return
        val devices = remote.distinctBy { it.id }
        val selected = _state.value.selectedId.takeIf { id -> devices.any { it.id == id } } ?: devices.firstOrNull()?.id.orEmpty()
        withContext(Dispatchers.IO) { store.saveDevices(devices, selected) }
        _state.update { it.copy(devices = devices, selectedId = selected) }
    }
    private suspend fun refreshDevices(requestToken: String = token) {
        _state.update { it.copy(refreshFailed = false) }
        try { syncDevices(requestToken) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { _state.update { it.copy(refreshFailed = true) }; throw e }
    }
    fun refresh() { if (token.isNotBlank()) runAction { refreshDevices(token) } }
    fun select(id: String) {
        if (_state.value.busy || _state.value.devices.none { it.id == id }) return
        val current = _state.value.devices
        viewModelScope.launch(Dispatchers.IO) { store.saveDevices(current, id) }
        _state.update { it.copy(selectedId = id, message = null) }
    }
    fun bind(raw: String, fromScan: Boolean = false, onBound: () -> Unit = {}) {
        val parsed = DeviceIdParser.normalize(raw)
        if (!WATER_DEVICE_ID_REGEX.matches(parsed) || !parsed.any(Char::isDigit)) return message("未识别到有效设备编号，请扫描饮水机二维码")
        val requestToken = token
        if (requestToken.isBlank()) return message("请先登录喝水账户")
        runAction {
            // 扫码结果多是流水号，先向服务端换取真实设备 ID 再收藏；手动输入已是设备编号，不再多请求一次。
            val id = if (fromScan) withContext(Dispatchers.IO) { api.resolveQrDevice(requestToken, parsed) } else parsed
            withContext(Dispatchers.IO) { api.bind(requestToken, id) }
            val devices = _state.value.devices.let { if (it.any { device -> device.id == id }) it else it + WaterDevice(id, "饮水设备") }
            withContext(Dispatchers.IO) { store.saveDevices(devices, id) }
            _state.update { it.copy(devices = devices, selectedId = id, message = "已绑定，并设为默认设备") }
            onBound()
            try {
                refreshDevices(requestToken)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update { it.copy(refreshFailed = true, message = "设备已绑定，列表更新失败，请刷新重试") }
                if (e is WaterSessionExpired) throw e
            }
        }
    }
    fun start() {
        val device = _state.value.device ?: return
        startFromWidget(store.phone(), device.id)
    }
    fun startFromWidget(phone: String, id: String) {
        runAction {
            val (currentToken, storedPhone, devices, cooldown) = withContext(Dispatchers.IO) {
                StartSnapshot(store.token(), store.phone(), store.devices(), store.controlCooldownRemaining())
            }
            if (currentToken.isBlank() || phone != storedPhone) throw java.io.IOException("饮水账户已退出，请重新登录并绑定")
            val device = devices.firstOrNull { it.id == id } ?: throw java.io.IOException("组件设备已移除，请重新绑定")
            if (cooldown > 0) throw java.io.IOException("刚发送过启动请求，请先确认设备状态")
            // 控制请求可能产生费用；必须先确认当前设备确实空闲。
            val status = try {
                withContext(Dispatchers.IO) { api.status(currentToken, device.id) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: WaterSessionExpired) {
                throw e
            } catch (_: Exception) {
                throw java.io.IOException("无法确认饮水机状态，本次未启动，请稍后刷新")
            }
            if (status.offline) throw java.io.IOException("设备当前不在线，请稍后再试")
            if (status.disabled) throw java.io.IOException("设备已被禁用，请联系管理员")
            if (!status.available) throw java.io.IOException("设备忙或状态未知，本次未启动")
            val stillValid = withContext(Dispatchers.IO) {
                store.token() == currentToken && store.phone() == phone
            }
            if (!stillValid) {
                throw java.io.IOException("饮水账户已变化，请重新确认设备")
            }
            // Persist before sending: timeouts and repeated widget taps cannot resend immediately.
            withContext(Dispatchers.IO) { store.markControlAttempt() }
            try { withContext(Dispatchers.IO) { api.start(currentToken, device.id, ptype = 91) } }
            catch (e: java.net.SocketTimeoutException) { throw java.io.IOException("启动结果未确认，请先查看设备状态，避免重复启动") }
            catch (e: WaterApiException) {
                // 仅支付方式相关失败才回退支付宝免密（21）；设备准备中/欠费等重试无意义，可能重复扣费。
                if (e.code !in PAYMENT_FALLBACK_CODES) throw e
                try { withContext(Dispatchers.IO) { api.start(currentToken, device.id, ptype = 21) } }
                catch (fallbackError: WaterApiException) { throw fallbackError }
                catch (_: java.net.SocketTimeoutException) { throw java.io.IOException("启动结果未确认，请先查看设备状态，避免重复启动") }
            }
            _state.update { it.copy(message = "设备已启动，请在饮水机上选择水温并接水") }
            countdown(10, sms = false)
        }
    }
    private fun countdown(seconds: Int, sms: Boolean) {
        val deadline = SystemClock.elapsedRealtime() + seconds * 1000L
        if (sms) smsCountdownJob?.cancel() else startCountdownJob?.cancel()
        _state.update { if (sms) it.copy(smsSeconds = seconds) else it.copy(startSeconds = seconds) }
        val job = viewModelScope.launch {
            do {
                delay(1000)
                val remaining = ((deadline - SystemClock.elapsedRealtime() + 999) / 1000).toInt().coerceAtLeast(0)
                _state.update { if (sms) it.copy(smsSeconds = remaining) else it.copy(startSeconds = remaining) }
            } while (remaining > 0)
        }
        if (sms) smsCountdownJob = job else startCountdownJob = job
    }
}

private data class StartSnapshot(
    val token: String,
    val phone: String,
    val devices: List<WaterDevice>,
    val cooldown: Long,
)
