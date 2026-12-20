package com.fengkao.timetable.data.pocket

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.URLEncoder
import java.util.Base64

class PocketLinksTest {
    private val share = "https://h5.pocketuni.net/share/activityDetail?activityId=392549955928069&sid=204033791164416"

    @Test fun httpsShareLinkOpensThatActivity() {
        assertEquals(392549955928069L, PocketLinks.activityId(share))
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("https://h5.pocketuni.net/share/activityDetail/?activityId=392549955928069&sid=204033791164416"),
        )
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("http://h5.pocketuni.net/share/activityDetail?activityId=392549955928069"),
        )
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("https://h5.pocketuni.net/#/share/activityDetail?activityId=392549955928069&sid=204033791164416"),
        )
        assertEquals(392549955928069L, PocketLinks.activityId("  $share  "))
    }

    @Test fun schoolIdDoesNotChangeTheActivity() {
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("https://h5.pocketuni.net/share/activityDetail?sid=1&activityId=392549955928069"),
        )
    }

    @Test fun otherLinksAreIgnored() {
        assertNull(PocketLinks.activityId(null))
        assertNull(PocketLinks.activityId(""))
        assertNull(PocketLinks.activityId("https://h5.pocketuni.net/share/activityDetail"))
        assertNull(PocketLinks.activityId("https://h5.pocketuni.net/share/activityDetail?activityId=0"))
        assertNull(PocketLinks.activityId("https://h5.pocketuni.net/share/activityDetail?activityId=12abc"))
        assertNull(PocketLinks.activityId("https://example.com/share/activityDetail?activityId=392549955928069"))
        assertNull(PocketLinks.activityId("https://h5.pocketuni.net/share/weibo?activityId=392549955928069"))
        assertNull(PocketLinks.activityId("nishi://other/activity/392549955928069"))
    }

    @Test fun openInAppLinkUsesTheEventId() {
        val ext = URLEncoder.encode(
            """{"redirect_url":"","relation_id":"392549955928069","redirect_type":"event"}""",
            "UTF-8",
        )
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("puapp://pocketuni.net/share?param=ignored&ExtPar=$ext"),
        )
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("puapp://pocketuni.net?ExtPar=$ext"),
        )
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("puapp://pocketuni.net/share?activityId=392549955928069"),
        )
        assertNull(
            PocketLinks.activityId(
                "puapp://pocketuni.net/share?ExtPar=" + URLEncoder.encode(
                    """{"relation_id":"99","redirect_type":"tribe"}""",
                    "UTF-8",
                ),
            ),
        )
    }

    @Test fun encodedParamFallsBackToTheShareUrl() {
        val payload = URLEncoder.encode(
            Base64.getUrlEncoder().withoutPadding().encodeToString("""{"url":"$share"}""".toByteArray()),
            "UTF-8",
        )
        assertEquals(392549955928069L, PocketLinks.activityId("puapp://pocketuni.net/share?param=$payload"))
    }

    @Test fun nishiAndXyhuiAndSharedTextExtractActivityId() {
        assertEquals(392549955928069L, PocketLinks.activityId("nishi://pocket/activity/392549955928069"))
        assertEquals(392549955928069L, PocketLinks.activityId("nishi://pocket?activityId=392549955928069"))
        assertEquals(392549955928069L, PocketLinks.activityId("xyhui://activity/392549955928069/99"))
        assertEquals(392549955928069L, PocketLinks.activityId("xyhui://event/392549955928069"))
        assertEquals(
            392549955928069L,
            PocketLinks.extractActivityId("【PU口袋校园】邀请你参加活动：$share，快来看看吧！"),
        )
        assertEquals(
            392549955928069L,
            PocketLinks.extractActivityId("点这里进泥石：nishi://pocket/activity/392549955928069。"),
        )
        assertNull(PocketLinks.extractActivityId("这里没有链接"))
    }

    @Test fun trustedWebUrlOnlyAllowsHttpsPocketUniHosts() {
        assertTrue(PocketLinks.isTrustedWebUrl("https://mobile.pocketuni.net/applyNew/#/"))
        assertTrue(PocketLinks.isTrustedWebUrl("https://class.pocketuni.net/#/tribe"))
        assertTrue(PocketLinks.isTrustedWebUrl("https://pocketuni.net/"))
        assertFalse(PocketLinks.isTrustedWebUrl("http://mobile.pocketuni.net/applyNew/#/"))
        assertFalse(PocketLinks.isTrustedWebUrl("https://evilpocketuni.net/steal"))
        assertFalse(PocketLinks.isTrustedWebUrl("https://evil.com/?next=https://class.pocketuni.net"))
        assertFalse(PocketLinks.isTrustedWebUrl("javascript:alert(1)"))
        assertFalse(PocketLinks.isTrustedWebUrl(""))
    }

    @Test fun sessionBridgeRequiresExactKnownOrigin() {
        for (url in listOf("https://other.pocketuni.net/", "https://class.pocketuni.net:444/",
            "https://user@class.pocketuni.net/", "https://class.pocketuni.net./", "https://class.pocketuni.net:/")) {
            assertFalse(PocketLinks.isTrustedWebUrl(url))
            assertFalse("SAMPLE_TOKEN" in classWebUrl(url, "SAMPLE_TOKEN", "s"))
        }
        assertTrue(PocketLinks.isTrustedWebUrl("https://h5.pocketuni.net:443/"))
    }
}
