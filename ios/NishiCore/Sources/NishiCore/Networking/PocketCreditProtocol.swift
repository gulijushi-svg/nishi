import Foundation

public struct PocketCreditModuleTab: Sendable, Equatable, Identifiable, Hashable {
    public var code: Int
    public var title: String
    public var id: Int { code }

    public init(code: Int, title: String) {
        self.code = code
        self.title = title
    }
}

public struct PocketCreditOverview: Sendable, Equatable {
    public var creditName: String
    public var laborCreditName: String
    public var laborName: String
    public var laborNameShort: String
    public var hasLabor: Bool
    public var hasYoungMarx: Bool
    public var realname: String
    public var username: String

    public init(
        creditName: String = "素拓学分",
        laborCreditName: String = "劳动学分",
        laborName: String = "劳动教育",
        laborNameShort: String = "劳动",
        hasLabor: Bool = false,
        hasYoungMarx: Bool = false,
        realname: String = "",
        username: String = ""
    ) {
        self.creditName = creditName
        self.laborCreditName = laborCreditName
        self.laborName = laborName
        self.laborNameShort = laborNameShort
        self.hasLabor = hasLabor
        self.hasYoungMarx = hasYoungMarx
        self.realname = realname
        self.username = username
    }

    public var tabs: [PocketCreditModuleTab] {
        var result = [PocketCreditModuleTab(code: 0, title: "二课类")]
        if hasLabor {
            let short = laborNameShort.trimmingCharacters(in: .whitespacesAndNewlines)
            result.append(PocketCreditModuleTab(code: 1, title: "\(short.isEmpty ? "劳动" : short)类"))
        }
        if hasYoungMarx {
            result.append(PocketCreditModuleTab(code: 3, title: "青马类"))
        }
        return result
    }

    public func creditLabel(for puType: Int) -> String {
        switch puType {
        case 1:
            return laborCreditName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "劳动学分" : laborCreditName
        case 2:
            return "双创实践学分"
        default:
            return creditName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "素拓学分" : creditName
        }
    }
}

public struct PocketCreditFormEntry: Sendable, Equatable, Identifiable, Hashable {
    public var id: Int64
    public var name: String
    public var subtitle: String

    public init(id: Int64, name: String, subtitle: String = "") {
        self.id = id
        self.name = name
        self.subtitle = subtitle
    }
}

public struct PocketCreditCategory: Sendable, Equatable, Identifiable {
    public var id: Int64
    public var name: String
    public var children: [PocketCreditCategory]
    public var forms: [PocketCreditFormEntry]

    public init(
        id: Int64,
        name: String,
        children: [PocketCreditCategory] = [],
        forms: [PocketCreditFormEntry] = []
    ) {
        self.id = id
        self.name = name
        self.children = children
        self.forms = forms
    }

    public func filtered(by keyword: String) -> PocketCreditCategory? {
        let query = keyword.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return self }
        if name.localizedCaseInsensitiveContains(query) {
            return self
        }
        let matchedForms = forms.filter {
            $0.name.localizedCaseInsensitiveContains(query) || $0.subtitle.localizedCaseInsensitiveContains(query)
        }
        let matchedChildren = children.compactMap { $0.filtered(by: query) }
        guard !matchedForms.isEmpty || !matchedChildren.isEmpty else { return nil }
        return PocketCreditCategory(id: id, name: name, children: matchedChildren, forms: matchedForms)
    }
}

public enum PocketCreditStatusTab: Int, CaseIterable, Sendable, Identifiable, Hashable {
    case pending = 1
    case approved = 2
    case rejected = 3

    public var id: Int { rawValue }

    public var title: String {
        switch self {
        case .pending: return "待审核"
        case .approved: return "已通过"
        case .rejected: return "已驳回"
        }
    }

    public var allowsEditAndDelete: Bool {
        self == .pending || self == .rejected
    }
}

public struct PocketCreditRecord: Sendable, Equatable, Identifiable {
    public var id: Int64
    public var formId: Int64
    public var name: String
    public var categoryName: String
    public var subCategoryName: String
    public var formName: String
    public var puType: Int
    public var createdAt: String
    public var auditor: String
    public var auditor2: String
    public var rejectReason: String
    public var credit: String
    public var isVolunteerMinutes: Bool
    public var volunteerMinutes: String
    public var semesterName: String
    public var limitNote: String

    public init(
        id: Int64,
        formId: Int64,
        name: String,
        categoryName: String = "",
        subCategoryName: String = "",
        formName: String = "",
        puType: Int = 0,
        createdAt: String = "",
        auditor: String = "",
        auditor2: String = "",
        rejectReason: String = "",
        credit: String = "",
        isVolunteerMinutes: Bool = false,
        volunteerMinutes: String = "",
        semesterName: String = "",
        limitNote: String = ""
    ) {
        self.id = id
        self.formId = formId
        self.name = name
        self.categoryName = categoryName
        self.subCategoryName = subCategoryName
        self.formName = formName
        self.puType = puType
        self.createdAt = createdAt
        self.auditor = auditor
        self.auditor2 = auditor2
        self.rejectReason = rejectReason
        self.credit = credit
        self.isVolunteerMinutes = isVolunteerMinutes
        self.volunteerMinutes = volunteerMinutes
        self.semesterName = semesterName
        self.limitNote = limitNote
    }

    public var belongPath: String {
        [categoryName, subCategoryName, formName]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: "-")
    }
}

public struct PocketCreditAttachment: Sendable, Equatable, Identifiable, Hashable {
    public var id: Int64
    public var name: String
    public var url: String

    public init(id: Int64, name: String, url: String) {
        self.id = id
        self.name = name
        self.url = url
    }

    public var isImage: Bool {
        let lowerName = name.lowercased()
        let lowerPath = (url.split(separator: "?").first.map(String.init) ?? url).lowercased()
        let exts = [".jpg", ".jpeg", ".jfif", ".png", ".gif", ".bmp", ".webp", ".heic"]
        return exts.contains { lowerName.hasSuffix($0) || lowerPath.hasSuffix($0) }
    }
}

public struct PocketCreditAuditStep: Sendable, Equatable, Identifiable {
    public var id: String
    public var auditorName: String
    public var statusName: String
    public var stepName: String
    public var time: String
    public var reason: String

    public init(
        id: String,
        auditorName: String,
        statusName: String,
        stepName: String = "",
        time: String = "",
        reason: String = ""
    ) {
        self.id = id
        self.auditorName = auditorName
        self.statusName = statusName
        self.stepName = stepName
        self.time = time
        self.reason = reason
    }
}

public struct PocketCreditDetailField: Sendable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var valueText: String
    public var attachments: [PocketCreditAttachment]

    public init(
        id: String,
        title: String,
        valueText: String = "",
        attachments: [PocketCreditAttachment] = []
    ) {
        self.id = id
        self.title = title
        self.valueText = valueText
        self.attachments = attachments
    }
}

