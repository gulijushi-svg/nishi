package com.fengkao.timetable.data.pickup.platform.taobao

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
    )

    private class Fixture(vararg replies: Reply) {
        val requests = mutableListOf<okhttp3.Request>()
        private val queue = ArrayDeque(listOf(
            Reply("""{"csrfId":"1234abcd"}""", listOf("step=one; Secure")),
            Reply("""{"hasError":false,"content":{"data":{"smsToken":"fake"}}}"""),
        ) + replies)
        val client = TaobaoLoginClient(OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            requests += request
            val reply = queue.removeFirst()
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(if (reply.location == null) 200 else 302).message("fixture")
                .body(reply.body.toResponseBody())
                .apply {
                    reply.cookies.forEach { addHeader("Set-Cookie", it) }
                    reply.location?.let { addHeader("Location", it) }
                }.build()
        }.build())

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
}
