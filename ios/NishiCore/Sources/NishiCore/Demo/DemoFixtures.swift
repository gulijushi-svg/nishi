import Foundation

public enum DemoFixtures {
    public static func schedule(term: TermSpec = TermCalculator.autoTerm(), now: Date = Date()) -> CachedSchedule {
        let nowMillis = Int64(now.timeIntervalSince1970 * 1000)
        return CachedSchedule(
            xnm: term.xnm,
            term: term.term,
            fetchedAt: nowMillis,
            student: StudentInfo(
                name: "演示同学",
                studentId: "2024010101",
                className: "24计算机科学与技术1班",
                department: "电子信息与人工智能学院",
                major: "计算机科学与技术",
                grade: "2024"
            ),
            courses: courses()
        )
    }

    public static func courses() -> [CourseBlock] {
        let allWeeks = Array(1...18)
        let oddWeeks = allWeeks.filter { $0 % 2 == 1 }
        return [
            CourseBlock(name: "高等数学（上）", place: "明理楼 A-102", teacher: "陈立群", campus: "东校区", dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "数据结构", place: "明科楼 713", teacher: "韦国强", campus: "东校区", dayOfWeek: 1, startPeriod: 6, endPeriod: 7, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "线性代数", place: "明理楼 A-203", teacher: "陈立群", campus: "东校区", dayOfWeek: 2, startPeriod: 1, endPeriod: 2, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "大学英语（三）", place: "外语楼 304", teacher: "黄晓梅", campus: "东校区", dayOfWeek: 2, startPeriod: 3, endPeriod: 4, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "离散数学", place: "明理楼 A-305", teacher: "覃海燕", campus: "东校区", dayOfWeek: 3, startPeriod: 3, endPeriod: 4, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "大学物理（下）", place: "明理楼 B-207", teacher: "蒙志远", campus: "东校区", dayOfWeek: 3, startPeriod: 6, endPeriod: 7, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "程序设计基础实验", place: "明科楼 512", teacher: "韦国强", campus: "东校区", dayOfWeek: 4, startPeriod: 3, endPeriod: 5, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "大学体育（三）", place: "田径场", teacher: "李振华", campus: "东校区", dayOfWeek: 4, startPeriod: 8, endPeriod: 9, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "中国传统文化", place: "图书馆 报告厅", teacher: "梁文静", campus: "东校区", dayOfWeek: 5, startPeriod: 1, endPeriod: 2, weeks: oddWeeks, weeksText: "1-17周(单)"),
            CourseBlock(name: "数据结构", place: "明科楼 713", teacher: "韦国强", campus: "东校区", dayOfWeek: 5, startPeriod: 3, endPeriod: 4, weeks: allWeeks, weeksText: "1-18周"),
            CourseBlock(name: "形势与政策", place: "明理楼 C-101", teacher: "罗永红", campus: "东校区", dayOfWeek: 6, startPeriod: 1, endPeriod: 2, weeks: [2, 4, 6, 8, 10, 12], weeksText: "2-12周(双)"),
        ]
    }

    public static func customCourses() -> [CustomCourse] {
        [
            CustomCourse(
                name: "算法竞赛集训",
                place: "明科楼 408",
                teacher: "韦国强",
                dayOfWeek: 3,
                startPeriod: 11,
                endPeriod: 12,
                startWeek: 1,
                endWeek: 16
            ),
        ]
    }

    public static func notes(now: Date = Date()) -> [CourseNote] {
        let nowMs = Int64(now.timeIntervalSince1970 * 1000)
        let tomorrowMs = nowMs + 86_400_000
        return [
            CourseNote(
                id: "note-1",
                course: "数据结构",
                kind: .homework,
                content: "第4章习题 4-1 ~ 4-10，重点：二叉树遍历的非递归写法\n23:55 前交到学习通",
                remindAt: tomorrowMs,
                remindText: "明天 08:00",
                done: false,
                createdAt: nowMs - 2 * 86_400_000,
                updatedAt: nowMs - 3_600_000
            ),
            CourseNote(
                id: "note-2",
                course: "数据结构",
                kind: .point,
                content: "期中考点：\n1. 二叉树前中后序遍历与层序遍历\n2. 哈夫曼树的构造与编码长度计算\n3. B 树与 B+ 树的区别",
                done: false,
                createdAt: nowMs - 86_400_000,
                updatedAt: nowMs - 86_400_000
            ),
            CourseNote(
                id: "note-3",
                course: "大学物理（下）",
                kind: .note,
                content: "麦克斯韦方程组积分与微分形式对应关系，闭卷考试可带无编程计算器。",
                done: true,
                createdAt: nowMs - 4 * 86_400_000,
                updatedAt: nowMs - 86_400_000
            ),
        ]
    }