public struct PocketCreditRecordDetail: Sendable, Equatable {
    public var id: Int64
    public var formId: Int64
    public var status: PocketCreditStatusTab
    public var name: String
    public var categoryName: String
    public var subCategoryName: String
    public var formName: String
    public var createdAt: String
    public var semesterLabel: String
    public var semesterValue: String
    public var isVolunteerMinutes: Bool
    public var ymName: String
    public var fields: [PocketCreditDetailField]
    public var auditSteps: [PocketCreditAuditStep]

    public init(
        id: Int64,
        formId: Int64,
        status: PocketCreditStatusTab,
        name: String,
        categoryName: String = "",
        subCategoryName: String = "",
        formName: String = "",
        createdAt: String = "",
        semesterLabel: String = "实践或获奖时间",
        semesterValue: String = "",
        isVolunteerMinutes: Bool = false,
        ymName: String = "",
        fields: [PocketCreditDetailField] = [],
        auditSteps: [PocketCreditAuditStep] = []
    ) {
        self.id = id
        self.formId = formId
        self.status = status
        self.name = name
        self.categoryName = categoryName
        self.subCategoryName = subCategoryName
        self.formName = formName
        self.createdAt = createdAt
        self.semesterLabel = semesterLabel
        self.semesterValue = semesterValue
        self.isVolunteerMinutes = isVolunteerMinutes
        self.ymName = ymName
        self.fields = fields
        self.auditSteps = auditSteps
    }

    public var belongPath: String {
        [categoryName, subCategoryName, formName]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: "-")
    }

    public var allowsEditAndDelete: Bool {
        status.allowsEditAndDelete
    }
}

public struct PocketCreditChoiceOption: Sendable, Equatable, Identifiable, Hashable {
    public var index: Int
    public var name: String
    public var creditText: String
    public var ratioText: String
    public var creditNumber: Double
    public var ratioNumber: Double

    public var id: Int { index }

    public init(
        index: Int,
        name: String,
        creditText: String = "",
        ratioText: String = "",
        creditNumber: Double = 0,
        ratioNumber: Double = 0
    ) {
        self.index = index
        self.name = name
        self.creditText = creditText
        self.ratioText = ratioText
        self.creditNumber = creditNumber
        self.ratioNumber = ratioNumber
    }

    public func displayLabel(showUnit: Bool, isPercent: Bool) -> String {
        guard showUnit else { return name }
        if isPercent {
            let trimmed = ratioText.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty && trimmed != "0" {
                return "\(name)（\(trimmed)%）"
            }
            return name
        }
        let trimmed = creditText.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            return "\(name)（\(trimmed)分）"
        }
        return name
    }
}

public enum PocketCreditFieldKind: Int, Sendable, Equatable, Hashable {
    case text = 1
    case textarea = 2
    case singleChoice = 3
    case attachments = 4
    case dateTimeRange = 5
    case date = 6
    case memberSelect = 9
}

public struct PocketCreditSelectOption: Sendable, Equatable, Identifiable, Hashable {
    public var id: Int64
    public var name: String

    public init(id: Int64, name: String) {
        self.id = id
        self.name = name
    }
}

public struct PocketCreditAuditor: Sendable, Equatable, Identifiable, Hashable {
    public var id: Int64
    public var name: String

    public init(id: Int64, name: String) {
        self.id = id
        self.name = name
    }
}

public struct PocketCreditAuditorOrg: Sendable, Equatable, Identifiable, Hashable {
    public var id: Int64
    public var name: String
    public var auditors: [PocketCreditAuditor]

    public init(id: Int64, name: String, auditors: [PocketCreditAuditor] = []) {
        self.id = id
        self.name = name
        self.auditors = auditors
    }
}

public struct PocketCreditInputSpec: Sendable, Equatable, Identifiable {
    public var id: Int64
    public var name: String
    public var desc: String
    public var kind: PocketCreditFieldKind
    public var required: Bool
    public var minLength: Int
    public var maxLength: Int
    public var pureNumber: Bool
    public var options: [PocketCreditChoiceOption]
    public var isPercent: Bool
    public var showOptionUnit: Bool
    public var maxAttachments: Int

    public init(
        id: Int64,
        name: String,
        desc: String = "",
        kind: PocketCreditFieldKind,
        required: Bool = false,
        minLength: Int = 0,
        maxLength: Int = 0,
        pureNumber: Bool = false,
        options: [PocketCreditChoiceOption] = [],
        isPercent: Bool = false,
        showOptionUnit: Bool = true,
        maxAttachments: Int = 5
    ) {
        self.id = id
        self.name = name
        self.desc = desc
        self.kind = kind
        self.required = required
        self.minLength = minLength
        self.maxLength = maxLength
        self.pureNumber = pureNumber
        self.options = options
        self.isPercent = isPercent
        self.showOptionUnit = showOptionUnit
        self.maxAttachments = maxAttachments
    }

    public var lengthTipText: String {
        var parts: [String] = []
        if minLength > 0 { parts.append("至少输入\(minLength)字") }
        if maxLength > 0 { parts.append("最多可输入\(maxLength)字") }
        return parts.joined(separator: "，")
    }
}

public struct PocketCreditFieldValue: Sendable, Equatable {
    public var text: String
    public var selectedOptionIndex: Int?
    public var attachments: [PocketCreditAttachment]
    public var startEpochSeconds: Int64?
    public var endEpochSeconds: Int64?
    public var dateEpochSeconds: Int64?
    public var members: [String]

    public init(
        text: String = "",
        selectedOptionIndex: Int? = nil,
        attachments: [PocketCreditAttachment] = [],
        startEpochSeconds: Int64? = nil,
        endEpochSeconds: Int64? = nil,
        dateEpochSeconds: Int64? = nil,
        members: [String] = []
    ) {
        self.text = text
        self.selectedOptionIndex = selectedOptionIndex
        self.attachments = attachments
        self.startEpochSeconds = startEpochSeconds
        self.endEpochSeconds = endEpochSeconds
        self.dateEpochSeconds = dateEpochSeconds
        self.members = members
    }
}

public struct PocketCreditEditPrefill: Sendable, Equatable {
    public var applicationId: Int64
    public var title: String
    public var semesterId: Int64
    public var semesterName: String
    public var volunteerMinutes: String
    public var ymId: Int64
    public var ymName: String
    public var auditorId: Int64
    public var fieldValues: [Int64: PocketCreditFieldValue]

    public init(
        applicationId: Int64,
        title: String = "",
        semesterId: Int64 = 0,
        semesterName: String = "",
        volunteerMinutes: String = "",
        ymId: Int64 = 0,
        ymName: String = "",
        auditorId: Int64 = 0,
        fieldValues: [Int64: PocketCreditFieldValue] = [:]
    ) {
        self.applicationId = applicationId
        self.title = title
        self.semesterId = semesterId
        self.semesterName = semesterName
        self.volunteerMinutes = volunteerMinutes
        self.ymId = ymId
        self.ymName = ymName
        self.auditorId = auditorId
        self.fieldValues = fieldValues
    }
}

