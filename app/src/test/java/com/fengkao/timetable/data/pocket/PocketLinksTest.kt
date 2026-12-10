package com.fengkao.timetable.data.pocket

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
        assertNull(PocketLinks.activityId("http://h5.pocketuni.net/share/activityDetail?activityId=392549955928069"))
    }

    @Test fun openInAppLinkUsesTheEventId() {
        val ext = URLEncoder.encode(
            """{"redirect_url":"","relation_id":"392549955928069","redirect_type":"event"}""",
            Charsets.UTF_8,
        )
        assertEquals(
            392549955928069L,
            PocketLinks.activityId("puapp://pocketuni.net/share?param=ignored&ExtPar=$ext"),
        )
        assertNull(
            PocketLinks.activityId(
                "puapp://pocketuni.net/share?ExtPar=" + URLEncoder.encode(
                    """{"relation_id":"99","redirect_type":"tribe"}""",
                    Charsets.UTF_8,
                ),
            ),
        )
    }

    @Test fun encodedParamFallsBackToTheShareUrl() {
        val payload = URLEncoder.encode(
            Base64.getEncoder().encodeToString("""{"url":"$share"}""".toByteArray()),
            Charsets.UTF_8,
        )
        assertEquals(392549955928069L, PocketLinks.activityId("puapp://pocketuni.net/share?param=$payload"))
    }
}