    public static func courseChanges(now: Date = Date()) -> [CourseChange] {
        let nowMs = Int64(now.timeIntervalSince1970 * 1000)
        return [
            CourseChange(type: ChangeType.changed, course: "数据结构", detail: "本周四 3–5 节 · 明科楼 512 → 周五 3–4 节", detectedAt: nowMs),
            CourseChange(type: ChangeType.added, course: "中国传统文化", detail: "周五 1–2 节 · 图书馆 报告厅", detectedAt: nowMs),
        ]
    }

    public static func gradeSnapshots(term: TermSpec = TermCalculator.autoTerm(), now: Date = Date()) -> [GradeSnapshot] {
        let nowMs = Int64(now.timeIntervalSince1970 * 1000)
        let prevRank = term.rank - 1
        let prevTerm = TermSpec(xnm: (prevRank - 1) / 3, term: (prevRank - 1) % 3 + 1)
        let current = GradeSnapshot(
            xnm: term.xnm,
            term: term.term,
            fetchedAt: nowMs - 15 * 60_000,
            studentName: "演示同学",
            records: [
                GradeRecord(courseId: "CS201", title: "数据结构", teacher: "韦国强", credit: 4.0, category: "专业必修", nature: "必修", grade: "93", score: 93.0, gradePoint: 4.3, gradeNature: "正常考试"),
                GradeRecord(courseId: "MA201", title: "离散数学", teacher: "覃海燕", credit: 3.5, category: "专业必修", nature: "必修", grade: "89", score: 89.0, gradePoint: 3.9, gradeNature: "正常考试"),
                GradeRecord(courseId: "PH102", title: "大学物理（下）", teacher: "蒙志远", credit: 3.5, category: "通识必修", nature: "必修", grade: "84", score: 84.0, gradePoint: 3.4, gradeNature: "正常考试"),
                GradeRecord(courseId: "MA103", title: "线性代数", teacher: "陈立群", credit: 3.0, category: "通识必修", nature: "必修", grade: "91", score: 91.0, gradePoint: 4.1, gradeNature: "正常考试"),
                GradeRecord(courseId: "EN201", title: "大学英语（三）", teacher: "黄晓梅", credit: 2.0, category: "通识必修", nature: "必修", grade: "87", score: 87.0, gradePoint: 3.7, gradeNature: "正常考试"),
                GradeRecord(courseId: "CS202", title: "程序设计基础实验", teacher: "韦国强", credit: 2.0, category: "实践环节", nature: "必修", grade: "优秀", score: 95.0, gradePoint: 4.5, gradeNature: "正常考试"),
                GradeRecord(courseId: "GE108", title: "中国传统文化", teacher: "梁文静", credit: 1.5, category: "通识选修", nature: "选修", grade: "90", score: 90.0, gradePoint: 4.0, gradeNature: "正常考试"),
            ]
        )
        let previous = GradeSnapshot(
            xnm: prevTerm.xnm,
            term: prevTerm.term,
            fetchedAt: nowMs - 30 * 86_400_000,
            studentName: "演示同学",
            records: [
                GradeRecord(courseId: "MA101", title: "高等数学（上）", teacher: "陈立群", credit: 5.0, category: "通识必修", nature: "必修", grade: "88", score: 88.0, gradePoint: 3.8, gradeNature: "正常考试"),
                GradeRecord(courseId: "CS101", title: "高级语言程序设计", teacher: "韦国强", credit: 4.0, category: "专业必修", nature: "必修", grade: "92", score: 92.0, gradePoint: 4.2, gradeNature: "正常考试"),
                GradeRecord(courseId: "EN102", title: "大学英语（二）", teacher: "黄晓梅", credit: 2.0, category: "通识必修", nature: "必修", grade: "85", score: 85.0, gradePoint: 3.5, gradeNature: "正常考试"),
                GradeRecord(courseId: "PE102", title: "大学体育（二）", teacher: "李振华", credit: 1.0, category: "通识必修", nature: "必修", grade: "良好", score: 82.0, gradePoint: 3.2, gradeNature: "正常考试"),
                GradeRecord(courseId: "PO101", title: "思想道德与法治", teacher: "罗永红", credit: 3.0, category: "通识必修", nature: "必修", grade: "89", score: 89.0, gradePoint: 3.9, gradeNature: "正常考试"),
            ]
        )
        return [current, previous]
    }