public struct PocketCreditFormSchema: Sendable, Equatable {
    public var formId: Int64
    public var name: String
    public var requirementDesc: String
    public var baseCredit: String
    public var uniqueRangeLabel: String
    public var puType: Int
    public var isVolunteerMinutes: Bool
    public var maxVolunteerMinutes: Int
    public var titleLabel: String
    public var titleHint: String
    public var titleMaxLength: Int
    public var presetTitles: [String]
    public var semesterLabel: String
    public var semesterHint: String
    public var semesters: [PocketCreditSelectOption]
    public var inputs: [PocketCreditInputSpec]
    public var templateName: String
    public var templateUrl: String
    public var auditorOrgs: [PocketCreditAuditorOrg]
    public var qmClasses: [PocketCreditSelectOption]
    public var prefill: PocketCreditEditPrefill?

    public init(
        formId: Int64,
        name: String,
        requirementDesc: String = "",
        baseCredit: String = "0",
        uniqueRangeLabel: String = "",
        puType: Int = 0,
        isVolunteerMinutes: Bool = false,
        maxVolunteerMinutes: Int = 0,
        titleLabel: String = "名称",
        titleHint: String = "",
        titleMaxLength: Int = 30,
        presetTitles: [String] = [],
        semesterLabel: String = "实践或获奖时间",
        semesterHint: String = "",
        semesters: [PocketCreditSelectOption] = [],
        inputs: [PocketCreditInputSpec] = [],
        templateName: String = "",
        templateUrl: String = "",
        auditorOrgs: [PocketCreditAuditorOrg] = [],
        qmClasses: [PocketCreditSelectOption] = [],
        prefill: PocketCreditEditPrefill? = nil
    ) {
        self.formId = formId
        self.name = name
        self.requirementDesc = requirementDesc
        self.baseCredit = baseCredit
        self.uniqueRangeLabel = uniqueRangeLabel
        self.puType = puType
        self.isVolunteerMinutes = isVolunteerMinutes
        self.maxVolunteerMinutes = maxVolunteerMinutes
        self.titleLabel = titleLabel
        self.titleHint = titleHint
        self.titleMaxLength = titleMaxLength
        self.presetTitles = presetTitles
        self.semesterLabel = semesterLabel
        self.semesterHint = semesterHint
        self.semesters = semesters
        self.inputs = inputs
        self.templateName = templateName
        self.templateUrl = templateUrl
        self.auditorOrgs = auditorOrgs
        self.qmClasses = qmClasses
        self.prefill = prefill
    }
}

public struct PocketCreditSubmission: Sendable, Equatable {
    public var formId: Int64
    public var applicationId: Int64?
    public var puType: Int
    public var isVolunteerMinutes: Bool
    public var maxVolunteerMinutes: Int
    public var titleLabel: String
    public var semesterLabel: String
    public var title: String
    public var semesterId: Int64
    public var volunteerMinutes: Int
    public var auditorId: Int64
    public var ymId: Int64?
    public var inputs: [PocketCreditInputSpec]
    public var values: [Int64: PocketCreditFieldValue]

    public init(
        formId: Int64,
        applicationId: Int64? = nil,
        puType: Int = 0,
        isVolunteerMinutes: Bool = false,
        maxVolunteerMinutes: Int = 0,
        titleLabel: String = "名称",
        semesterLabel: String = "实践或获奖时间",
        title: String,
        semesterId: Int64,
        volunteerMinutes: Int = 0,
        auditorId: Int64,
        ymId: Int64? = nil,
        inputs: [PocketCreditInputSpec],
        values: [Int64: PocketCreditFieldValue]
    ) {
        self.formId = formId
        self.applicationId = applicationId
        self.puType = puType
        self.isVolunteerMinutes = isVolunteerMinutes
        self.maxVolunteerMinutes = maxVolunteerMinutes
        self.titleLabel = titleLabel
        self.semesterLabel = semesterLabel
        self.title = title
        self.semesterId = semesterId
        self.volunteerMinutes = volunteerMinutes
        self.auditorId = auditorId
        self.ymId = ymId
        self.inputs = inputs
        self.values = values
    }
}

public extension PocketLinks {
    /// 判断是否为 PU 学分认定（`applyNew` 根路径及表单/历史/搜索子路由），排除问卷/投票/双创/综测等独立模块。
    static func isCreditApplyWebUrl(_ raw: String?) -> Bool {
        NishiRollout.execute(
            .credit,
            native: { isCreditApplyWebUrlNative(raw) },
            generated: { NishiCredit.isCreditApplyWebUrl(raw) }
        )
    }

