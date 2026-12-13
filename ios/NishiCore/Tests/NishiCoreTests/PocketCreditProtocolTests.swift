import Foundation
import XCTest
@testable import NishiCore

final class PocketCreditProtocolTests: XCTestCase {
    func testOverviewParsesCreditLabelsAndEnabledModules() {
        let info = #"{"code":0,"data":{"creditName":"素拓学分","laborCreditName":"劳动学分","laborName":"劳动实践","laborNameShort":"劳动","realname":"张三","username":"2024001"}}"#
        let module = #"{"code":0,"data":{"list":[{"short":"labor","status":1},{"short":"young_marx","status":1}]}}"#

        let overview = pocketParseCreditOverview(infoBody: info, moduleBody: module)
        XCTAssertEqual(overview.creditLabel(for: 0), "素拓学分")
        XCTAssertEqual(overview.creditLabel(for: 1), "劳动学分")
        XCTAssertEqual(overview.creditLabel(for: 2), "双创实践学分")
        XCTAssertEqual(overview.creditLabel(for: 3), "素拓学分")
        XCTAssertEqual(overview.tabs.map(\.code), [0, 1, 3])
        XCTAssertEqual(overview.tabs.map(\.title), ["二课类", "劳动类", "青马类"])
    }

    func testCategoriesPruneEmptyNodesStripHtmlAndFilterRecursively() throws {
        let body = """
        {"code":0,"data":{"list":[
          {"id":1,"name":"<b>技能培训类</b>","children":[
            {"id":11,"name":"空子分类","children":[],"formList":[]},
            {"id":12,"name":"组织任职","children":[],"formList":[
              {"id":101,"name":"团学履历","title":"学生干部任职"}
            ]}
          ],"formList":[
            {"id":102,"name":"个人荣誉表彰","title":""}
          ]},
          {"id":2,"name":"空大类","children":[],"formList":[]}
        ]}}
        """
        let categories = try pocketParseCreditCategories(body)
        XCTAssertEqual(categories.count, 1)
        XCTAssertEqual(categories[0].name, "技能培训类")
        XCTAssertEqual(categories[0].children.count, 1)
        XCTAssertEqual(categories[0].children[0].forms.map(\.id), [101])
        XCTAssertEqual(categories[0].forms.map(\.id), [102])

        let matched = categories.compactMap { $0.filtered(by: "团学") }
        XCTAssertEqual(matched.count, 1)
        XCTAssertTrue(matched[0].forms.isEmpty)
        XCTAssertEqual(matched[0].children.first?.forms.map(\.name), ["团学履历"])
    }

