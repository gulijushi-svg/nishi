package com.fengkao.timetable.data.pickup.platform.taobao

import com.fengkao.timetable.data.pickup.model.CodeType
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.StationRequirement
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

    @Test fun classifyExplicitOfficialStepsEvenWhenThereIsAnOldCode() {
        val flags = mapOf(
            "\"needBindPhone\":\"True\"" to StationRequirement.MOBILE,
            "\"needAuth\":1" to StationRequirement.AUTHORIZATION,
            "\"needVerify\":\"1\"" to StationRequirement.VERIFICATION,
            "\"errorCode\":\"WayBill-5026\"" to StationRequirement.PROFILE,
            "\"errorMsg\":\"手淘用户不存在\"" to StationRequirement.PROFILE,
        )
        for ((flag, expected) in flags) {
            val reply = Json.parseToJsonElement(
                """{"data":{"data":{"identityCode":"SAMPLE-001","model":{$flag,"identityCode":"OLD-001","expireTime":30}}}}""",
            ).jsonObject
            for (parser in listOf(CainiaoIdentity::parse, CainiaoIdentity::parseTaobao)) {
                val cause = runCatching { parser(reply, 0L) }.exceptionOrNull()
                assertEquals(expected, (cause as? PlatformError.NeedActivate)?.requirement)
                assertFalse(cause?.message.orEmpty().contains("OLD-001"))
            }
        }
    }

    @Test fun ambiguousFlagsDoNotExposeASuspectCodeOrAssertVerificationIsRequired() {
        val e = runCatching {
            parse("""{"model":{"certificated":false,"weakCertificated":"0","xnCertificated":0,"identityCode":"OLD-001","expireTime":30}}""")
        }.exceptionOrNull()
        assertEquals(StationRequirement.CHECK_WEB, (e as? PlatformError.NeedActivate)?.requirement)
        assertFalse(e?.message.orEmpty().contains("OLD-001"))
    }

    @Test fun issuedBarcodeWithPositiveLifetimeIsNotHiddenByChannelFlagsAlone() {
        val flags = """"certificated":false,"weakCertificated":0,"xnCertificated":"0""""
        val payload = """{"data":{"success":true,"model":{$flags,"identityCode":"CSDEMO0123456789TEST","expireTime":"1440"}}}"""
        val result = parse(payload)
        assertEquals("CSDEMO0123456789TEST", result.content)
        assertEquals(1_440_100L, result.expireAt)
        assertEquals(CodeType.BARCODE, result.type)
        val nonCs = parse("""{"data":{"success":true,"model":{$flags,"identityCode":"CNDEMO0123456789TEST","expireTime":"600"}}}""")
        assertEquals("CNDEMO0123456789TEST", nonCs.content)
        assertEquals(600_100L, nonCs.expireAt)
        assertEquals(CodeType.BARCODE, nonCs.type)
        for (negative in listOf("needVerify", "needLogin", "needAuth", "needBindPhone")) {
            val blocked = payload.replace("\"success\":true", "\"success\":true,\"$negative\":true")
            val e = runCatching { parse(blocked) }.exceptionOrNull()
            assertTrue(e is PlatformError.NeedActivate || e is PlatformError.NeedRelogin)
        }
        assertTrue(runCatching { parse(payload.replace("\"success\":true", "\"success\":false")) }
            .exceptionOrNull() is PlatformError.ParseFailed)
    }

    @Test fun webOnlyStatusDoesNotSubstituteOrGuessACode() {
        val flags = """"certificated":false,"weakCertificated":0,"xnCertificated":false"""
        for (rest in listOf(
            """"identityCode":"CSDEMO0123456789TEST"""",
            """"identityCode":"CSDEMO0123456789TEST","expireTime":0""",
            """"identityCode":"CSDEMO*******TEST","expireTime":120""",
            """"identityCode":12345678901,"expireTime":120""",
            """"mobile":"10000001234","expireTime":120""",
        )) {
            val e = runCatching { parse("""{"model":{$flags,$rest}}""") }.exceptionOrNull()
            assertEquals(StationRequirement.CHECK_WEB, (e as? PlatformError.NeedActivate)?.requirement)
        }
    }

    @Test fun explicitChallengeHasPriorityOverAmbiguousFlags() {
        val flags = """"certificated":false,"weakCertificated":false,"xnCertificated":false"""
        val e = runCatching {
            parse("""{"needVerify":true,"model":{$flags,"identityCode":"OLD-001","expireTime":30}}""")
        }.exceptionOrNull()
        assertEquals(StationRequirement.VERIFICATION, (e as? PlatformError.NeedActivate)?.requirement)
    }

    @Test fun probeRejectsExpiredSessionFirstAndDoesNotTreatMissingCodesAsMissingRegistration() {
        fun probe(body: String) = runCatching {
            CainiaoIdentity.checkAccess(Json.parseToJsonElement(body).jsonObject)
        }.exceptionOrNull()
        assertNull(probe("""{"data":{"time":100}}"""))
        assertTrue(probe("""{"data":{"success":false}}""") is PlatformError.ParseFailed)
        assertTrue(probe("""{"needBindPhone":true,"data":{"data":{"needLogin":true}}}""") is PlatformError.NeedRelogin)
        assertTrue(probe("""{"data":{"code":"waybill-5026"}}""") is PlatformError.NeedActivate)
        for (payload in listOf("{}", """{"success":true}""", """{"errorMsg":"temporary error"}""")) {
            assertTrue(runCatching { parse(payload) }.exceptionOrNull() is PlatformError.ParseFailed)
        }
    }

    @Test fun topLevelFailureWinsOverNestedData() {
        val response = Json.parseToJsonElement("""{"success":"False","data":{"model":$model}}""").jsonObject
        assertTrue(runCatching { CainiaoIdentity.parse(response, 0) }.exceptionOrNull() is PlatformError.ParseFailed)
    }
}