    public static func notices(now: Date = Date()) -> [XuexitongNotice] {
        let nowMs = Int64(now.timeIntervalSince1970 * 1000)
        let hour: Int64 = 3_600_000
        let day: Int64 = 86_400_000
        return [
            XuexitongNotice(
                id: "n901", title: "第4章作业提醒（距截止还有18小时）",
                content: "课程名称：数据结构\n作业名称：第4章 二叉树遍历与线索化\n你的作业仍未提交，还有 18 小时 25 分钟就要结束。",
                sender: "学习通知", timeText: "今天 12:15", timeMillis: nowMs - 2 * hour,
                serverUnread: true, category: .homework,
                attachmentName: "第4章 二叉树遍历与线索化", attachmentKind: "work",
                attachmentUrl: "https://mooc1.chaoxing.com/work/doHomeWorkNew?taskrefId=90101&x=1"
            ),
            XuexitongNotice(
                id: "n902", title: "《离散数学》第三章在线练习",
                content: "课程名称：离散数学\n作业名称：命题逻辑与推理演算\n截止时间：2026-12-12 23:55",
                sender: "覃海燕", timeText: "昨天 19:20", timeMillis: nowMs - day,
                serverUnread: true, category: .homework,
                attachmentName: "命题逻辑与推理演算", attachmentKind: "work",
                attachmentUrl: "https://mooc1.chaoxing.com/work/doHomeWorkNew?taskrefId=90201&x=1"
            ),
            XuexitongNotice(
                id: "n903", title: "大学物理（下）期中测验",
                content: "课程名称：大学物理（下）\n考试名称：期中测验\n考试时间：12-15 19:00 至 12-15 21:00\n考试地点：明理楼 B-207",
                sender: "蒙志远", timeText: "2天前", timeMillis: nowMs - 2 * day,
                serverUnread: false, category: .homework,
                attachmentName: "期中测验", attachmentKind: "exam",
                attachmentUrl: "https://mooc1.chaoxing.com/exam/test?taskrefId=90311&x=1"
            ),
            XuexitongNotice(
                id: "n904", title: "【调课通知】数据结构本周四调整到周五",
                content: "课程名称：数据结构\n因任课教师外出参加教学研讨会，本周四第3-5节调整到周五第3-4节，上课地点在明科楼 512（计算机室1）。",
                sender: "韦国强", timeText: "今天 10:05", timeMillis: nowMs - 4 * hour,
                serverUnread: true, category: .announcement
            ),
            XuexitongNotice(
                id: "n905", title: "手势签到",
                content: "课程名称：离散数学\n覃海燕 发起了手势签到，请在 5 分钟内完成。",
                sender: "覃海燕", timeText: "昨天 09:41", timeMillis: nowMs - day - 2 * hour,
                serverUnread: false, category: .signin
            ),
            XuexitongNotice(
                id: "n906", title: "关于期末教学检查的通知",
                content: "各二级学院：本学期期末教学检查将于第 16 周开展，请同学们按时完成教学评价。",
                sender: "教务处", timeText: "5天前", timeMillis: nowMs - 5 * day,
                serverUnread: false, category: .announcement
            ),
        ]
    }