    private static func isCreditApplyWebUrlNative(_ raw: String?) -> Bool {
        let text = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !text.isEmpty, let components = URLComponents(string: text) else { return false }
        let scheme = components.scheme?.lowercased() ?? ""
        var host = components.host?.lowercased() ?? ""
        while host.hasSuffix(".") { host.removeLast() }
        guard scheme == "https", host == "mobile.pocketuni.net" else { return false }
        let path = components.path.lowercased()
        guard path == "/applynew" || path.hasPrefix("/applynew/") else { return false }
        let fragment = (components.fragment ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if fragment.isEmpty || fragment == "/" { return true }
        let route = fragment.split(separator: "?", maxSplits: 1).first.map(String.init) ?? fragment
        let normalized = route.lowercased()
        return normalized == "/"
            || normalized == "/form"
            || normalized.hasPrefix("/form/")
            || normalized == "/myapplication"
            || normalized.hasPrefix("/myapplication/")
            || normalized == "/search"
            || normalized.hasPrefix("/search/")
    }
}

// MARK: - Parsers & Builders

func pocketCreditAuditorModuleCode(for puType: Int) -> Int {
    NishiRollout.execute(
        .credit,
        native: { pocketCreditAuditorModuleCodeNative(for: puType) },
        generated: { NishiCredit.creditAuditorModuleCode(puType) }
    )
}

private func pocketCreditAuditorModuleCodeNative(for puType: Int) -> Int {
    switch puType {
    case 1: return 14
    case 2: return 31
    case 3: return 401
    default: return 5
    }
}

func pocketParseCreditOverview(infoBody: String?, moduleBody: String?) -> PocketCreditOverview {
    NishiRollout.execute(
        .credit,
        native: { pocketParseCreditOverviewNative(infoBody: infoBody, moduleBody: moduleBody) },
        generated: { pocketParseCreditOverviewGenerated(infoBody: infoBody, moduleBody: moduleBody) }
    )
}

private func pocketParseCreditOverviewGenerated(infoBody: String?, moduleBody: String?) -> PocketCreditOverview {
    let g = NishiCredit.parseCreditOverview(infoBody ?? "", moduleBody ?? "")
    return PocketCreditOverview(
        creditName: g.creditName,
        laborCreditName: g.laborCreditName,
        laborName: g.laborName,
        laborNameShort: g.laborNameShort,
        hasLabor: g.hasLabor,
        hasYoungMarx: g.hasYoungMarx,
        realname: g.realname,
        username: g.username
    )
}

private func pocketParseCreditOverviewNative(infoBody: String?, moduleBody: String?) -> PocketCreditOverview {
    var overview = PocketCreditOverview()
    if let infoBody, let json = PocketJSON.object(from: infoBody), PocketJSON.text(json["code"]) == "0",
       let data = PocketJSON.dict(json["data"]) {
        if let creditName = creditNonBlank(data["creditName"]) { overview.creditName = creditName }
        if let laborCredit = creditNonBlank(data["laborCreditName"]) { overview.laborCreditName = laborCredit }
        if let laborName = creditNonBlank(data["laborName"]) { overview.laborName = laborName }
        if let laborShort = creditNonBlank(data["laborNameShort"]) { overview.laborNameShort = laborShort }
        overview.realname = PocketJSON.text(data["realname"]).trimmingCharacters(in: .whitespacesAndNewlines)
        overview.username = PocketJSON.text(data["username"]).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    if let moduleBody, let json = PocketJSON.object(from: moduleBody), PocketJSON.text(json["code"]) == "0",
       let data = PocketJSON.dict(json["data"]) {
        for item in PocketJSON.list(data["list"]) {
            let short = PocketJSON.text(item["short"]).trimmingCharacters(in: .whitespacesAndNewlines)
            let enabled = PocketJSON.long(item["status"]) == 1
            if short == "labor" { overview.hasLabor = enabled }
            if short == "young_marx" { overview.hasYoungMarx = enabled }
        }
    }
    return overview
}

func pocketParseCreditCategories(_ body: String) throws -> [PocketCreditCategory] {
    try NishiRollout.executeThrowing(
        .credit,
        native: { try pocketParseCreditCategoriesNative(body) },
        generated: { try pocketParseCreditCategoriesGenerated(body) }
    )
}

private func pocketParseCreditCategoriesGenerated(_ body: String) throws -> [PocketCreditCategory] {
    try pocketCheckGeneratedBody(body)
    return NishiCredit.parseCreditCategories(body).map(fromGeneratedCreditCategory)
}

private func pocketParseCreditCategoriesNative(_ body: String) throws -> [PocketCreditCategory] {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    return PocketJSON.list(data["list"]).compactMap(parseCategoryNode)
}

private func fromGeneratedCreditCategory(_ g: NishiCredit.PocketCreditCategory) -> PocketCreditCategory {
    PocketCreditCategory(
        id: g.id,
        name: g.name,
        children: g.children.map(fromGeneratedCreditCategory),
        forms: g.forms.map { PocketCreditFormEntry(id: $0.id, name: $0.name, subtitle: $0.subtitle) }
    )
}

private func parseCategoryNode(_ node: [String: Any]) -> PocketCreditCategory? {
    let id = PocketJSON.long(node["id"])
    let name = pocketPlainText(PocketJSON.text(node["name"]))
    let forms: [PocketCreditFormEntry] = PocketJSON.list(node["formList"]).compactMap { item in
        let formId = PocketJSON.long(item["id"])
        guard formId != 0 else { return nil }
        let formName = pocketPlainText(PocketJSON.text(item["name"]))
        let subtitle = pocketPlainText(PocketJSON.text(item["title"]))
        return PocketCreditFormEntry(id: formId, name: formName.isEmpty ? "申请表" : formName, subtitle: subtitle)
    }
    let children = PocketJSON.list(node["children"]).compactMap(parseCategoryNode)
    guard !forms.isEmpty || !children.isEmpty else { return nil }
    return PocketCreditCategory(id: id, name: name.isEmpty ? "未命名分类" : name, children: children, forms: forms)
}

func pocketParseCreditRecords(_ body: String) throws -> PocketPage<PocketCreditRecord> {
    try NishiRollout.executeThrowing(
        .credit,
        native: { try pocketParseCreditRecordsNative(body) },
        generated: { try pocketParseCreditRecordsGenerated(body) },
        equivalent: pocketSamePage
    )
}

private func pocketParseCreditRecordsGenerated(_ body: String) throws -> PocketPage<PocketCreditRecord> {
    try pocketCheckGeneratedBody(body)
    let page = NishiCredit.parseCreditRecords(body, 0)
    return PocketPage(
        items: page.items.map { item in
            PocketCreditRecord(
                id: item.id,
                formId: item.formId,
                name: item.name,
                categoryName: item.categoryName,
                subCategoryName: item.subCategoryName,
                formName: item.formName,
                puType: item.puType,
                createdAt: item.createdAt,
                auditor: item.auditor,
                auditor2: item.auditor2,
                rejectReason: item.rejectReason,
                credit: item.credit,
                isVolunteerMinutes: item.isVolunteerMinutes,
                volunteerMinutes: item.volunteerMinutes,
                semesterName: item.semesterName,
                limitNote: item.limitNote
            )
        },
        count: page.count,
        page: page.page,
        total: page.total
    )
}

private func pocketParseCreditRecordsNative(_ body: String) throws -> PocketPage<PocketCreditRecord> {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let items: [PocketCreditRecord] = PocketJSON.list(data["list"]).compactMap { item in
        let id = PocketJSON.long(item["id"])
        guard id != 0 else { return nil }
        return PocketCreditRecord(
            id: id,
            formId: PocketJSON.long(item["formId"]),
            name: PocketJSON.text(item["name"]).trimmingCharacters(in: .whitespacesAndNewlines),
            categoryName: pocketPlainText(PocketJSON.text(item["categoryName"])),
            subCategoryName: pocketPlainText(PocketJSON.text(item["subCategoryName"])),
            formName: pocketPlainText(PocketJSON.text(item["formName"])),
            puType: Int(PocketJSON.long(item["puType"])),
            createdAt: PocketJSON.text(item["createdAt"]),
            auditor: PocketJSON.text(item["auditor"]),
            auditor2: PocketJSON.text(item["auditor2"]),
            rejectReason: PocketJSON.text(item["deleteReason"]),
            credit: PocketJSON.text(item["credit"]),
            isVolunteerMinutes: PocketJSON.long(item["isZyfw"]) == 1,
            volunteerMinutes: PocketJSON.text(item["zyfw"]),
            semesterName: PocketJSON.text(item["semName"]),
            limitNote: PocketJSON.text(item["limitStr"])
        )
    }
    let pageInfo = PocketJSON.dict(data["pageInfo"]) ?? [:]
    return PocketPage(
        items: items,
        count: Int(PocketJSON.long(pageInfo["count"])),
        page: Int(PocketJSON.long(pageInfo["page"])),
        total: Int(PocketJSON.long(pageInfo["total"]))
    )
}

func pocketParseCreditRecordDetail(_ body: String, fallbackFormId: Int64 = 0) throws -> PocketCreditRecordDetail {
    try NishiRollout.executeThrowing(
        .credit,
        native: { try pocketParseCreditRecordDetailNative(body, fallbackFormId: fallbackFormId) },
        generated: { try pocketParseCreditRecordDetailGenerated(body, fallbackFormId: fallbackFormId) }
    )
}

private func pocketParseCreditRecordDetailGenerated(_ body: String, fallbackFormId: Int64) throws -> PocketCreditRecordDetail {
    try pocketCheckGeneratedBody(body)
    guard let g = NishiCredit.parseCreditRecordDetail(body, fallbackFormId) else {
        throw PocketError.transient("PU 口袋返回了无法识别的数据")
    }
    let status: PocketCreditStatusTab
    switch g.status {
    case .pending: status = .pending
    case .approved: status = .approved
    case .rejected: status = .rejected
    }
    return PocketCreditRecordDetail(
        id: g.id,
        formId: g.formId,
        status: status,
        name: g.name,
        categoryName: g.categoryName,
        subCategoryName: g.subCategoryName,
        formName: g.formName,
        createdAt: g.createdAt,
        semesterLabel: g.semesterLabel,
        semesterValue: g.semesterValue,
        isVolunteerMinutes: g.isVolunteerMinutes,
        ymName: g.ymName,
        fields: g.fields.map { f in
            PocketCreditDetailField(
                id: f.id,
                title: f.title,
                valueText: f.valueText,
                attachments: f.attachments.map {
                    PocketCreditAttachment(id: $0.id, name: $0.name, url: $0.url)
                }
            )
        },
        auditSteps: g.auditSteps.map { s in
            PocketCreditAuditStep(
                id: s.id,
                auditorName: s.auditorName,
                statusName: s.statusName,
                stepName: s.stepName,
                time: s.time,
                reason: s.reason
            )
        }
    )
}

private func pocketParseCreditRecordDetailNative(_ body: String, fallbackFormId: Int64) throws -> PocketCreditRecordDetail {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let id = PocketJSON.long(data["id"])
    let parsedFormId = PocketJSON.long(data["formId"])
    let formId = parsedFormId != 0 ? parsedFormId : fallbackFormId
    let rawStatus = PocketJSON.long(data["status"])
    let status: PocketCreditStatusTab
    switch rawStatus {
    case 1: status = .approved
    case -1: status = .rejected
    default: status = .pending
    }
    let isZyfw = PocketJSON.long(data["isZyfw"]) == 1
    let semName = PocketJSON.text(data["semName"])
    let zyfw = PocketJSON.text(data["zyfw"])
    let semesterValue = isZyfw ? "\(semName)\(zyfw)(分钟)" : semName
    let ymId = PocketJSON.long(data["ymID"])
    let ymName = ymId != 0 ? PocketJSON.text(data["ymName"]) : ""

    let fields: [PocketCreditDetailField] = PocketJSON.list(data["formOpt"]).enumerated().map { idx, item in
        let type = Int(PocketJSON.long(item["type"]))
        let name = PocketJSON.text(item["name"])
        let rawValue = PocketJSON.text(item["value"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let credit = PocketJSON.text(item["credit"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let timeRange = creditIntList(item["timeRange"])
        let valueText: String
        if type == 5 {
            if !rawValue.isEmpty {
                valueText = rawValue
            } else if timeRange.count >= 2 {
                valueText = "\(creditFormatDateTime(timeRange[0])) ~ \(creditFormatDateTime(timeRange[1]))"
            } else {
                valueText = ""
            }
        } else if type == 6 {
            if !rawValue.isEmpty {
                valueText = rawValue
            } else if let first = timeRange.first {
                valueText = creditFormatDate(first)
            } else {
                valueText = ""
            }
        } else if type == 3 && !credit.isEmpty && credit != "0" && credit != "0.0" {
            valueText = rawValue.isEmpty ? "(\(credit))" : "\(rawValue)（\(credit)）"
        } else {
            valueText = rawValue
        }
        let attachments = parseAttachmentList(item["attachInfo"])
        return PocketCreditDetailField(
            id: "\(idx):\(PocketJSON.long(item["id"])):\(name)",
            title: name,
            valueText: valueText,
            attachments: attachments
        )
    }

    let auditSteps: [PocketCreditAuditStep] = PocketJSON.list(data["auditInfo"]).enumerated().compactMap { idx, item in
        let auditorName = PocketJSON.text(item["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !auditorName.isEmpty else { return nil }
        let statusName = PocketJSON.text(item["statusName"])
        let stepName = PocketJSON.text(item["auditStep"])
        let time = creditNonBlank(item["AuditorTime"]) ?? PocketJSON.text(item["auditorTime"])
        let reason = PocketJSON.text(item["reason"])
        return PocketCreditAuditStep(
            id: "\(idx):\(auditorName):\(time)",
            auditorName: auditorName,
            statusName: statusName,
            stepName: stepName,
            time: time,
            reason: reason
        )
    }

    return PocketCreditRecordDetail(
        id: id,
        formId: formId,
        status: status,
        name: PocketJSON.text(data["name"]),
        categoryName: pocketPlainText(PocketJSON.text(data["categoryName"])),
        subCategoryName: pocketPlainText(PocketJSON.text(data["subCategoryName"])),
        formName: pocketPlainText(PocketJSON.text(data["formName"])),
        createdAt: PocketJSON.text(data["createdAt"]),
        semesterLabel: creditNonBlank(data["defaultSem"]) ?? "实践或获奖时间",
        semesterValue: semesterValue,
        isVolunteerMinutes: isZyfw,
        ymName: ymName,
        fields: fields,
        auditSteps: auditSteps
    )
}

func pocketParseCreditFormSchema(
    formBody: String,
    titlesBody: String? = nil,
    auditorsBody: String? = nil,
    schoolBody: String? = nil,
    qmBody: String? = nil,
    editInfoBody: String? = nil,
    requestedFormId: Int64
) throws -> PocketCreditFormSchema {
    let data = PocketJSON.dict(try pocketEnsureOk(formBody)["data"]) ?? [:]
    let parsedFormId = PocketJSON.long(data["formId"])
    let formId = parsedFormId != 0 ? parsedFormId : requestedFormId
    let puType = Int(PocketJSON.long(data["puType"]))
    let isZyfw = PocketJSON.long(data["isZyfw"]) == 1
    let isUnique = PocketJSON.flag(data["isUnique"])
    let uniqueRange = Int(PocketJSON.long(data["uniqueRange"]))
    let uniqueRangeLabel: String
    if isUnique {
        switch uniqueRange {
        case 1: uniqueRangeLabel = "学期"
        case 2: uniqueRangeLabel = "学年"
        case 3: uniqueRangeLabel = "全部学年"
        default: uniqueRangeLabel = ""
        }
    } else {
        uniqueRangeLabel = ""
    }

    let semesters: [PocketCreditSelectOption] = PocketJSON.list(data["list"]).compactMap { item in
        let id = PocketJSON.long(item["id"])
        let name = PocketJSON.text(item["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return nil }
        return PocketCreditSelectOption(id: id, name: name)
    }

    let maxAttachments = formId == 233_978_686_930_944 ? 1 : 5
    let ignorePercentIds: Set<Int64> = [234_149_932_269_572, 233_999_162_081_280]
    let inputs: [PocketCreditInputSpec] = PocketJSON.list(data["inputs"]).compactMap { item in
        let id = PocketJSON.long(item["id"])
        let rawType = Int(PocketJSON.long(item["type"]))
        guard let kind = PocketCreditFieldKind(rawValue: rawType) else { return nil }
        let name = PocketJSON.text(item["name"])
        let desc = PocketJSON.text(item["desc"])
        let required = PocketJSON.long(item["must"]) == 1
        let minLen = Int(PocketJSON.long(item["min"]))
        let rawMax = Int(PocketJSON.long(item["max"]))
        let maxLen: Int
        if kind == .text {
            if id == 234_149_932_269_568 {
                maxLen = 100
            } else {
                maxLen = rawMax > 0 ? rawMax : 30
            }
        } else {
            maxLen = rawMax
        }
        let pureNumber = (formId == 318_914_139_914_244 && name == "指导老师工号")
            || (formId == 330_724_805_312_513 && name == "指导教师工号")
            || (formId == 330_576_721_543_170 && name == "指导教师工号")

        let options: [PocketCreditChoiceOption] = PocketJSON.list(item["opt"]).enumerated().map { idx, opt in
            let optName = PocketJSON.text(opt["name"])
            let creditText = PocketJSON.text(opt["credit"])
            let ratioText = PocketJSON.text(opt["rat"])
            return PocketCreditChoiceOption(
                index: idx,
                name: optName,
                creditText: creditText,
                ratioText: ratioText,
                creditNumber: creditDouble(opt["credit"]),
                ratioNumber: creditDouble(opt["rat"])
            )
        }
        let isPercent = options.contains { !$0.ratioText.isEmpty && $0.ratioText != "0" && $0.ratioText != "0.0" }
        let showOptionUnit = name != "是否为新比赛" && !ignorePercentIds.contains(id)

        return PocketCreditInputSpec(
            id: id,
            name: name,
            desc: desc,
            kind: kind,
            required: required,
            minLength: minLen,
            maxLength: maxLen,
            pureNumber: pureNumber,
            options: options,
            isPercent: isPercent,
            showOptionUnit: showOptionUnit,
            maxAttachments: maxAttachments
        )
    }

    var presetTitles: [String] = []
    if let titlesBody, let json = PocketJSON.object(from: titlesBody), PocketJSON.text(json["code"]) == "0",
       let tData = PocketJSON.dict(json["data"]) {
        presetTitles = PocketJSON.list(tData["list"])
            .map { PocketJSON.text($0["name"]).trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    var auditorOrgs: [PocketCreditAuditorOrg] = []
    if let auditorsBody, let json = PocketJSON.object(from: auditorsBody), PocketJSON.text(json["code"]) == "0",
       let aData = PocketJSON.dict(json["data"]) {
        auditorOrgs = PocketJSON.list(aData["list"]).compactMap { org in
            let orgId = PocketJSON.long(org["id"])
            let orgName = PocketJSON.text(org["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !orgName.isEmpty else { return nil }
            let auditors: [PocketCreditAuditor] = PocketJSON.list(org["auditors"]).compactMap { person in
                let personId = PocketJSON.long(person["id"])
                let personName = PocketJSON.text(person["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
                guard personId != 0, !personName.isEmpty else { return nil }
                return PocketCreditAuditor(id: personId, name: personName)
            }
            return PocketCreditAuditorOrg(id: orgId, name: orgName, auditors: auditors)
        }
    }

    var maxVolunteerMinutes = 0
    if let schoolBody, let json = PocketJSON.object(from: schoolBody), PocketJSON.text(json["code"]) == "0",
       let sData = PocketJSON.dict(json["data"]) {
        maxVolunteerMinutes = max(0, Int(PocketJSON.long(sData["zyfwMaxMinutes"])))
    }

    var qmClasses: [PocketCreditSelectOption] = []
    if let qmBody, let json = PocketJSON.object(from: qmBody), PocketJSON.text(json["code"]) == "0" {
        let rows = PocketJSON.list(json["data"])
        qmClasses = rows.compactMap { row in
            let id = PocketJSON.long(row["id"])
            let name = PocketJSON.text(row["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
            guard id != 0, !name.isEmpty else { return nil }
            return PocketCreditSelectOption(id: id, name: name)
        }
    }

    var prefill: PocketCreditEditPrefill?
    if let editInfoBody {
        let infoData = PocketJSON.dict(try pocketEnsureOk(editInfoBody)["data"]) ?? [:]
        prefill = parseEditPrefill(infoData: infoData, inputs: inputs)
    }

    let titleMaxLength = formId == 233_978_686_930_944 ? 40 : 30
    let titleHint = formId == 233_978_686_930_944 ? "" : PocketJSON.text(data["titleDesc"])

    return PocketCreditFormSchema(
        formId: formId,
        name: pocketPlainText(PocketJSON.text(data["name"])),
        requirementDesc: pocketPlainText(PocketJSON.text(data["desc"])),
        baseCredit: creditNonBlank(data["credit"]) ?? "0",
        uniqueRangeLabel: uniqueRangeLabel,
        puType: puType,
        isVolunteerMinutes: isZyfw,
        maxVolunteerMinutes: maxVolunteerMinutes,
        titleLabel: creditNonBlank(data["defaultTitle"]) ?? "名称",
        titleHint: titleHint,
        titleMaxLength: titleMaxLength,
        presetTitles: presetTitles,
        semesterLabel: creditNonBlank(data["defaultSem"]) ?? "实践或获奖时间",
        semesterHint: PocketJSON.text(data["semDesc"]),
        semesters: semesters,
        inputs: inputs,
        templateName: PocketJSON.text(data["templateName"]),
        templateUrl: pocketNormalizeCreditUrl(PocketJSON.text(data["templateUrl"])),
        auditorOrgs: auditorOrgs,
        qmClasses: qmClasses,
        prefill: prefill
    )
}

private func parseEditPrefill(infoData: [String: Any], inputs: [PocketCreditInputSpec]) -> PocketCreditEditPrefill {
    let appId = PocketJSON.long(infoData["id"])
    let formOpts = PocketJSON.list(infoData["formOpt"])
    var values: [Int64: PocketCreditFieldValue] = [:]

    for spec in inputs {
        guard let matched = formOpts.first(where: { PocketJSON.long($0["id"]) == spec.id }) else { continue }
        var value = PocketCreditFieldValue()
        switch spec.kind {
        case .text, .textarea:
            value.text = PocketJSON.text(matched["value"])
        case .singleChoice:
            let rawOpt = matched["opt"]
            if let rawOpt, !(rawOpt is NSNull), !PocketJSON.text(rawOpt).isEmpty {
                let idx = Int(PocketJSON.long(rawOpt))
                if spec.options.indices.contains(idx) {
                    value.selectedOptionIndex = idx
                }
            }
            if value.selectedOptionIndex == nil {
                let text = PocketJSON.text(matched["value"]).trimmingCharacters(in: .whitespacesAndNewlines)
                if let idx = spec.options.firstIndex(where: { $0.name == text }) {
                    value.selectedOptionIndex = idx
                }
            }
        case .attachments:
            var list = parseAttachmentList(matched["attachInfo"])
            if list.isEmpty {
                let ids = creditIntList(matched["attaches"])
                list = ids.filter { $0 > 0 }.map { PocketCreditAttachment(id: $0, name: "已上传附件", url: "") }
            }
            value.attachments = list
        case .dateTimeRange:
            let range = creditIntList(matched["timeRange"])
            if range.count >= 2 {
                value.startEpochSeconds = creditNormalizeEpochSeconds(range[0])
                value.endEpochSeconds = creditNormalizeEpochSeconds(range[1])
            }
        case .date:
            let range = creditIntList(matched["timeRange"])
            if let first = range.first, first > 0 {
                value.dateEpochSeconds = creditNormalizeEpochSeconds(first)
            }
        case .memberSelect:
            let raw = PocketJSON.text(matched["value"]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !raw.isEmpty {
                let sep = raw.contains("，") ? "，" : ","
                value.members = raw.components(separatedBy: sep)
                    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                    .filter { !$0.isEmpty }
            }
        }
        values[spec.id] = value
    }

    return PocketCreditEditPrefill(
        applicationId: appId,
        title: PocketJSON.text(infoData["name"]),
        semesterId: PocketJSON.long(infoData["sem"]),
        semesterName: PocketJSON.text(infoData["semName"]),
        volunteerMinutes: PocketJSON.text(infoData["zyfw"]),
        ymId: PocketJSON.long(infoData["ymId"]),
        ymName: PocketJSON.text(infoData["ymName"]),
        auditorId: PocketJSON.long(infoData["auditor1"]),
        fieldValues: values
    )
}

func pocketParseCreditUserNames(_ body: String) throws -> [String] {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    return PocketJSON.list(data["list"]).compactMap { item in
        let realname = PocketJSON.text(item["realname"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let username = PocketJSON.text(item["username"]).trimmingCharacters(in: .whitespacesAndNewlines)
        if realname.isEmpty && username.isEmpty { return nil }
        if username.isEmpty { return realname }
        if realname.isEmpty { return username }
        return "\(realname)（\(username)）"
    }
}

func pocketParseOssToken(_ body: String) throws -> (token: String, objectPrefix: String) {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let token = PocketJSON.text(data["token"]).trimmingCharacters(in: .whitespacesAndNewlines)
    let objectPrefix = PocketJSON.text(data["object"]).trimmingCharacters(in: .whitespacesAndNewlines)
    guard !token.isEmpty else { throw PocketError.message("获取文件上传凭证失败") }
    return (token, objectPrefix)
}

func pocketBuildMultipartUpload(
    token: String,
    key: String,
    filename: String,
    mimeType: String,
    fileData: Data,
    boundary: String
) -> Data {
    var body = Data()
    func appendString(_ text: String) {
        if let bytes = text.data(using: .utf8) {
            body.append(bytes)
        }
    }
    func appendField(name: String, value: String) {
        appendString("--\(boundary)\r\n")
        appendString("Content-Disposition: form-data; name=\"\(name)\"\r\n\r\n")
        appendString("\(value)\r\n")
    }
    appendField(name: "token", value: token)
    appendField(name: "key", value: key)
    appendField(name: "fname", value: key)

    let safeFilename = filename
        .replacingOccurrences(of: "\"", with: "_")
        .replacingOccurrences(of: "\r", with: "")
        .replacingOccurrences(of: "\n", with: "")
    let resolvedFilename = safeFilename.isEmpty ? "attachment.bin" : safeFilename
    let resolvedMime = mimeType.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        ? "application/octet-stream"
        : mimeType

    appendString("--\(boundary)\r\n")
    appendString("Content-Disposition: form-data; name=\"file\"; filename=\"\(resolvedFilename)\"\r\n")
    appendString("Content-Type: \(resolvedMime)\r\n\r\n")
    body.append(fileData)
    appendString("\r\n--\(boundary)--\r\n")
    return body
}

func pocketBuildAttachRegisterBody(filename: String, uploadedKey: String) -> [String: Any] {
    [
        "list": [
            [
                "attchType": "college-pu",
                "name": filename,
                "path": uploadedKey,
            ],
        ],
    ]
}

func pocketParseUploadedAttachmentId(_ body: String) throws -> Int64 {
    let data = PocketJSON.dict(try pocketEnsureOk(body)["data"]) ?? [:]
    let ids = creditIntList(data["ids"])
    guard let first = ids.first, first > 0 else {
        throw PocketError.message("附件登记失败，请重试")
    }
    return first
}

func pocketBuildCreditSubmitBody(_ submission: PocketCreditSubmission) throws -> [String: Any] {
    let trimmedTitle = submission.title.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmedTitle.isEmpty {
        let label = submission.titleLabel.isEmpty ? "名称" : submission.titleLabel
        throw PocketError.message("请填写\(label)")
    }
    if submission.isVolunteerMinutes {
        if submission.volunteerMinutes <= 0 {
            throw PocketError.message("请填写志愿服务时长")
        }
        if submission.maxVolunteerMinutes > 0 && submission.volunteerMinutes > submission.maxVolunteerMinutes {
            throw PocketError.message("志愿服务时长不能超过\(submission.maxVolunteerMinutes)分钟")
        }
    } else if submission.semesterId <= 0 {
        let label = submission.semesterLabel.isEmpty ? "实践或获奖时间" : submission.semesterLabel
        throw PocketError.message("请选择\(label)")
    }
    if submission.puType == 3 && (submission.ymId ?? 0) <= 0 {
        throw PocketError.message("请选择归属青马工程培训班")
    }

    var formOpt: [[String: Any]] = []
    formOpt.reserveCapacity(submission.inputs.count)

    for spec in submission.inputs {
        let val = submission.values[spec.id] ?? PocketCreditFieldValue()
        let serializedOptions: [[String: Any]] = spec.options.map { opt in
            [
                "name": opt.name,
                "credit": creditJsonNumber(opt.creditNumber),
                "rat": creditJsonNumber(opt.ratioNumber),
            ]
        }

        var item: [String: Any] = [
            "id": NSNumber(value: spec.id),
            "name": spec.name,
            "titleDesc": spec.desc,
            "type": spec.kind.rawValue,
            "originType": spec.kind.rawValue,
            "need": spec.required ? 1 : 0,
            "min": spec.minLength,
            "max": spec.maxLength,
            "options": serializedOptions,
        ]

        switch spec.kind {
        case .text, .textarea:
            let text = val.text
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if spec.kind == .textarea && spec.minLength > 0 && text.count < spec.minLength {
                throw PocketError.message("【\(spec.name)】字数不符合要求（至少\(spec.minLength)字）")
            }
            if spec.maxLength > 0 && text.count > spec.maxLength {
                throw PocketError.message("【\(spec.name)】最多可输入\(spec.maxLength)字")
            }
            if spec.required && trimmed.isEmpty {
                throw PocketError.message("请完善\(spec.name)")
            }
            item["value"] = text
            item["returnValue"] = text
            item["opt"] = 0
            item["rat"] = 0
            item["credit"] = 0
            item["attaches"] = [Int64]()

        case .singleChoice:
            if let idx = val.selectedOptionIndex, spec.options.indices.contains(idx) {
                let chosen = spec.options[idx]
                item["opt"] = idx
                item["returnValue"] = idx
                item["value"] = chosen.name
                item["credit"] = creditJsonNumber(chosen.creditNumber)
                item["rat"] = creditJsonNumber(chosen.ratioNumber)
                item["attaches"] = [Int64]()
            } else if spec.required {
                throw PocketError.message("请完善\(spec.name)")
            } else {
                item["opt"] = 0
                item["value"] = ""
                item["credit"] = 0
                item["rat"] = 0
                item["attaches"] = [Int64]()
            }

        case .attachments:
            let ids = val.attachments.map(\.id).filter { $0 > 0 }
            if spec.required && ids.isEmpty {
                throw PocketError.message("请完善\(spec.name)")
            }
            let boxedIds = ids.map { NSNumber(value: $0) }
            item["attaches"] = boxedIds
            item["returnValue"] = boxedIds
            item["value"] = ""
            item["opt"] = 0
            item["rat"] = 0
            item["credit"] = 0

        case .dateTimeRange:
            if let start = val.startEpochSeconds, let end = val.endEpochSeconds {
                let s = min(start, end)
                let e = max(start, end)
                item["timeRange"] = [NSNumber(value: s), NSNumber(value: e)]
                item["value"] = "\(creditFormatDateTime(s)) ~ \(creditFormatDateTime(e))"
            } else if spec.required {
                throw PocketError.message("请完善\(spec.name)")
            } else {
                item["timeRange"] = [Int64]()
                item["value"] = ""
            }
            item["attaches"] = [Int64]()
            item["opt"] = 0
            item["rat"] = 0
            item["credit"] = 0

        case .date:
            if let sec = val.dateEpochSeconds {
                item["timeRange"] = [NSNumber(value: sec)]
                item["value"] = creditFormatDate(sec)
            } else if spec.required {
                throw PocketError.message("请完善\(spec.name)")
            } else {
                item["timeRange"] = [Int64]()
                item["value"] = ""
            }
            item["attaches"] = [Int64]()
            item["opt"] = 0
            item["rat"] = 0
            item["credit"] = 0

        case .memberSelect:
            let cleaned = val.members
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
            if spec.required && cleaned.isEmpty {
                throw PocketError.message("请完善\(spec.name)")
            }
            let joined = cleaned.joined(separator: "，")
            item["value"] = joined
            item["returnValue"] = joined
            item["attaches"] = [Int64]()
            item["opt"] = 0
            item["rat"] = 0
            item["credit"] = 0
        }

        formOpt.append(item)
    }

    guard submission.auditorId > 0 else {
        throw PocketError.message("请选择审核人")
    }

    var body: [String: Any] = [
        "formId": NSNumber(value: submission.formId),
        "name": trimmedTitle,
        "auditor1": NSNumber(value: submission.auditorId),
        "formOpt": formOpt,
    ]
    if let appId = submission.applicationId, appId > 0 {
        body["id"] = NSNumber(value: appId)
    }
    if submission.isVolunteerMinutes {
        body["sem"] = 0
        body["zyfw"] = submission.volunteerMinutes
    } else {
        body["sem"] = NSNumber(value: submission.semesterId)
    }
    if submission.puType == 3, let ymId = submission.ymId, ymId > 0 {
        body["ymId"] = NSNumber(value: ymId)
    }
    return body
}

func pocketNormalizeCreditUrl(_ raw: String) -> String {
    NishiRollout.execute(
        .credit,
        native: { pocketNormalizeCreditUrlNative(raw) },
        generated: { NishiCredit.normalizeCreditUrl(raw) }
    )
}

private func pocketNormalizeCreditUrlNative(_ raw: String) -> String {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return "" }
    if trimmed.hasPrefix("https://") || trimmed.hasPrefix("http://") {
        return trimmed.replacingOccurrences(of: "://img.pocketuni.net//", with: "://img.pocketuni.net/")
    }
    return "https://img.pocketuni.net/" + trimmed.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
}

private func parseAttachmentList(_ value: Any?) -> [PocketCreditAttachment] {
    PocketJSON.list(value).compactMap { item in
        let id = PocketJSON.long(item["id"])
        let rawPath = creditNonBlank(item["path"]) ?? PocketJSON.text(item["url"])
        let normalizedUrl = pocketNormalizeCreditUrlNative(rawPath)
        let rawName = creditNonBlank(item["name"])
            ?? (normalizedUrl.split(separator: "/").last.map(String.init))
            ?? "附件"
        guard id != 0 || !normalizedUrl.isEmpty else { return nil }
        return PocketCreditAttachment(id: id, name: rawName, url: normalizedUrl)
    }
}

private func creditNonBlank(_ value: Any?) -> String? {
    let text = PocketJSON.text(value).trimmingCharacters(in: .whitespacesAndNewlines)
    return text.isEmpty ? nil : text
}

private func creditDouble(_ value: Any?) -> Double {
    if let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() {
        return number.doubleValue
    }
    return Double(PocketJSON.text(value).trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
}

private func creditJsonNumber(_ value: Double) -> NSNumber {
    if value.isFinite, value.rounded() == value, abs(value) < Double(Int64.max) {
        return NSNumber(value: Int64(value))
    }
    return NSNumber(value: value)
}

private func creditIntList(_ value: Any?) -> [Int64] {
    if let array = value as? [Any] {
        return array.compactMap { elem -> Int64? in
            let v = PocketJSON.long(elem)
            return v != 0 || PocketJSON.text(elem) == "0" ? v : nil
        }
    }
    let single = PocketJSON.long(value)
    if single != 0 { return [single] }
    return []
}

private func creditNormalizeEpochSeconds(_ raw: Int64) -> Int64 {
    abs(raw) > 10_000_000_000 ? raw / 1000 : raw
}

private func creditFormatDateTime(_ epochSeconds: Int64) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    formatter.dateFormat = "yyyy-MM-dd HH:mm"
    return formatter.string(from: Date(timeIntervalSince1970: TimeInterval(creditNormalizeEpochSeconds(epochSeconds))))
}

private func creditFormatDate(_ epochSeconds: Int64) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "Asia/Shanghai")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: Date(timeIntervalSince1970: TimeInterval(creditNormalizeEpochSeconds(epochSeconds))))
}
