package com.fengkao.timetable.data.pickup.platform.taobao

import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.*
import org.junit.Test

class CainiaoIdentityTest {
    private val model = """{"identityCode":"CS-SAMPLE-001","expireTime":"600"}"""
    private fun parse(data: String, now: Long = 100L) =
        CainiaoIdentity.parse(Json.parseToJsonElement("""{"data":$data}""").jsonObject, now)

    @Test fun taobaoDoesNotReplaceAnUnavailableQrWithAnotherCode() {
        fun qr(data: String) = CainiaoIdentity.parseTaobao(Json.parseToJsonElement("""{"data":$data}""").jsonObject, 100L)
        val code = qr("""{"data":{"identityCode":"XNST-SAMPLE-1"}}""")
        assertEquals(CodeType.QR, code.type)
        assertEquals("XNST-SAMPLE-1", code.content)
        assertEquals(180_100L, code.expireAt)
        for (invalid in listOf(
            """{"model":$model}""", """{"data":{"identityCode":true}}""",
            """{"data":{"phone":"12345678901","code":"OTHER-123"}}""",
            """{"data":{"identityCode":"XNST-****-1"}}""",
            """{"success":false,"data":{"identityCode":"XNST-SAMPLE-1"}}""",
        )) assertTrue(runCatching { qr(invalid) }.exceptionOrNull() is PlatformError.ParseFailed)
    }

    @Test fun bothEndpointsRespectNestedBindingErrorsBeforeAnyCachedCode() {
        for (flag in listOf("\"needBindPhone\":true", "\"errorCode\":\"waybill-5026\"")) {
            val response = Json.parseToJsonElement(
                """{"data":{"data":{$flag,"model":$model,"identityCode":"OLD-1234"}}}""",
            ).jsonObject
            assertTrue(runCatching { CainiaoIdentity.parseTaobao(response, 0) }.exceptionOrNull() is PlatformError.NeedActivate)
            assertTrue(runCatching { CainiaoIdentity.parse(response, 0) }.exceptionOrNull() is PlatformError.NeedActivate)
        }
    }

    @Test fun usesOnlyTheExplicitOutboundCodeAndExpiresInSeconds() {
        val code = parse("""{"model":$model}""")
        assertEquals("CS-SAMPLE-001", code.content)
        assertEquals(Platform.TAOBAO, code.platform)
        assertEquals(CodeType.BARCODE, code.type)
        assertEquals(600_100L, code.expireAt)
        assertEquals(code, parse("""{"data":{"model":${JsonPrimitive(model)}}}"""))
        assertEquals(code, parse(JsonPrimitive("""{"model":$model}""").toString()))
    }

    @Test fun noFallbackToOtherFieldsAndNoGuessedExpiration() {
        for (bad in listOf(
            """{"code":"OTHER-123","mobile":"10000000000","expireTime":300}""",
            """{"identityCode":"CS-SAMPLE-001"}""", """{"identityCode":null,"expireTime":300}""",
            """{"identityCode":"CS-SAMPLE-001","expireTime":0}""",
            """{"identityCode":"CS******88","expireTime":300}""",
            """{"identityCode":"CS-SAMPLE-001","expireTime":9999999999999}""",
            """{"identityCode":"CS-SAMPLE-001","expireTime":-3}""",
            """{"identityCode":"CS-SAMPLE-001","expireTime":0.1}""",
            """{"identityCode":"CS-SAMPLE-001","success":false,"expireTime":20}""",
            JsonPrimitive("malformed").toString(),
        )) {
            val error = runCatching { parse("""{"model":$bad}""") }.exceptionOrNull()
            assertTrue(error is PlatformError.ParseFailed)
            assertFalse(error?.message.orEmpty().contains("CS-SAMPLE"))
        }
        assertTrue(runCatching { parse("""{"model":$model}""", Long.MAX_VALUE) }.isFailure)
    }

    @Test fun requiresUserActionEvenIfAnOldCodeIsPresent() {
        for (flag in listOf("needBindPhone", "needVerify", "needAuth")) {
            val e = runCatching { parse("""{"$flag":true,"model":$model}""") }.exceptionOrNull()
            assertTrue(e is PlatformError.NeedActivate)
        }
        assertTrue(runCatching { parse("""{"needLogin":1}""") }.exceptionOrNull() is PlatformError.NeedRelogin)
        assertTrue(runCatching {
            parse("""{"model":{"certificated":0,"weakCertificated":0,"xnCertificated":0}}""")
        }.exceptionOrNull() is PlatformError.NeedActivate)
    }
}
