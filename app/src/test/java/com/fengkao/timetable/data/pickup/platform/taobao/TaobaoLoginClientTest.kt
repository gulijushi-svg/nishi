package com.fengkao.timetable.data.pickup.platform.taobao

import com.fengkao.timetable.data.pickup.SessionRepository
import com.fengkao.timetable.data.pickup.model.Platform
import com.fengkao.timetable.data.pickup.model.PlatformError
import com.fengkao.timetable.data.pickup.model.StationRequirement
import com.fengkao.timetable.data.pickup.storage.PickupCredentialStore
import com.fengkao.timetable.data.pickup.storage.SavedCredential
import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import java.util.ArrayDeque

/** 用应用拦截器返回离线响应，不访问平台或发送短信。 */
class TaobaoLoginClientTest {
    private data class Reply(
        val body: String,
        val cookies: List<String> = emptyList(),
        val location: String? = null,
        val status: Int = if (location == null) 200 else 302,
    )

    private class Fixture(vararg replies: Reply, sms: Boolean = true) {
        val requests = mutableListOf<okhttp3.Request>()
        private val queue = ArrayDeque((if (sms) listOf(
            Reply("""{"csrfId":"1234abcd"}""", listOf("step=one; Secure")),
            Reply("""{"hasError":false,"content":{"data":{"smsToken":"fake"}}}"""),
        ) else emptyList()) + replies)
        private val http = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            requests += request
            val reply = queue.removeFirst()
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(reply.status).message("fixture")
                .body(reply.body.toResponseBody())
                .apply {
                    reply.cookies.forEach { addHeader("Set-Cookie", it) }
                    reply.location?.let { addHeader("Location", it) }
                }.build()
        }.build()
        val client = TaobaoLoginClient(http)
        val adapter = TaobaoAdapter(http)