    public static func electricitySnapshot(now: Date = Date()) -> ElectricitySnapshot {
        let nowMs = Int64(now.timeIntervalSince1970 * 1000)
        return ElectricitySnapshot(
            rooms: [
                ElectricityRoom(
                    roomName: "东校区 · 3号公寓 412",
                    usedKwh: 158.4,
                    remainingKwh: 42.6,
                    isPoweredOn: true,
                    roomVerify: "DEMO-ROOM-412"
                ),
            ],
            fetchedAt: nowMs - 10 * 60_000
        )
    }

    public static func exams() -> [ExamRecord] {
        [
            ExamRecord(title: "数据结构", time: "2026-12-18 09:00–11:00", place: "明理楼 A-201", seat: "18号", teacher: "韦国强", examName: "期末考试", credit: "4.0"),
            ExamRecord(title: "离散数学", time: "2026-12-20 14:30–16:30", place: "明理楼 B-305", seat: "07号", teacher: "覃海燕", examName: "期末考试", credit: "3.5"),
            ExamRecord(title: "大学物理（下）", time: "2026-12-23 09:00–11:00", place: "明理楼 B-207", seat: "24号", teacher: "蒙志远", examName: "期末考试", credit: "3.5"),
        ]
    }

    public static func academicNotices() -> [AcademicNotice] {
        [
            AcademicNotice(title: "关于期末考试考场安排的通知", content: "本学期期末集中考试将于第 17–18 周进行，请携带学生证与身份证准时参加。", type: "教务通知", time: "2026-12-01 10:00"),
            AcademicNotice(title: "数据结构实验调课通知", content: "第 14 周周四 3–5 节数据结构实验调整至明科楼 512。", type: "调课通知", time: "2026-11-28 16:20"),
        ]
    }

    public static func selectedCourses() -> [SelectedCourse] {
        [
            SelectedCourse(courseId: "CS201", classId: "JXB-01", doId: "DO-01", title: "数据结构", teacher: "韦国强", credit: "4.0", category: "专业必修", place: "明科楼 713", time: "周一 6-7节"),
            SelectedCourse(courseId: "MA201", classId: "JXB-02", doId: "DO-02", title: "离散数学", teacher: "覃海燕", credit: "3.5", category: "专业必修", place: "明理楼 A-305", time: "周三 3-4节"),
            SelectedCourse(courseId: "PH102", classId: "JXB-03", doId: "DO-03", title: "大学物理（下）", teacher: "蒙志远", credit: "3.5", category: "通识必修", place: "明理楼 B-207", time: "周三 6-7节"),
        ]
    }

    public static func waterDevices() -> [WaterDevice] {
        [
            WaterDevice(id: "DEMO-WATER-01", name: "示例饮水机 · 教学楼一层"),
            WaterDevice(id: "DEMO-WATER-02", name: "示例饮水机 · 图书馆二层"),
        ]
    }

    public static func washDevices() -> [WashDevice] {
        [
            WashDevice(goodsId: 101, goodsName: "洗衣机 01 · 滚筒", orgId: 1, orgName: "东校区 · 3号公寓洗衣房", workStatus: 10, shopId: "1"),
            WashDevice(goodsId: 102, goodsName: "洗衣机 02 · 滚筒", orgId: 1, orgName: "东校区 · 3号公寓洗衣房", workStatus: 10, shopId: "1"),
            WashDevice(goodsId: 103, goodsName: "烘干机 03", orgId: 1, orgName: "东校区 · 3号公寓洗衣房", workStatus: 20, shopId: "1"),
        ]
    }

    public static func washOrders() -> [WashOrderItem] {
        [
            WashOrderItem(id: "ord-1", orderNo: "ORD20261201001", orderType: 1, orderStatus: 3, createTime: "今天 14:20", markPrice: "4.00", payPrice: "3.00", machineType: 1, machineName: "洗衣机 01 · 滚筒", shopName: "3号公寓洗衣房", markMinutes: 35, machineFunctionName: "标准洗"),
            WashOrderItem(id: "ord-2", orderNo: "ORD20261128002", orderType: 1, orderStatus: 4, createTime: "11-28 20:10", markPrice: "3.00", payPrice: "3.00", machineType: 2, machineName: "烘干机 03", shopName: "3号公寓洗衣房", markMinutes: 30, machineFunctionName: "低温烘干"),
        ]
    }
}
