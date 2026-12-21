import Foundation

public protocol PocketServicing: Sendable {
    func snapshot() -> PocketAccountSnapshot
    func bindStudent(_ studentId: String)
    func login(account: String, password: String) async throws -> PocketSmsChallenge?
    func loginSms(phone: String, code: String, username: String, sid: String, account: String, password: String) async throws
    func sendVerifyCode(phone: String) async throws
    func logout()
    func activities(page: Int, title: String) async throws -> PocketPage<PocketActivity>
    func activity(id: Int64) async throws -> PocketActivityDetail
    func notices(id: Int64, page: Int) async throws -> PocketPage<PocketNotice>
    func members(id: Int64, page: Int) async throws -> PocketPage<PocketMember>
    func signRecord(id: Int64) async throws -> PocketSignRecord
    func perform(id: Int64, event: String, reason: String, address: String, star: Int, content: String) async throws -> String
    func myActivities(type: Int, page: Int) async throws -> PocketPage<PocketActivity>
    func todo(name: String, page: Int) async throws -> PocketPage<PocketActivity>
    func collects(page: Int) async throws -> PocketPage<PocketActivity>
    func tribes(page: Int, title: String) async throws -> PocketPage<PocketTribe>
    func tribe(id: Int64) async throws -> PocketTribeDetail
    func joinTribe(id: Int64) async throws
    func cancelTribe(id: Int64) async throws
    func exitTribe(id: Int64) async throws
    func messages(page: Int) async throws -> PocketFeed
    func stats() async throws -> PocketStats
    func monthActivities(year: Int, month: Int, mine: Bool) async throws -> [PocketActivity]
    func canSign() async throws -> [PocketActivity]
    func scanSign(activityId: Int64, mid: String, signOut: Bool) async throws -> String
    func webSession() -> PocketWebSession
    func creditOverview() async throws -> PocketCreditOverview
    func creditCategories(puType: Int) async throws -> [PocketCreditCategory]
    func creditRecords(status: PocketCreditStatusTab, page: Int) async throws -> PocketPage<PocketCreditRecord>
    func creditRecordDetail(id: Int64, formId: Int64) async throws -> PocketCreditRecordDetail
    func creditForm(formId: Int64, applicationId: Int64?) async throws -> PocketCreditFormSchema
    func uploadCreditAttachment(filename: String, mimeType: String, data: Data) async throws -> PocketCreditAttachment
    func submitCreditApplication(_ submission: PocketCreditSubmission) async throws
    func deleteCreditRecord(id: Int64) async throws
    func searchCreditUsers(keyword: String) async throws -> [String]
}

public struct DemoPocketService: PocketServicing {
    public init() {}