        suspend fun signIn(code: String = "0123"): SmsLoginOutcome {
            client.sendSms("test-phone")
            return client.login("test-phone", code)
        }
    }

    private val verified = listOf("cookie2=test-only; Secure", "unb=test-only; Secure")

    @Test fun webLoginAndVerificationAcceptCompactOrSpacedCookieHeaders() {
        val header = "cookie2=test==;unb=first;  unb=updated; invalid; =ignored; "
        val fromPage = TaobaoCookieStore.parse(header)
        assertEquals("cookie2=test==; unb=updated", fromPage.header())
        val client = Fixture().client
        client.cookies["step"] = "one"
        client.cookies["unb"] = "old"
        val merged = client.mergeWebviewCookies(header)
        assertEquals("one", merged["step"])
        assertEquals(fromPage["unb"], merged["unb"])
        assertEquals(fromPage["cookie2"], merged["cookie2"])
        assertEquals(merged.header(), TaobaoCookieStore.parse(merged.header()).header())
    }

    @Test fun bothMarkersAreRequiredAndBusinessErrorsAreNotLeaked() = runTest {
        val ok = Fixture(Reply("""{"loginResult":"success"}""", verified))
        assertTrue(ok.signIn() is SmsLoginOutcome.Done)
        assertEquals(3, ok.requests.size)
        assertEquals("step=one", ok.requests.last().header("Cookie"))
        val missing = Fixture(Reply("""{"hasError":false}""", verified.take(1)))
        val error = runCatching { missing.signIn() }.exceptionOrNull() as TaobaoLoginException
        assertEquals(TaobaoLoginIssue.INCOMPLETE, error.issue)
        for ((hint, issue) in mapOf(
            "验证码已过期" to TaobaoLoginIssue.CODE_EXPIRED,
            "验证码不正确" to TaobaoLoginIssue.CODE_INVALID,
            "获取次数已达上限" to TaobaoLoginIssue.RATE_LIMIT,
            "需要安全验证" to TaobaoLoginIssue.VERIFY_ON_WEB,
        )) {
            val f = Fixture(Reply("""{"hasError":false,"content":{"data":{"titleMsg":"$hint private-value"}}}"""))
            val ex = runCatching { f.signIn() }.exceptionOrNull() as TaobaoLoginException
            assertEquals(issue, ex.issue)
            assertFalse(ex.issue.prompt.contains("private-value"))
            assertFalse(ex.message.orEmpty().contains("private-value"))
        }
    }

    @Test fun nestedFailureIsNotHiddenByTopLevelSuccessOrTreatedAsBadSms() = runTest {
        val failed = Fixture(Reply("""{"success":true,"content":{"data":{"success":false,"errorMsg":"请完成安全校验"}}}""", verified))
        val e = runCatching { failed.signIn() }.exceptionOrNull() as TaobaoLoginException
        assertEquals(TaobaoLoginIssue.VERIFY_ON_WEB, e.issue)
        val success = Fixture(Reply("""{"content":{"data":{"titleMsg":"成功","loginResult":"success"}}}""", verified))
        assertTrue(success.signIn() is SmsLoginOutcome.Done)
    }

    @Test fun malformedCodeNeverSubmitsLogin() = runTest {
        val f = Fixture()
        val error = runCatching { f.signIn("123456") }.exceptionOrNull() as TaobaoLoginException
        assertEquals(TaobaoLoginIssue.CODE_FORMAT, error.issue)
        assertEquals(2, f.requests.size)
    }

    @Test fun escapedRedirectAndRelativeLocationAreConsumedOnlyOnce() = runTest {
        val f = Fixture(
            Reply("""{"hasError":false,"content":{"data":{"redirectUrl":"https:\/\/passport.taobao.com\/first?a=1\u0026b=2"}}}"""),
            Reply("", verified.take(1), "/finish"),
            Reply("done", verified.drop(1)),
        )
        assertTrue(f.signIn() is SmsLoginOutcome.Done)
        assertEquals(5, f.requests.size)
        assertEquals("2", f.requests[3].url.queryParameter("b"))
        assertEquals("/finish", f.requests.last().url.encodedPath)
        assertTrue(f.requests.last().header("Cookie").orEmpty().contains("cookie2=test-only"))
    }

    @Test fun verificationPageMustBeCompletedByUser() = runTest {
        val f = Fixture(Reply("", location = "https://passport.taobao.com/iv/verify_modes.htm"))
        assertTrue(f.signIn() is SmsLoginOutcome.RiskCheck)
        assertEquals(3, f.requests.size)
        val second = Fixture(Reply("""{"redirectUrl":"/verify"}"""), Reply("window.ivModel = {}"))
        assertTrue(second.signIn() is SmsLoginOutcome.RiskCheck)
        assertEquals(4, second.requests.size)
    }

    @Test fun rejectsForeignOrLoopingRedirectsAndUnexpectedResponses() = runTest {
        for (location in listOf("https://example.org/form", "http://login.m.taobao.com/form", "//fake.taobao.com.example.org/")) {
            val f = Fixture(Reply("", location = location))
            val error = runCatching { f.signIn() }.exceptionOrNull() as TaobaoLoginException
            assertEquals(TaobaoLoginIssue.VERIFY_ON_WEB, error.issue)
            assertEquals(3, f.requests.size)
        }
        val loop = Fixture(Reply("", location = "/a"), Reply("", location = "/a"))
        assertTrue(runCatching { loop.signIn() }.exceptionOrNull() is TaobaoLoginException)
        assertEquals(4, loop.requests.size)
        val malformed = Fixture(Reply("<html>not a login response</html>"))
        val error = runCatching { malformed.signIn() }.exceptionOrNull() as TaobaoLoginException
        assertEquals(TaobaoLoginIssue.UNSUPPORTED_RESPONSE, error.issue)
    }

    @Test fun accountSelectionCarriesOnlyTheChosenOptionAndDoesNotRepeatTheFinalPage() = runTest {
        val f = Fixture(
            Reply("""{"hasError":false,"content":{"redirectUrl":"/multiAccountSelect.htm"}}"""),
            Reply("""window.viewData = {"mutiAccountDOS":[{"uniqId":"one&two","taobaoNick":"sample"}],"returnUrl":"https://passport.taobao.com/continue.htm?test=1"}"""),
            Reply("done", verified),
        )
        val selection = f.signIn() as SmsLoginOutcome.NeedSelectAccount
        assertEquals("sample", selection.accounts.single().nick)
        assertTrue(runCatching { f.client.selectAccount("unknown") }.isFailure)
        assertTrue(f.client.selectAccount(selection.accounts.single().uniqId) is SelectOutcome.Done)
        assertEquals("one&two", f.requests.last().url.queryParameter("uniqId"))
        assertEquals(5, f.requests.size)
        assertTrue(f.client.pendingAccounts.isEmpty())
    }

    private val alive = Reply("""{"ret":["SUCCESS::ok"],"data":{"time":123}}""")
    private val expired = Reply("""{"ret":["FAIL_SYS_SESSION_EXPIRED::expired"]}""")
    private val syntheticHeader = "cookie2=sample;unb=demo"
    private val tb = Platform.TAOBAO

    private class LocalSession : PickupCredentialStore {
        var saved: SavedCredential? = null
        override fun load(platform: String) = saved?.takeIf { it.platform == platform }
        override fun save(cred: SavedCredential) { saved = cred }
        override fun clear(platform: String) { saved = null }
    }

    @Test fun webLoginThenExplicitStationSelectionAndReturnShareOneVerifiedSession() = runTest {
        val fixture = Fixture(
            alive,
            Reply("""{"ret":["FAIL_BIZ::waybill-5026 手淘用户不存在"]}"""),
            Reply("""{"ret":["SUCCESS::ok"],"data":{"data":{"needBindPhone":true}}}"""),
            Reply("""{"ret":["SUCCESS::ok"],"data":{"model":{"identityCode":"DEMO-001","expireTime":30}}}"""),
            sms = false,
        )
        val session = SessionRepository(LocalSession(), backgroundScope)
        session.upsert(fixture.adapter.completeWebViewLogin(syntheticHeader))
        val cred = session.credentials.value.getValue(tb)
        assertEquals(1, fixture.requests.size)
        val missing = runCatching { fixture.adapter.fetchIdentityCode(cred) }.exceptionOrNull()
        assertEquals(StationRequirement.PROFILE, (missing as? PlatformError.NeedActivate)?.requirement)
        val mobile = runCatching { fixture.adapter.fetchCainiaoOutbound(cred) }.exceptionOrNull()
        assertEquals(StationRequirement.MOBILE, (mobile as? PlatformError.NeedActivate)?.requirement)
        assertTrue(session.loginStates.value.getValue(tb).loggedIn)
        assertEquals("DEMO-001", fixture.adapter.fetchCainiaoOutbound(cred).content)
        assertEquals(4, fixture.requests.size)
        assertTrue(fixture.requests.all { it.header("Cookie").orEmpty().contains("unb=demo") })
    }

    @Test fun failedWebAccountSwitchNeverReplacesTheExistingLogin() = runTest {
        for (probe in listOf(expired, Reply("""{"ret":["SUCCESS"],"data":{"needLogin":true}}"""),
            Reply("""{"ret":["SUCCESS"],"data":{"success":false}}"""), Reply("busy", status = 429))) {
            val fixture = Fixture(alive, probe, sms = false)
            val storage = LocalSession()
            val session = SessionRepository(storage, backgroundScope)
            session.upsert(fixture.adapter.completeWebViewLogin(syntheticHeader))
            val previous = storage.saved
            val result = runCatching {
                session.upsert(fixture.adapter.completeWebViewLogin("cookie2=other;unb=other"))
            }
            assertTrue(result.isFailure)
            assertSame(previous, storage.saved)
            assertTrue(session.loginStates.value.getValue(tb).loggedIn)
            assertFalse(result.exceptionOrNull()?.message.orEmpty().contains("other"))
        }
    }

    @Test fun singleAccountSmsVerifiesBeforeReturningAndDoesNotReuseTheCode() = runTest {
        for (probe in listOf(expired, alive)) {
            val fixture = Fixture(Reply("""{"success":true}""", verified), probe)
            val adapter = fixture.adapter
            adapter.sendSmsCode("test-phone")
            assertTrue(adapter.hasPendingSms)
            val result = runCatching { adapter.smsLogin("test-phone", "0123") }
            assertEquals(probe == alive, result.getOrNull() is TaobaoAdapter.SmsLoginResult.Done)
            assertFalse(adapter.hasPendingSms)
            assertTrue(runCatching { adapter.smsLogin("test-phone", "0123") }.isFailure)
            assertEquals(4, fixture.requests.size)
        }
    }

    @Test fun multiAccountChoiceStillRequiresPlatformVerification() = runTest {
        val f = Fixture(
            Reply("""{"hasError":false,"content":{"redirectUrl":"/multiAccountSelect.htm"}}"""),
            Reply("""window.viewData = {"mutiAccountDOS":[{"uniqId":"one","taobaoNick":"sample"}],"returnUrl":"https://passport.taobao.com/continue.htm?test=1"}"""),
            Reply("done", verified), expired,
        )
        f.adapter.sendSmsCode("test-phone")
        val choice = f.adapter.smsLogin("test-phone", "0123") as TaobaoAdapter.SmsLoginResult.NeedSelect
        assertEquals(4, f.requests.size)
        val e = runCatching { f.adapter.selectAccount(choice.accounts.single().uniqId) }.exceptionOrNull()
        assertEquals(TaobaoLoginIssue.SESSION_EXPIRED, (e as? TaobaoLoginException)?.issue)
        assertEquals(6, f.requests.size)
        assertFalse(f.adapter.hasPendingSms)
    }

    @Test fun dismissingVerificationDiscardsOnlyThePendingAttempt() = runTest {
        val f = Fixture(Reply("", location = "https://passport.taobao.com/iv/verify_modes.htm"))
        f.adapter.sendSmsCode("test-phone")
        assertTrue(f.adapter.smsLogin("test-phone", "0123") is TaobaoAdapter.SmsLoginResult.RiskCheck)
        f.adapter.discardPendingLogin()
        assertTrue(runCatching { f.adapter.completeRiskCheck(syntheticHeader) }.isFailure)
        assertTrue(f.adapter.pendingAccounts.isEmpty())
        assertFalse(f.adapter.hasPendingSms)
        assertEquals(3, f.requests.size)
    }

    @Test fun explicitStationConsentBlocksStaleParcelListsAndStopsFurtherLookups() = runTest {
        val denied = Reply("""{"ret":["SUCCESS"],"data":{"data":{"needAuth":true,"stationPackageAssembleList":[]}}}""")
        val fixture = Fixture(alive, denied, denied, sms = false)
        val credential = fixture.adapter.completeWebViewLogin(syntheticHeader)
        val listError = runCatching { fixture.adapter.fetchExpressList(credential, 1) }.exceptionOrNull()
        assertEquals(StationRequirement.AUTHORIZATION, (listError as? PlatformError.NeedActivate)?.requirement)
        assertEquals(2, fixture.requests.size)
        val lookupError = runCatching {
            fixture.adapter.lookupWaybill(credential, "SF123456789012", listChecked = true)
        }.exceptionOrNull()
        assertEquals(StationRequirement.AUTHORIZATION, (lookupError as? PlatformError.NeedActivate)?.requirement)
        assertEquals(3, fixture.requests.size)
    }
}