    func testRecordsAndDetailMapDistinctStatusCodesAndAuditorTime() throws {
        let listBody = """
        {"code":0,"data":{
          "list":[{"id":5001,"formId":102,"name":"文明交通","categoryName":"技能培训类","formName":"个人荣誉表彰","puType":0,"createdAt":"2026-12-11 12:11:54","auditor":"张倩","credit":"5","isZyfw":0,"semName":"2026-2027学年第一学期"}],
          "pageInfo":{"page":1,"total":3,"count":25}
        }}
        """
        let page = try pocketParseCreditRecords(listBody)
        XCTAssertEqual(page.items.count, 1)
        XCTAssertEqual(page.page, 1)
        XCTAssertEqual(page.total, 3)
        XCTAssertEqual(page.items[0].belongPath, "技能培训类-个人荣誉表彰")

        let detailPending = try pocketParseCreditRecordDetail(
            """
            {"code":0,"data":{
              "id":5001,"formId":102,"status":0,"name":"文明交通",
              "categoryName":"技能培训类","formName":"个人荣誉表彰",
              "defaultSem":"实践或获奖时间","semName":"2026-2027学年第一学期",
              "formOpt":[
                {"id":1,"name":"等级","type":3,"value":"院级","credit":"5","attachInfo":[]},
                {"id":2,"name":"日期","type":6,"value":"","timeRange":1796918400,"attachInfo":[]},
                {"id":3,"name":"证明","type":4,"value":"","attachInfo":[{"id":77,"name":"cert.jpg","path":"pu/2026/cert.jpg"}]}
              ],
              "auditInfo":[
                {"name":"","statusName":"空"},
                {"name":"张倩","statusName":"待审核","auditStep":"初审","AuditorTime":"2026-12-11 12:20:00","reason":""}
              ]
            }}
            """
        )
        XCTAssertEqual(detailPending.status, .pending)
        XCTAssertTrue(detailPending.allowsEditAndDelete)
        XCTAssertEqual(detailPending.fields[0].valueText, "院级（5）")
        XCTAssertEqual(detailPending.fields[1].valueText, "2026-12-11")
        XCTAssertEqual(detailPending.fields[2].attachments.first?.url, "https://img.pocketuni.net/pu/2026/cert.jpg")
        XCTAssertEqual(detailPending.auditSteps.count, 1)
        XCTAssertEqual(detailPending.auditSteps[0].time, "2026-12-11 12:20:00")

        let detailApproved = try pocketParseCreditRecordDetail(#"{"code":0,"data":{"id":1,"status":1,"name":"通过"}}"#)
        XCTAssertEqual(detailApproved.status, .approved)
        XCTAssertFalse(detailApproved.allowsEditAndDelete)

        let detailRejected = try pocketParseCreditRecordDetail(#"{"code":0,"data":{"id":2,"status":-1,"name":"驳回"}}"#)
        XCTAssertEqual(detailRejected.status, .rejected)
        XCTAssertTrue(detailRejected.allowsEditAndDelete)
    }

    func testFormSchemaParsesAllFieldKindsAndEditPrefill() throws {
        let formBody = """
        {"code":0,"data":{
          "formId":101,"name":"团学履历","desc":"最多叠加一项","credit":"0","isUnique":1,"uniqueRange":1,
          "isZyfw":0,"puType":0,"defaultTitle":"名称","titleDesc":"20字以内",
          "defaultSem":"实践或获奖时间","semDesc":"请选择学期",
          "list":[{"id":20261,"name":"2026-2027学年第一学期"}],
          "inputs":[
            {"id":1,"name":"职务","type":1,"must":1,"min":0,"max":20},
            {"id":2,"name":"说明","type":2,"must":1,"min":5,"max":200},
            {"id":3,"name":"分档","type":3,"must":1,"opt":[{"name":"干事","credit":4,"rat":0},{"name":"部长","credit":8,"rat":0}]},
            {"id":4,"name":"证明","type":4,"must":1},
            {"id":5,"name":"区间","type":5,"must":0},
            {"id":6,"name":"获奖日","type":6,"must":0},
            {"id":9,"name":"成员","type":9,"must":0}
          ]
        }}
        """
        let titlesBody = #"{"code":0,"data":{"list":[{"name":"预设标题A"}]}}"#
        let auditorsBody = #"{"code":0,"data":{"list":[{"id":601,"name":"信息学院","auditors":[{"id":7001,"name":"张倩"}]}]}}"#
        let editInfoBody = """
        {"code":0,"data":{
          "id":5001,"name":"文明交通","sem":20261,"semName":"2026-2027学年第一学期","auditor1":7001,
          "formOpt":[
            {"id":1,"value":"团支书"},
            {"id":2,"value":"工作认真负责完成任务"},
            {"id":3,"opt":1,"value":"部长"},
            {"id":4,"attachInfo":[{"id":88,"name":"聘书.pdf","path":"pu/2026/a.pdf"}]},
            {"id":5,"timeRange":[1796918400,1796922000]},
            {"id":6,"timeRange":1796918400},
            {"id":9,"value":"张三（2024001），李四（2024002）"}
          ]
        }}
        """
        let schema = try pocketParseCreditFormSchema(
            formBody: formBody,
            titlesBody: titlesBody,
            auditorsBody: auditorsBody,
            editInfoBody: editInfoBody,
            requestedFormId: 101
        )
        XCTAssertEqual(schema.uniqueRangeLabel, "学期")
        XCTAssertEqual(schema.presetTitles, ["预设标题A"])
        XCTAssertEqual(schema.auditorOrgs.first?.auditors.first?.id, 7001)
        XCTAssertEqual(schema.inputs.map(\.kind), [.text, .textarea, .singleChoice, .attachments, .dateTimeRange, .date, .memberSelect])

        let prefill = try XCTUnwrap(schema.prefill)
        XCTAssertEqual(prefill.applicationId, 5001)
        XCTAssertEqual(prefill.auditorId, 7001)
        XCTAssertEqual(prefill.fieldValues[1]?.text, "团支书")
        XCTAssertEqual(prefill.fieldValues[3]?.selectedOptionIndex, 1)
        XCTAssertEqual(prefill.fieldValues[4]?.attachments.map(\.id), [88])
        XCTAssertEqual(prefill.fieldValues[5]?.startEpochSeconds, 1_796_918_400)
        XCTAssertEqual(prefill.fieldValues[6]?.dateEpochSeconds, 1_796_918_400)
        XCTAssertEqual(prefill.fieldValues[9]?.members, ["张三（2024001）", "李四（2024002）"])
    }

    func testSubmitBodyOmitsIdOnAddIncludesIdOnEditAndValidatesFields() throws {
        let specs: [PocketCreditInputSpec] = [
            PocketCreditInputSpec(
                id: 3,
                name: "分档",
                kind: .singleChoice,
                required: true,
                options: [
                    PocketCreditChoiceOption(index: 0, name: "干事", creditText: "4", creditNumber: 4),
                    PocketCreditChoiceOption(index: 1, name: "部长", creditText: "8", creditNumber: 8),
                ]
            ),
            PocketCreditInputSpec(id: 4, name: "证明", kind: .attachments, required: true),
        ]
        let values: [Int64: PocketCreditFieldValue] = [
            3: PocketCreditFieldValue(selectedOptionIndex: 1),
            4: PocketCreditFieldValue(attachments: [PocketCreditAttachment(id: 99, name: "a.jpg", url: "https://img.pocketuni.net/a.jpg")]),
        ]

        let addSubmission = PocketCreditSubmission(
            formId: 101,
            applicationId: nil,
            title: "团学任职",
            semesterId: 20261,
            auditorId: 7001,
            inputs: specs,
            values: values
        )
        let addBody = try pocketBuildCreditSubmitBody(addSubmission)
        XCTAssertNil(addBody["id"])
        XCTAssertEqual((addBody["formId"] as? NSNumber)?.int64Value, 101)
        XCTAssertEqual((addBody["sem"] as? NSNumber)?.int64Value, 20261)
        XCTAssertEqual((addBody["auditor1"] as? NSNumber)?.int64Value, 7001)
        let opts = try XCTUnwrap(addBody["formOpt"] as? [[String: Any]])
        XCTAssertEqual(opts.count, 2)
        XCTAssertEqual(opts[0]["opt"] as? Int, 1)
        XCTAssertEqual((opts[0]["credit"] as? NSNumber)?.int64Value, 8)
        XCTAssertEqual(opts[0]["value"] as? String, "部长")
        XCTAssertEqual((opts[1]["attaches"] as? [NSNumber])?.map(\.int64Value), [99])

        var editSubmission = addSubmission
        editSubmission.applicationId = 5001
        editSubmission.isVolunteerMinutes = true
        editSubmission.volunteerMinutes = 120
        let editBody = try pocketBuildCreditSubmitBody(editSubmission)
        XCTAssertEqual((editBody["id"] as? NSNumber)?.int64Value, 5001)
        XCTAssertEqual((editBody["sem"] as? NSNumber)?.int64Value, 0)
        XCTAssertEqual(editBody["zyfw"] as? Int, 120)

        var missingAttach = addSubmission
        missingAttach.values[4] = PocketCreditFieldValue(attachments: [])
        XCTAssertThrowsError(try pocketBuildCreditSubmitBody(missingAttach))
    }

    func testAttachRegisterPayloadUsesOfficialAttchTypeAndApplyUrlDetection() throws {
        let payload = pocketBuildAttachRegisterBody(filename: "cert.jpg", uploadedKey: "pu/2026/uuid.jpg")
        let list = try XCTUnwrap(payload["list"] as? [[String: Any]])
        XCTAssertEqual(list.first?["attchType"] as? String, "college-pu")
        XCTAssertEqual(list.first?["path"] as? String, "pu/2026/uuid.jpg")
        XCTAssertEqual(try pocketParseUploadedAttachmentId(#"{"code":0,"data":{"ids":[123456]}}"#), 123456)

        let multipart = pocketBuildMultipartUpload(
            token: "tok",
            key: "pu/a.jpg",
            filename: "a.jpg",
            mimeType: "image/jpeg",
            fileData: Data([0xFF, 0xD8]),
            boundary: "B123"
        )
        let text = String(decoding: multipart, as: UTF8.self)
        XCTAssertTrue(text.contains("name=\"token\""))
        XCTAssertTrue(text.contains("name=\"key\""))
        XCTAssertTrue(text.contains("name=\"fname\""))
        XCTAssertTrue(text.contains("filename=\"a.jpg\""))

        XCTAssertTrue(PocketLinks.isCreditApplyWebUrl("https://mobile.pocketuni.net/applyNew/#/"))
        XCTAssertTrue(PocketLinks.isCreditApplyWebUrl("https://mobile.pocketuni.net/applyNew/#/form?formId=101"))
        XCTAssertTrue(PocketLinks.isCreditApplyWebUrl("https://mobile.pocketuni.net/applyNew/#/myApplication"))
        XCTAssertFalse(PocketLinks.isCreditApplyWebUrl("https://mobile.pocketuni.net/applyNew/#/questionnaire"))
        XCTAssertFalse(PocketLinks.isCreditApplyWebUrl("https://mobile.pocketuni.net/activity/#/event"))
    }
}
