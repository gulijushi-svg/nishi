package com.fengkao.timetable.data.xuexitong

import com.fengkao.timetable.data.nishi.NishiDomain
import com.fengkao.timetable.data.nishi.NishiRollout
import com.fengkao.timetable.generated.xuexitong.NoticeCategory as GenNoticeCategory
import com.fengkao.timetable.generated.xuexitong.NoticeMergeResult as GenNoticeMergeResult
import com.fengkao.timetable.generated.xuexitong.XuexitongNotice as GenXuexitongNotice
import com.fengkao.timetable.generated.xuexitong.mergeNotices as genMergeNotices

internal data class NoticeMergeResult(
    val notices: List<XuexitongNotice>,
    val newUnread: List<XuexitongNotice>,
    val unreadCount: Int,
)

/**
 * 把「本次抓取」与「本地历史」合并，找出需要推送的新未读。
 * 首次抓取只建立基线，不把历史未读当成新通知。
 */
internal fun mergeNotices(
    fetched: List<XuexitongNotice>,
    old: List<XuexitongNotice>,
    locallyRead: Set<String>,
    firstBaseline: Boolean,
    limit: Int = 200,
    archived: Set<String> = emptySet(),
): NoticeMergeResult = NishiRollout.execute(
    domain = NishiDomain.XUEXITONG,
    native = { mergeNoticesNative(fetched, old, locallyRead, firstBaseline, limit, archived) },
    generated = {
        genMergeNotices(
            fetched = fetched.map { it.toGenNotice() },
            old = old.map { it.toGenNotice() },
            locallyRead = locallyRead,
            firstBaseline = firstBaseline,
            limit = limit,
            archived = archived,
        ).toNativeMergeResult()
    },
)

private fun mergeNoticesNative(
    fetched: List<XuexitongNotice>,
    old: List<XuexitongNotice>,
    locallyRead: Set<String>,
    firstBaseline: Boolean,
    limit: Int,
    archived: Set<String>,
): NoticeMergeResult {
    val oldIds = old.mapTo(mutableSetOf()) { it.id }
    val fetchedIds = fetched.mapTo(mutableSetOf()) { it.id }
    val merged = (fetched + old.filter { it.id !in fetchedIds })
        .sortedWith(compareByDescending<XuexitongNotice> { it.timeMillis }.thenBy { it.id })
        .take(limit)
    val newUnread = if (firstBaseline) {
        emptyList()
    } else {
        fetched.filter { it.serverUnread && it.id !in oldIds && it.id !in locallyRead && it.id !in archived }
    }
    return NoticeMergeResult(
        notices = merged,
        newUnread = newUnread,
        unreadCount = merged.count { it.serverUnread && it.id !in locallyRead && it.id !in archived },
    )
}

private fun NoticeCategory.toGenCategory(): GenNoticeCategory = when (this) {
    NoticeCategory.HOMEWORK -> GenNoticeCategory.Homework
    NoticeCategory.SIGNIN -> GenNoticeCategory.Signin
    NoticeCategory.ANNOUNCEMENT -> GenNoticeCategory.Announcement
    NoticeCategory.OTHER -> GenNoticeCategory.Other
}

private fun GenNoticeCategory.toNativeCategory(): NoticeCategory = when (this) {
    GenNoticeCategory.Homework -> NoticeCategory.HOMEWORK
    GenNoticeCategory.Signin -> NoticeCategory.SIGNIN
    GenNoticeCategory.Announcement -> NoticeCategory.ANNOUNCEMENT
    GenNoticeCategory.Other -> NoticeCategory.OTHER
}

private fun XuexitongNotice.toGenNotice(): GenXuexitongNotice = GenXuexitongNotice(
    id = id,
    title = title,
    content = content,
    sender = sender,
    timeText = timeText,
    timeMillis = timeMillis,
    serverUnread = serverUnread,
    category = category.toGenCategory(),
    deadline = deadline,
    attachmentName = attachmentName,
    attachmentUrl = attachmentUrl,
    attachmentKind = attachmentKind,
    attachmentSize = attachmentSize,
)

private fun GenXuexitongNotice.toNativeNotice(): XuexitongNotice = XuexitongNotice(
    id = id,
    title = title,
    content = content,
    sender = sender,
    timeText = timeText,
    timeMillis = timeMillis,
    serverUnread = serverUnread,
    category = category.toNativeCategory(),
    deadline = deadline,
    attachmentName = attachmentName,
    attachmentUrl = attachmentUrl,
    attachmentKind = attachmentKind,
    attachmentSize = attachmentSize,
)

private fun GenNoticeMergeResult.toNativeMergeResult(): NoticeMergeResult = NoticeMergeResult(
    notices = notices.map { it.toNativeNotice() },
    newUnread = newUnread.map { it.toNativeNotice() },
    unreadCount = unreadCount,
)
