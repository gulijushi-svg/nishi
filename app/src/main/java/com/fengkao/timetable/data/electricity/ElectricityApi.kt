package com.fengkao.timetable.data.electricity

import com.fengkao.timetable.data.net.SharedHttp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Base64
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec
import kotlin.random.Random

const val SCHOOL_CODE_ZZNU = "510"
const val DEFAULT_ELECTRICITY_BASE_URL = "https://xqh5.17wanxiao.com"
const val DEFAULT_ELECTRICITY_COMMAND = "JBSWaterElecService"
const val ALT_ELECTRICITY_COMMAND = "OWNWaterElecService"

class ElectricityApi(
    private val client: OkHttpClient = defaultElectricityClient(),
    private val baseUrl: String = DEFAULT_ELECTRICITY_BASE_URL,
) {
    fun fetch(account: String, command: String = DEFAULT_ELECTRICITY_COMMAND): String =
        post("getbindroom", JSONObject().put("account", account), account, command)

    fun roomDetail(
        account: String,
        roomVerify: String,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): String = post(
        "h5_getstuindexpage",
        JSONObject()
            .put("roomverify", roomVerify)
            .put("timestamp", timestamp17()),
        account.ifBlank { FALLBACK_QUERY_ACCOUNT },
        command,
        preserveTimestamp = true,
    )

    fun zones(account: String, command: String = DEFAULT_ELECTRICITY_COMMAND): String =
        post("getzonelist", JSONObject(), account.ifBlank { FALLBACK_QUERY_ACCOUNT }, command)

    fun builds(account: String, zoneId: Int, command: String = DEFAULT_ELECTRICITY_COMMAND): String =
        post("getbuildlist", JSONObject().put("zoneid", zoneId), account.ifBlank { FALLBACK_QUERY_ACCOUNT }, command)

    fun floors(account: String, buildId: Int, command: String = DEFAULT_ELECTRICITY_COMMAND): String =
        post("getfloorlist", JSONObject().put("buildid", buildId), account.ifBlank { FALLBACK_QUERY_ACCOUNT }, command)

    fun rooms(account: String, floorId: Int, command: String = DEFAULT_ELECTRICITY_COMMAND): String =
        post("getroomnumlist", JSONObject().put("floorid", floorId), account.ifBlank { FALLBACK_QUERY_ACCOUNT }, command)

    fun bindRoom(
        account: String,
        zoneId: Int,
        buildId: Int,
        floorId: Int,
        roomNum: Int,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): String = post(
        "bindroom",
        JSONObject()
            .put("zoneid", zoneId)
            .put("buildid", buildId)
            .put("floorid", floorId)
            .put("roomnum", roomNum),
        account,
        command,
    )

    fun unbindRoom(
        account: String,
        roomVerify: String,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): String = post(
        "unbindroom",
        JSONObject()
            .put("roomverifylist", roomVerify)
            .put("roomverify", roomVerify),
        account,
        command,
    )

    fun roomByAccount(
        account: String,
        accountNum: String,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
    ): String = post(
        "getroombyaccountnum",
        JSONObject().put("account_num", accountNum),
        account.ifBlank { FALLBACK_QUERY_ACCOUNT },
        command,
    )

    private fun post(
        method: String,
        param: JSONObject,
        account: String,
        command: String = DEFAULT_ELECTRICITY_COMMAND,
        preserveTimestamp: Boolean = false,
    ): String {
        val timestamp = System.currentTimeMillis().toString()
        val randomStr = randomString(10)
        param.put("cmd", method)
        param.put("account", account)
        if (!preserveTimestamp || !param.has("timestamp")) {
            param.put("timestamp", timestamp)
        }
        val key = requestKey(timestamp, randomStr)
        val plainEnvelope = JSONObject()
            .put("param", param.toString())
            .put("customercode", SCHOOL_CODE_ZZNU)
            .put("method", method)
            .put("command", command)
            .toString()
        val form = FormBody.Builder()
            .add(ENCRYPTED_DATA_FIELD, encrypt(plainEnvelope, key))
            .add("randomStr", randomStr)
            .add("timestamp", timestamp)
            .add("method", method)
            .build()
        val request = Request.Builder()
            .url(baseUrl.trimEnd('/') + SERVLET_PATH)
            .header("User-Agent", WANXIAO_USER_AGENT)
            .header("Accept", "application/json, text/plain, */*")
            .header("Origin", DEFAULT_ELECTRICITY_BASE_URL)
            .header("X-Requested-With", "com.newcapec.mobile.ncp")
            .header("Referer", "https://xqh5.17wanxiao.com/userwaterelecmini/index.html")
            .post(form)
            .build()
        return client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("宿舍电费接口暂时不可用")
            val raw = response.body?.string()?.takeIf { it.isNotBlank() }
                ?: throw IOException("宿舍电费接口返回为空")
            decryptEnvelope(raw)
        }
    }

    private fun decryptEnvelope(raw: String): String {
        val root = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return raw
        }
        // 完美校园现使用 jmData，兼容仍返回 encryptData 的旧响应。
        val encrypted = (root.opt(ENCRYPTED_DATA_FIELD) as? String)
            ?.takeIf { it.isNotBlank() } ?: root.optString("encryptData")
        if (encrypted.isBlank()) return raw
        val timestamp = root.optString("timestamp")
        val randomStr = root.optString("randomStr")
        val clear = try {
            decrypt(encrypted, requestKey(timestamp, randomStr))
        } catch (_: Exception) {
            return raw
        }
        val envelope = try {
            JSONObject(clear)
        } catch (_: Exception) {
            return clear
        }
        if (envelope.optString("result_") != "true") return clear
        return when (val body = envelope.opt("body")) {
            is String -> body
            is JSONObject -> body.toString()
            null -> clear
            else -> clear
        }
    }

    private fun requestKey(timestamp: String, randomStr: String): String {
        var n = 0
        for (c in timestamp) {
            if (c.isDigit()) n = (10 * n + (c - '0')) % 8
        }
        val prefix = if (n % 2 == 1) timestamp.take(6) else timestamp.takeLast(6)
        return (prefix + randomStr).take(16)
    }

    private fun randomString(length: Int): String {
        val alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        return buildString(length) {
            repeat(length) { append(alphabet[Random.nextInt(alphabet.length)]) }
        }
    }

    private fun encrypt(value: String, key: String): String {
        val cipher = Cipher.getInstance("AES/ECB/PKCS5Padding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key.toByteArray(Charsets.UTF_8), "AES"))
        return Base64.getEncoder().encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)))
    }

    private fun decrypt(value: String, key: String): String {
        val cipher = Cipher.getInstance("AES/ECB/PKCS5Padding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key.toByteArray(Charsets.UTF_8), "AES"))
        return String(cipher.doFinal(Base64.getDecoder().decode(value)), Charsets.UTF_8)
    }

    private fun timestamp17(): String =
        Instant.now().atZone(SHANGHAI_ZONE).format(TS17_FMT) + "000"

    private companion object {
        const val SERVLET_PATH = "/smartWaterAndElectricityService/SWAEEncryptServlet"
        const val ENCRYPTED_DATA_FIELD = "jmData"
        const val FALLBACK_QUERY_ACCOUNT = "00000000"
        const val WANXIAO_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Version/4.0 Chrome/127.0.0.0 Mobile Safari/537.36 Wanxiao/5.8.6"
        val SHANGHAI_ZONE: ZoneId = ZoneId.of("Asia/Shanghai")
        val TS17_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMddHHmmss")
    }
}

private fun defaultElectricityClient(): OkHttpClient = SharedHttp.base.newBuilder()
    .connectTimeout(10, TimeUnit.SECONDS)
    .readTimeout(20, TimeUnit.SECONDS)
    .callTimeout(25, TimeUnit.SECONDS)
    .retryOnConnectionFailure(false)
    .build()