    public func snapshot() -> PocketAccountSnapshot { PocketAccountSnapshot() }
    public func bindStudent(_ studentId: String) {}
    public func login(account: String, password: String) async throws -> PocketSmsChallenge? {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func loginSms(phone: String, code: String, username: String, sid: String, account: String, password: String) async throws {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func sendVerifyCode(phone: String) async throws {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func logout() {}
    public func activities(page: Int, title: String) async throws -> PocketPage<PocketActivity> {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func activity(id: Int64) async throws -> PocketActivityDetail {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func notices(id: Int64, page: Int) async throws -> PocketPage<PocketNotice> {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func members(id: Int64, page: Int) async throws -> PocketPage<PocketMember> {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func signRecord(id: Int64) async throws -> PocketSignRecord {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func perform(id: Int64, event: String, reason: String, address: String, star: Int, content: String) async throws -> String {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func myActivities(type: Int, page: Int) async throws -> PocketPage<PocketActivity> {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func todo(name: String, page: Int) async throws -> PocketPage<PocketActivity> {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func collects(page: Int) async throws -> PocketPage<PocketActivity> {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func tribes(page: Int, title: String) async throws -> PocketPage<PocketTribe> {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func tribe(id: Int64) async throws -> PocketTribeDetail {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func joinTribe(id: Int64) async throws { throw PocketError.message("演示模式不连接 PU 口袋") }
    public func cancelTribe(id: Int64) async throws { throw PocketError.message("演示模式不连接 PU 口袋") }
    public func exitTribe(id: Int64) async throws { throw PocketError.message("演示模式不连接 PU 口袋") }
    public func messages(page: Int) async throws -> PocketFeed { throw PocketError.message("演示模式不连接 PU 口袋") }
    public func stats() async throws -> PocketStats { throw PocketError.message("演示模式不连接 PU 口袋") }
    public func monthActivities(year: Int, month: Int, mine: Bool) async throws -> [PocketActivity] {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func canSign() async throws -> [PocketActivity] { [] }
    public func scanSign(activityId: Int64, mid: String, signOut: Bool) async throws -> String {
        throw PocketError.message("演示模式不连接 PU 口袋")
    }
    public func webSession() -> PocketWebSession { PocketWebSession() }

    public func creditOverview() async throws -> PocketCreditOverview {
        PocketCreditOverview(
            creditName: "素拓学分",
            laborCreditName: "劳动学分",
            laborName: "劳动教育",
            laborNameShort: "劳动",
            hasLabor: false,
            hasYoungMarx: false,
            realname: "演示同学",
            username: "20240001"
        )
    }

    public func creditCategories(puType: Int) async throws -> [PocketCreditCategory] {
        [
            PocketCreditCategory(
                id: 1,
                name: "社会实践类",
                forms: [
                    PocketCreditFormEntry(id: 103, name: "寒、暑期个人团队自主实践"),
                    PocketCreditFormEntry(id: 104, name: "大学生创新创业训练"),
                ]
            ),
            PocketCreditCategory(
                id: 2,
                name: "技能培训类",
                forms: [
                    PocketCreditFormEntry(id: 101, name: "团学履历"),
                    PocketCreditFormEntry(id: 102, name: "个人荣誉表彰"),
                    PocketCreditFormEntry(id: 105, name: "技能/资格证书"),
                ]
            ),
            PocketCreditCategory(
                id: 3,
                name: "竞赛成果类",
                forms: [
                    PocketCreditFormEntry(id: 106, name: "学科竞赛获奖"),
                ]
            ),
        ]
    }

    public func creditRecords(status: PocketCreditStatusTab, page: Int) async throws -> PocketPage<PocketCreditRecord> {
        guard page == 1 else {
            return PocketPage(items: [], count: 1, page: page, total: 1)
        }
        switch status {
        case .pending:
            return PocketPage(
                items: [
                    PocketCreditRecord(
                        id: 5001,
                        formId: 102,
                        name: "文明交通，共启新程",
                        categoryName: "技能培训类",
                        formName: "个人荣誉表彰",
                        puType: 0,
                        createdAt: "2026-12-11 12:11:54",
                        auditor: "信息科学与技术学院团总支书记张倩",
                        credit: "5",
                        semesterName: "2026-2027学年第一学期"
                    ),
                ],
                count: 1,
                page: 1,
                total: 1
            )
        case .approved, .rejected:
            return PocketPage(items: [], count: 0, page: 1, total: 1)
        }
    }

    public func creditRecordDetail(id: Int64, formId: Int64) async throws -> PocketCreditRecordDetail {
        PocketCreditRecordDetail(
            id: id,
            formId: formId == 0 ? 102 : formId,
            status: .pending,
            name: "文明交通，共启新程",
            categoryName: "技能培训类",
            formName: "个人荣誉表彰",
            createdAt: "2026-12-11 12:11:54",
            semesterLabel: "实践或获奖时间",
            semesterValue: "2026-2027学年第一学期",
            fields: [
                PocketCreditDetailField(id: "0", title: "获奖等级", valueText: "院级个人荣誉表彰（5）"),
                PocketCreditDetailField(id: "1", title: "情况说明", valueText: "参与文明交通志愿宣讲并获院级表彰。"),
            ],
            auditSteps: [
                PocketCreditAuditStep(
                    id: "0",
                    auditorName: "信息科学与技术学院团总支书记张倩",
                    statusName: "待审核",
                    stepName: "初审"
                ),
            ]
        )
    }

    public func creditForm(formId: Int64, applicationId: Int64?) async throws -> PocketCreditFormSchema {
        let isHonor = formId == 102
        let inputs: [PocketCreditInputSpec] = [
            PocketCreditInputSpec(
                id: 9001,
                name: isHonor ? "表彰级别" : "在校期间担任____并经相关单位考核合格",
                desc: "请按实际任职或表彰情况单选对应分档",
                kind: .singleChoice,
                required: true,
                options: [
                    PocketCreditChoiceOption(index: 0, name: "除团支书、班长外的团支部委员、班委会委员、校院两级学生组织干事", creditText: "4", creditNumber: 4),
                    PocketCreditChoiceOption(index: 1, name: "党支部委员、团支书、班长、学生社团负责人、年级团总支委员、院级学生组织各部负责人", creditText: "8", creditNumber: 8),
                    PocketCreditChoiceOption(index: 2, name: "校级学生组织各部负责人、院级学生组织主席团成员", creditText: "14", creditNumber: 14),
                    PocketCreditChoiceOption(index: 3, name: "校级学生组织主要负责人", creditText: "20", creditNumber: 20),
                ]
            ),
            PocketCreditInputSpec(
                id: 9002,
                name: "履历与工作说明",
                desc: "简述任职时间、主要职责与考核情况",
                kind: .textarea,
                required: false,
                minLength: 0,
                maxLength: 200
            ),
            PocketCreditInputSpec(
                id: 9003,
                name: "相关证明文件",
                desc: "支持上传聘书、获奖证书照片或 PDF 证明材料",
                kind: .attachments,
                required: false,
                maxAttachments: 5
            ),
        ]
        let prefill: PocketCreditEditPrefill? = applicationId.map { appId in
            PocketCreditEditPrefill(
                applicationId: appId,
                title: "文明交通，共启新程",
                semesterId: 20261,
                semesterName: "2026-2027学年第一学期",
                auditorId: 7001,
                fieldValues: [
                    9001: PocketCreditFieldValue(selectedOptionIndex: 0),
                    9002: PocketCreditFieldValue(text: "演示模式下预填的编辑内容。"),
                ]
            )
        }
        return PocketCreditFormSchema(
            formId: formId,
            name: isHonor ? "个人荣誉表彰" : "团学履历",
            requirementDesc: "同一学期兼多职的，最多可叠加计算一项最高任职学分；请上传盖章聘书或院系考核证明，便于审核老师核验。",
            baseCredit: "0",
            uniqueRangeLabel: "学期",
            puType: 0,
            titleLabel: "名称",
            titleHint: "20字以内",
            titleMaxLength: 20,
            semesterLabel: "实践或获奖时间",
            semesterHint: "实践或获奖时间",
            semesters: [
                PocketCreditSelectOption(id: 20261, name: "2026-2027学年第一学期"),
                PocketCreditSelectOption(id: 20252, name: "2025-2026学年第二学期"),
                PocketCreditSelectOption(id: 20251, name: "2025-2026学年第一学期"),
            ],
            inputs: inputs,
            auditorOrgs: [
                PocketCreditAuditorOrg(
                    id: 601,
                    name: "信息科学与技术学院",
                    auditors: [
                        PocketCreditAuditor(id: 7001, name: "信息科学与技术学院团总支书记张倩"),
                        PocketCreditAuditor(id: 7002, name: "信息科学与技术学院辅导员李明"),
                    ]
                ),
                PocketCreditAuditorOrg(
                    id: 602,
                    name: "校团委",
                    auditors: [
                        PocketCreditAuditor(id: 7003, name: "校团委审核老师王琳"),
                    ]
                ),
            ],
            prefill: prefill
        )
    }

    public func uploadCreditAttachment(filename: String, mimeType: String, data: Data) async throws -> PocketCreditAttachment {
        PocketCreditAttachment(id: Int64.random(in: 80000...89999), name: filename, url: "")
    }

    public func submitCreditApplication(_ submission: PocketCreditSubmission) async throws {
        _ = try pocketBuildCreditSubmitBody(submission)
    }

    public func deleteCreditRecord(id: Int64) async throws {}

    public func searchCreditUsers(keyword: String) async throws -> [String] {
        let trimmed = keyword.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }
        return ["演示同学（20240001）"]
    }
}

public final class PocketClient: PocketServicing, @unchecked Sendable {
    private struct Record: Codable {
        var session = PocketSession()
        var studentId = ""
        var password = ""
    }

    private let keychain: KeychainStoring?
    private let storageKey: String
    private let lutBase: String
    private let legacyBase: String
    private let session: URLSession
    private let lock = NSLock()
    private var record = Record()
    private var pendingSchool: PocketSchool?

    public init(
        keychain: KeychainStoring?,
        storageKey: String = KeychainKey.pocketRecord,
        lutBase: String = PocketIdentity.lutBase,
        legacyBase: String = PocketIdentity.legacyBase
    ) {
        self.keychain = keychain
        self.storageKey = storageKey
        self.lutBase = lutBase
        self.legacyBase = legacyBase
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 20
        configuration.timeoutIntervalForResource = 30
        self.session = URLSession(configuration: configuration)
        if let saved = keychain?.loadString(forKey: storageKey),
           let data = saved.data(using: .utf8),
           let decoded = try? JSONDecoder().decode(Record.self, from: data) {
            record = decoded
        }
    }

    public func snapshot() -> PocketAccountSnapshot {
        lock.lock()
        defer { lock.unlock() }
        return PocketAccountSnapshot(
            loggedIn: record.session.ready,
            studentId: record.studentId,
            realname: record.session.realname,
            userName: record.session.userName
        )
    }

    public func bindStudent(_: String) {
        // 教务学号只用来预填登录框。已经登录的 PU 账号可以和教务学号不同，这里不退出。
    }

    public func login(account: String, password: String) async throws -> PocketSmsChallenge? {
        let id = account.trimmingCharacters(in: .whitespacesAndNewlines)
        if id.isEmpty { throw PocketError.message("请填写 PU 口袋账号") }
        if password.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw PocketError.message("请输入 PU 口袋密码") }
        let school = try await resolveSchool()
        var candidate = PocketSession()
        candidate.schoolName = PocketIdentity.schoolName
        candidate.schoolGoId = school.id
        candidate.schoolCode = school.code
        guard let sid = Int64(school.id) else { throw PocketError.message("郑州师范学院的学校编号无效") }
        let body: [String: Any]
        if PocketIdentity.isPhone(id) {
            let resolved = (try? await post(session: candidate, path: "uc/active/phone", body: ["phone": id, "sid": NSNumber(value: sid)]))
                .map(pocketDigUsername) ?? ""
            body = pocketLoginBody(account: id, password: password, sid: sid, resolvedUserName: resolved)
        } else {
            body = pocketLoginBody(account: id, password: password, sid: sid)
        }
        let challenge = try pocketApplyLogin(&candidate, body: try await post(session: candidate, path: "uc/user/login", body: body))
        if let challenge {
            setPendingSchool(school)
            return challenge
        }
        await fillLegacyOauth(&candidate, account: id, password: password)
        guard candidate.ready else { throw PocketError.message("登录未完成，请重试") }
        store(session: candidate, studentId: id, password: password)
        return nil
    }

    public func loginSms(phone: String, code: String, username: String, sid: String, account: String, password: String) async throws {
        if code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw PocketError.message("请输入短信验证码") }
        let school: PocketSchool
        if let saved = currentPendingSchool() {
            school = saved
        } else {
            school = try await resolveSchool()
        }
        var candidate = PocketSession()
        candidate.schoolName = PocketIdentity.schoolName
        candidate.schoolGoId = school.id
        candidate.schoolCode = school.code
        let schoolId = Int64(sid.isEmpty ? candidate.schoolGoId : sid) ?? 0
        let body: [String: Any] = [
            "device": PocketIdentity.device,
            "type": 8,
            "sid": NSNumber(value: schoolId),
            "userName": username,
            "phone": phone,
            "code": code,
        ]
        let challenge = try pocketApplyLogin(&candidate, body: try await post(session: candidate, path: "uc/user/login", body: body))
        if challenge != nil { throw PocketError.message("需要再次短信验证") }
        let trimmedAccount = account.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedAccount.isEmpty && !password.isEmpty {
            await fillLegacyOauth(&candidate, account: trimmedAccount, password: password)
        }
        guard candidate.ready else { throw PocketError.message("登录未完成，请重试") }
        store(session: candidate, studentId: trimmedAccount, password: password)
    }

    public func sendVerifyCode(phone: String) async throws {
        if phone.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw PocketError.message("没有可用于验证的手机号") }
        _ = try pocketEnsureOk(try await post(session: currentSession(), path: "uc/active/verification/code", body: ["phone": phone, "codeType": 0]))
    }

    public func logout() {
        lock.lock()
        record = Record()
        pendingSchool = nil
        lock.unlock()
        keychain?.delete(forKey: storageKey)
    }

    public func activities(page: Int, title: String) async throws -> PocketPage<PocketActivity> {
        try await authed { session in
            var body: [String: Any] = ["page": page, "limit": 20]
            if !title.isEmpty { body["title"] = title }
            return try pocketParseActivities(try await self.post(session: session, path: "apis/activity/list", body: body))
        }
    }

    public func activity(id: Int64) async throws -> PocketActivityDetail {
        try await authed { session in
            try pocketParseActivityDetail(try await self.post(session: session, path: "apis/activity/info", body: ["id": NSNumber(value: id)]))
        }
    }

    public func notices(id: Int64, page: Int) async throws -> PocketPage<PocketNotice> {
        try await authed { session in
            try pocketParseNotices(try await self.post(session: session, path: "apis/activity/news/list", body: ["activityId": NSNumber(value: id), "page": page, "limit": 20]))
        }
    }

    public func members(id: Int64, page: Int) async throws -> PocketPage<PocketMember> {
        try await authed { session in
            try pocketParseMembers(try await self.post(session: session, path: "apis/activity/member", body: ["activityId": NSNumber(value: id), "page": page, "limit": 20]))
        }
    }

    public func signRecord(id: Int64) async throws -> PocketSignRecord {
        try await authed { session in
            try pocketParseSignRecord(try await self.post(session: session, path: "apis/activity/sign/result", body: ["activityId": NSNumber(value: id)]))
        }
    }

    public func perform(id: Int64, event: String, reason: String, address: String, star: Int, content: String) async throws -> String {
        try await authed(allowReplay: false) { session in
            switch event {
            case "join":
                return try self.okMessage(try await self.post(session: session, path: "apis/activity/join", body: ["activityId": NSNumber(value: id)]), fallback: "已报名")
            case "cancel":
                return try self.okMessage(try await self.post(session: session, path: "apis/activity/cancel", body: ["activityId": NSNumber(value: id)]), fallback: "已取消报名")
            case "cancel_apply":
                return try self.okMessage(try await self.post(session: session, path: "apis/activity/cancel/apply", body: ["activityId": NSNumber(value: id), "reason": reason]), fallback: "已取消申请")
            case "signIn", "signOut":
                let path = event == "signOut" ? "apis/activity/signOutGps" : "apis/activity/signInGps"
                let place = address.trimmingCharacters(in: .whitespacesAndNewlines)
                if place.isEmpty { throw PocketError.message("请先获取或填写签到地点") }
                return try self.okMessage(try await self.post(session: session, path: path, body: ["activityId": NSNumber(value: id), "signInAddress": place]), fallback: event == "signOut" ? "签退成功" : "签到成功")
            case "evaluate":
                _ = try pocketEnsureOk(try await self.post(session: session, path: "apis/activity/evaluate/add", body: ["activityId": NSNumber(value: id), "star": star, "content": content]))
                return "已提交评价"
            case "collect":
                _ = try pocketEnsureOk(try await self.post(session: session, path: "apis/activity/collect/add", body: ["activityId": NSNumber(value: id)]))
                return "已收藏"
            case "cancelCollect":
                _ = try pocketEnsureOk(try await self.post(session: session, path: "apis/activity/collect/del", body: ["activityId": NSNumber(value: id)]))
                return "已取消收藏"
            default:
                throw PocketError.message("这个操作暂时不能在泥石里完成")
            }
        }
    }

    public func myActivities(type: Int, page: Int) async throws -> PocketPage<PocketActivity> {
        try await authed { session in
            try pocketParseActivities(try await self.post(session: session, path: "apis/activity/myList/new", body: ["type": type, "page": page, "limit": 20]))
        }
    }

    public func todo(name: String, page: Int) async throws -> PocketPage<PocketActivity> {
        let encoded = name.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? name
        return try await authed { session in
            try pocketParseActivities(try await self.post(session: session, path: "apis/todo/\(encoded)", body: ["page": page, "limit": 20]))
        }
    }

    public func collects(page: Int) async throws -> PocketPage<PocketActivity> {
        try await authed { session in
            try pocketParseActivities(try await self.call(try self.lutRequest(session: session, path: "apis/activity/collect/list?page=\(page)&limit=20", method: "GET", body: nil)))
        }
    }

    public func tribes(page: Int, title: String) async throws -> PocketPage<PocketTribe> {
        try await authed { session in
            var body: [String: Any] = ["page": page, "limit": 20]
            if !title.isEmpty { body["title"] = title }
            return try pocketParseTribes(try await self.post(session: session, path: "apis/tribe/list", body: body))
        }
    }

    public func tribe(id: Int64) async throws -> PocketTribeDetail {
        try await authed { session in
            let info = try await self.post(session: session, path: "apis/tribe/info", body: ["tribeID": NSNumber(value: id)])
            let join = try? await self.post(session: session, path: "apis/tribe/joinInfo", body: ["tribeId": NSNumber(value: id)])
            return try pocketParseTribeDetail(infoBody: info, joinBody: join)
        }
    }

    public func joinTribe(id: Int64) async throws {
        try await authed { session in
            _ = try pocketEnsureOk(try await self.post(session: session, path: "apis/tribe/join", body: [
                "tribeID": NSNumber(value: id),
                "reason": "通过泥石申请加入",
                "hobby": "",
                "joinMsg": "",
                "allowAdjust": 1,
            ]))
        }
    }

    public func cancelTribe(id: Int64) async throws {
        try await authed { session in
            _ = try pocketEnsureOk(try await self.post(session: session, path: "apis/tribe/cancel", body: ["tribeId": NSNumber(value: id)]))
        }
    }

    public func exitTribe(id: Int64) async throws {
        try await authed { session in
            _ = try pocketEnsureOk(try await self.call(try self.lutRequest(session: session, path: "apis/tribe/exit/\(id)", method: "GET", body: nil)))
        }
    }

    public func messages(page: Int) async throws -> PocketFeed {
        try await authed { session in
            let system = try await self.post(session: session, path: "apis/msg/notify/list", body: ["page": page, "limit": 20])
            let school = try await self.post(session: session, path: "apis/msg/list", body: ["page": page, "limit": 20])
            return try pocketMergeMessages(system: system, school: school)
        }
    }

    public func monthActivities(year: Int, month: Int, mine: Bool) async throws -> [PocketActivity] {
        let range = pocketMonthEpochRange(year: year, month: month)
        return try await authed { session in
            let body: [String: Any] = [
                "page": 1,
                "limit": 100,
                "startTime": NSNumber(value: range.0),
                "endTime": NSNumber(value: range.1),
                "my": mine ? 1 : 0,
            ]
            return try pocketParseActivities(try await self.post(session: session, path: "apis/activity/list", body: body)).items
        }
    }

    public func canSign() async throws -> [PocketActivity] {
        try await authed { session in
            do {
                return try pocketParseActivities(try await self.call(try self.lutRequest(session: session, path: "apis/activity/canSignList", method: "GET", body: nil))).items
            } catch let error as PocketError where error.isAuth || error.isTransient {
                throw error
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                return []
            }
        }
    }

    public func scanSign(activityId: Int64, mid: String, signOut: Bool) async throws -> String {
        let path = signOut ? "apis/activity/signOut" : "apis/activity/signIn"
        return try await authed { session in
            try self.okMessage(
                try await self.post(session: session, path: path, body: ["activityId": NSNumber(value: activityId), "mid": mid]),
                fallback: signOut ? "签退成功" : "签到成功"
            )
        }
    }

    public func webSession() -> PocketWebSession {
        let session = currentSession()
        let sid = session.goId.isEmpty || session.goId == "0" ? session.schoolGoId : session.goId
        return PocketWebSession(
            token: session.lutToken,
            sid: sid,
            uid: session.uid,
            oauthToken: session.oauthToken,
            oauthSecret: session.oauthSecret
        )
    }

    public func stats() async throws -> PocketStats {
        try await authed { session in
            var info = try pocketParseStats(try await self.post(session: session, path: "apis/user/pc-info", body: [:]))
            info.signIn = (try? pocketParseTodoCount(try await self.post(session: session, path: "apis/todo/signInTodo", body: ["page": 1, "limit": 1]))) ?? 0
            info.signOut = (try? pocketParseTodoCount(try await self.post(session: session, path: "apis/todo/signOutTodo", body: ["page": 1, "limit": 1]))) ?? 0
            info.evaluate = (try? pocketParseTodoCount(try await self.post(session: session, path: "apis/todo/evaluate", body: ["page": 1, "limit": 1]))) ?? 0
            return info
        }
    }

    public func creditOverview() async throws -> PocketCreditOverview {
        try await authed { session in
            let infoBody = try await self.call(try self.lutRequest(session: session, path: "uc/user/infocurr", method: "GET", body: nil))
            _ = try pocketEnsureOk(infoBody)
            let moduleBody = try? await self.post(session: session, path: "apis/mapping/module", body: [:])
            return pocketParseCreditOverview(infoBody: infoBody, moduleBody: moduleBody)
        }
    }

    public func creditCategories(puType: Int) async throws -> [PocketCreditCategory] {
        try await authed { session in
            let body = try await self.call(try self.lutRequest(session: session, path: "apis/apply/list?puType=\(puType)", method: "GET", body: nil))
            return try pocketParseCreditCategories(body)
        }
    }

    public func creditRecords(status: PocketCreditStatusTab, page: Int) async throws -> PocketPage<PocketCreditRecord> {
        try await authed { session in
            let body = try await self.post(
                session: session,
                path: "apis/apply/myList",
                body: ["type": status.rawValue, "page": page, "limit": 10]
            )
            return try pocketParseCreditRecords(body)
        }
    }

    public func creditRecordDetail(id: Int64, formId: Int64) async throws -> PocketCreditRecordDetail {
        try await authed { session in
            let body = try await self.post(session: session, path: "apis/apply/detail", body: ["id": NSNumber(value: id)])
            return try pocketParseCreditRecordDetail(body, fallbackFormId: formId)
        }
    }

    public func creditForm(formId: Int64, applicationId: Int64?) async throws -> PocketCreditFormSchema {
        try await authed { session in
            let formBody = try await self.post(session: session, path: "apis/apply/form", body: ["id": NSNumber(value: formId)])
            let preview = try pocketParseCreditFormSchema(formBody: formBody, requestedFormId: formId)
            let titlesBody = try? await self.call(try self.lutRequest(session: session, path: "apis/apply/title/\(formId)", method: "GET", body: nil))
            let moduleCode = pocketCreditAuditorModuleCode(for: preview.puType)
            let auditorsBody = try await self.call(
                try self.lutRequest(session: session, path: "apis/mapping/auditor-list/\(moduleCode)?applyFormId=\(formId)", method: "GET", body: nil)
            )
            _ = try pocketEnsureOk(auditorsBody)
            let schoolBody: String?
            if preview.isVolunteerMinutes {
                schoolBody = try? await self.post(session: session, path: "uc/school/basic", body: [:])
            } else {
                schoolBody = nil
            }
            let qmBody: String?
            if preview.puType == 3 {
                qmBody = try? await self.call(try self.lutRequest(session: session, path: "apis/activity/qm/form-training-classes?formId=\(preview.formId)", method: "GET", body: nil))
            } else {
                qmBody = nil
            }
            let editInfoBody: String?
            if let appId = applicationId, appId > 0 {
                editInfoBody = try await self.post(session: session, path: "apis/apply/info", body: ["id": NSNumber(value: appId)])
            } else {
                editInfoBody = nil
            }
            return try pocketParseCreditFormSchema(
                formBody: formBody,
                titlesBody: titlesBody,
                auditorsBody: auditorsBody,
                schoolBody: schoolBody,
                qmBody: qmBody,
                editInfoBody: editInfoBody,
                requestedFormId: formId
            )
        }
    }

    public func uploadCreditAttachment(filename: String, mimeType: String, data: Data) async throws -> PocketCreditAttachment {
        try await authed { session in
            let tokenBody = try await self.call(try self.lutRequest(session: session, path: "uc/oss/token", method: "GET", body: nil))
            let (uploadToken, objectPrefix) = try pocketParseOssToken(tokenBody)
            let trimmedName = filename.trimmingCharacters(in: .whitespacesAndNewlines)
            let safeName = trimmedName.isEmpty ? "attachment.bin" : trimmedName
            let rawExt = URL(fileURLWithPath: safeName).pathExtension.lowercased().filter { $0.isLetter || $0.isNumber }
            let ext = rawExt.isEmpty ? "bin" : rawExt
            let objectKey = objectPrefix + UUID().uuidString.lowercased() + "." + ext
            let boundary = "NishiBoundary-\(UUID().uuidString.replacingOccurrences(of: "-", with: ""))"
            let multipartBody = pocketBuildMultipartUpload(
                token: uploadToken,
                key: objectKey,
                filename: safeName,
                mimeType: mimeType,
                fileData: data,
                boundary: boundary
            )
            guard let uploadUrl = URL(string: "https://upload.qiniup.com") else {
                throw PocketError.message("附件上传地址无效")
            }
            var uploadRequest = URLRequest(url: uploadUrl)
            uploadRequest.httpMethod = "POST"
            uploadRequest.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            uploadRequest.httpBody = multipartBody
            let uploadResponseText: String
            do {
                let (respData, resp) = try await self.session.data(for: uploadRequest)
                let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
                guard status == 200 else {
                    throw PocketError.message("文件上传失败（\(status)）")
                }
                uploadResponseText = String(data: respData, encoding: .utf8) ?? ""
            } catch is CancellationError {
                throw CancellationError()
            } catch let error as URLError where error.code == .cancelled {
                throw CancellationError()
            } catch let error as PocketError {
                throw error
            } catch {
                throw PocketError.transient("文件上传失败，请检查网络后重试")
            }
            let uploadedKey: String
            if let obj = PocketJSON.object(from: uploadResponseText) {
                let returnedKey = PocketJSON.text(obj["key"]).trimmingCharacters(in: .whitespacesAndNewlines)
                uploadedKey = returnedKey.isEmpty ? objectKey : returnedKey
            } else {
                uploadedKey = objectKey
            }
            let registerBody = pocketBuildAttachRegisterBody(filename: safeName, uploadedKey: uploadedKey)
            let attachId = try pocketParseUploadedAttachmentId(
                try await self.post(session: session, path: "uc/attach/upload", body: registerBody)
            )
            return PocketCreditAttachment(id: attachId, name: safeName, url: pocketNormalizeCreditUrl(uploadedKey))
        }
    }

    public func submitCreditApplication(_ submission: PocketCreditSubmission) async throws {
        let body = try pocketBuildCreditSubmitBody(submission)
        let path = (submission.applicationId ?? 0) > 0 ? "apis/apply/edit" : "apis/apply/add"
        try await authed(allowReplay: false) { session in
            _ = try pocketEnsureOk(try await self.post(session: session, path: path, body: body))
        }
    }

    public func deleteCreditRecord(id: Int64) async throws {
        try await authed(allowReplay: false) { session in
            _ = try pocketEnsureOk(try await self.post(session: session, path: "apis/apply/del", body: ["id": NSNumber(value: id)]))
        }
    }

    public func searchCreditUsers(keyword: String) async throws -> [String] {
        let trimmed = keyword.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }
        return try await authed { session in
            let body = try await self.post(
                session: session,
                path: "tribe/basic/findUser",
                body: [
                    "key": trimmed,
                    "roleAliasID": [NSNumber(value: Int64(183_618_341_568_513))],
                ]
            )
            return try pocketParseCreditUserNames(body)
        }
    }

    private func authed<T>(allowReplay: Bool = true, _ block: (PocketSession) async throws -> T) async throws -> T {
        let initial = currentSession()
        guard initial.ready else { throw PocketError.auth("登录已过期，请重新输入密码") }
        do {
            return try await block(initial)
        } catch let error as PocketError where error.isAuth {
            guard allowReplay else { throw error }
            let latest = currentSession()
            if latest.ready && latest.lutToken != initial.lutToken {
                return try await block(latest)
            }
            let account = currentStudentId()
            let password = currentPassword()
            guard !account.isEmpty, !password.isEmpty else {
                logout()
                throw PocketError.auth("登录已过期，请重新输入密码")
            }
            do {
                if try await login(account: account, password: password) != nil {
                    logout()
                    throw PocketError.auth("登录已过期，请重新输入密码")
                }
            } catch is CancellationError {
                throw CancellationError()
            } catch let error as PocketError where error.isTransient {
                throw error
            } catch {
                logout()
                throw PocketError.auth("登录已过期，请重新输入密码")
            }
            do {
                return try await block(currentSession())
            } catch let error as PocketError where error.isAuth {
                logout()
                throw PocketError.auth("登录已过期，请重新输入密码")
            }
        }
    }

    private func fillLegacyOauth(_ candidate: inout PocketSession, account: String, password: String) async {
        if candidate.oauthToken.isEmpty || candidate.oauthSecret.isEmpty {
            if let pair = try? await legacyLogin(account: account, password: password) {
                candidate.oauthToken = pair.0
                candidate.oauthSecret = pair.1
            }
        }
    }

    private func resolveSchool() async throws -> PocketSchool {
        let schools = try pocketParseSchoolList(try await call(plain(try lut("uc/school/list"))))
        let codes = pocketParseLegacySchoolCodes((try? await call(plain(try legacy("index.php?app=api&mod=Sitelist&act=getSchools")))) ?? "")
        guard let school = pocketMatchSchool(pocketMergeSchoolCodes(schools, codes: codes)) else {
            throw PocketError.message("学校列表里没有郑州师范学院，暂时无法登录")
        }
        return school
    }

    private func legacyLogin(account: String, password: String) async throws -> (String, String)? {
        var request = URLRequest(url: try legacy("index.php?app=api&mod=Sitelist&act=login"))
        request.httpMethod = "POST"
        request.setValue(PocketIdentity.userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue(PocketSign.fresh(), forHTTPHeaderField: "X-Sign")
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = FormEncoding.encode([("email", account), ("password", password), ("client", "1")])
        return pocketExtractOauth(try await call(request))
    }

    private func post(session: PocketSession, path: String, body: [String: Any]) async throws -> String {
        try await call(try lutRequest(session: session, path: path, method: "POST", body: try JSONSerialization.data(withJSONObject: body)))
    }

    private func lutRequest(session: PocketSession, path: String, method: String, body: Data?) throws -> URLRequest {
        var request = URLRequest(url: try lut(path))
        request.httpMethod = method
        request.setValue(PocketIdentity.userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(PocketSign.fresh(), forHTTPHeaderField: "X-Sign")
        if !session.lutToken.isEmpty {
            request.setValue("Bearer \(session.lutToken):\(session.goId)", forHTTPHeaderField: "Authorization")
        }
        request.httpBody = body
        return request
    }

    private func call(_ request: URLRequest) async throws -> String {
        do {
            let (data, response) = try await session.data(for: request)
            let http = response as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            let text = String(data: data, encoding: .utf8) ?? ""
            if text.isEmpty {
                if status == 401 { throw PocketError.auth("登录已过期，请重新输入密码") }
                throw PocketError.transient("PU 口袋没有返回数据（\(status)）")
            }
            if status >= 500 && !text.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("{") {
                throw PocketError.transient("PU 口袋服务暂时不可用（\(status)）")
            }
            return text
        } catch is CancellationError {
            throw CancellationError()
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch let error as PocketError {
            throw error
        } catch {
            throw PocketError.transient("网络不可用，请稍后再试")
        }
    }

    private func okMessage(_ body: String, fallback: String) throws -> String {
        let json = try pocketEnsureOk(body)
        let message = PocketJSON.text(json["message"]).trimmingCharacters(in: .whitespacesAndNewlines)
        return message.isEmpty ? fallback : message
    }

    private func currentSession() -> PocketSession {
        lock.lock()
        defer { lock.unlock() }
        return record.session
    }

    private func currentStudentId() -> String {
        lock.lock()
        defer { lock.unlock() }
        return record.studentId
    }

    private func currentPassword() -> String {
        lock.lock()
        defer { lock.unlock() }
        return record.password
    }

    private func currentPendingSchool() -> PocketSchool? {
        lock.lock()
        defer { lock.unlock() }
        return pendingSchool
    }

    private func setPendingSchool(_ school: PocketSchool) {
        lock.lock()
        pendingSchool = school
        lock.unlock()
    }

    private func store(session: PocketSession, studentId: String, password: String) {
        let next = Record(session: session, studentId: studentId, password: password)
        lock.lock()
        record = next
        pendingSchool = nil
        lock.unlock()
        if let data = try? JSONEncoder().encode(next), let text = String(data: data, encoding: .utf8) {
            try? keychain?.saveString(text, forKey: storageKey)
        }
    }

    private func lut(_ path: String) throws -> URL {
        let base = lutBase.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let full = base + "/" + path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: full) else { throw PocketError.message("请求地址无效") }
        return url
    }

    private func legacy(_ path: String) throws -> URL {
        let base = legacyBase.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let full = base + "/" + path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: full) else { throw PocketError.message("请求地址无效") }
        return url
    }

    private func plain(_ url: URL) -> URLRequest {
        var request = URLRequest(url: url)
        request.setValue(PocketIdentity.userAgent, forHTTPHeaderField: "User-Agent")
        return request
    }
}

private func pocketDigUsername(_ body: String) -> String {
    guard let data = PocketJSON.object(from: body)?["data"] else { return "" }
    let map: [String: Any]?
    if let object = data as? [String: Any] {
        map = object
    } else if let list = data as? [Any] {
        map = list.first as? [String: Any]
    } else {
        map = nil
    }
    guard let map else { return "" }
    for key in ["username", "userName", "user_name"] {
        let value = PocketJSON.text(map[key]).trimmingCharacters(in: .whitespacesAndNewlines)
        if !value.isEmpty { return value }
    }
    return ""
}
