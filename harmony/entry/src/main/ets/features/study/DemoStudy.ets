import { AcademicBook } from './AcademicBook'
import { AcademicData, AcademicRecord, AcademicTerm, schoolTerm } from './AcademicData'
import { StudyBook, StudyEntry, saveEntry } from './StudyModel'
import { XuexitongNotice } from './XuexitongClient'
import { xuexitongNoticeData } from './XuexitongNoticeAdapter'

// The sample content comes from NishiCore/Demo/DemoFixtures.swift. It never represents a live provider.

function dataset(kind: string, received: number, rows: AcademicRecord[], term?: AcademicTerm): AcademicData {
  const data = new AcademicData()
  data.kind = kind
  data.received = received
  data.year = term?.year ?? 0
  data.semester = term?.semester ?? 0
  data.rows = rows
  return data
}

function record(key: string, title: string, detail: string): AcademicRecord {
  const row = new AcademicRecord()
  row.key = key
  row.title = title
  row.detail = detail
  return row
}

function grade(id: string, title: string, teacher: string, credit: string, category: string,
  mark: string, score: number, point: string): AcademicRecord {
  const row = record(id, title, '正常考试')
  row.owner = teacher
  row.credit = credit
  row.category = category
  row.grade = mark
  row.score = score
  row.point = point
  return row
}

function course(id: string, title: string, teacher: string, credit: string, category: string,
  place: string, time: string, seat: string = ''): AcademicRecord {
  const row = record(id, title, '')
  row.owner = teacher
  row.credit = credit
  row.category = category
  row.place = place
  row.time = time
  row.date = time.startsWith('20') ? time.slice(0, 10) : ''
  row.seat = seat
  return row
}

function bulletin(title: string, content: string, category: string, time: string): AcademicRecord {
  const row = record(title, title, content)
  row.category = category
  row.time = time
  return row
}

function notice(id: string, title: string, content: string, sender: string, time: string, at: number,
  unread: boolean, category: string, attachment: string = '', kind: string = ''): XuexitongNotice {
  const item = new XuexitongNotice()
  item.id = id
  item.title = title
  item.content = content
  item.sender = sender
  item.timeText = time
  item.timeMillis = at
  item.serverUnread = unread
  item.category = category
  item.attachmentName = attachment
  item.attachmentKind = kind
  return item
}

export function demoAcademics(now: number = Date.now()): AcademicBook {
  const book = new AcademicBook()
  const term = schoolTerm(new Date(now))
  const previous = term.semester === 1 ? new AcademicTerm(term.year - 1, 3) : new AcademicTerm(term.year, term.semester - 1)
  const day: number = 86400000
  const hour: number = 3600000
  book.sets.push(dataset('grades', now - 15 * 60000, [
    grade('CS201', '数据结构', '韦国强', '4.0', '专业必修', '93', 93.0, '4.3'),
    grade('MA201', '离散数学', '覃海燕', '3.5', '专业必修', '89', 89.0, '3.9'),
    grade('PH102', '大学物理（下）', '蒙志远', '3.5', '通识必修', '84', 84.0, '3.4'),
    grade('MA103', '线性代数', '陈立群', '3.0', '通识必修', '91', 91.0, '4.1'),
    grade('EN201', '大学英语（三）', '黄晓梅', '2.0', '通识必修', '87', 87.0, '3.7'),
    grade('CS202', '程序设计基础实验', '韦国强', '2.0', '实践环节', '优秀', 95.0, '4.5'),
    grade('GE108', '中国传统文化', '梁文静', '1.5', '通识选修', '90', 90.0, '4.0')
  ], term))
  book.sets.push(dataset('grades', now - 30 * day, [
    grade('MA101', '高等数学（上）', '陈立群', '5.0', '通识必修', '88', 88.0, '3.8'),
    grade('CS101', '高级语言程序设计', '韦国强', '4.0', '专业必修', '92', 92.0, '4.2'),
    grade('EN102', '大学英语（二）', '黄晓梅', '2.0', '通识必修', '85', 85.0, '3.5'),
    grade('PE102', '大学体育（二）', '李振华', '1.0', '通识必修', '良好', 82.0, '3.2'),
    grade('PO101', '思想道德与法治', '罗永红', '3.0', '通识必修', '89', 89.0, '3.9')
  ], previous))
  book.sets.push(dataset('exams', now, [
    course('exam0', '数据结构', '韦国强', '4.0', '期末考试', '明理楼 A-201', '2026-12-18 09:00–11:00', '18号'),
    course('exam1', '离散数学', '覃海燕', '3.5', '期末考试', '明理楼 B-305', '2026-12-20 14:30–16:30', '07号'),
    course('exam2', '大学物理（下）', '蒙志远', '3.5', '期末考试', '明理楼 B-207', '2026-12-23 09:00–11:00', '24号')
  ], term))
  book.sets.push(dataset('selected', now, [
    course('CS201', '数据结构', '韦国强', '4.0', '专业必修', '明科楼 713', '周一 6-7节'),
    course('MA201', '离散数学', '覃海燕', '3.5', '专业必修', '明理楼 A-305', '周三 3-4节'),
    course('PH102', '大学物理（下）', '蒙志远', '3.5', '通识必修', '明理楼 B-207', '周三 6-7节')
  ], term))
  book.sets.push(dataset('news', now, [
    bulletin('关于期末考试考场安排的通知', '本学期期末集中考试将于第 17–18 周进行，请携带学生证与身份证准时参加。', '教务通知', '2026-12-01 10:00'),
    bulletin('数据结构实验调课通知', '第 14 周周四 3–5 节数据结构实验调整至明科楼 512。', '调课通知', '2026-11-28 16:20')
  ]))
  book.sets.push(dataset('overview', now, [
    record('gpa', '平均学分绩点', '3.92'), record('required', '要求学分', '160'),
    record('earned', '获得学分', '78.5'), record('pass', '已通过课程', '24'), record('fail', '未通过课程', '0')
  ]))
  book.sets.push(xuexitongNoticeData([
    notice('n901', '第4章作业提醒（距截止还有18小时）',
      '课程名称：数据结构\n作业名称：第4章 二叉树遍历与线索化\n你的作业仍未提交，还有 18 小时 25 分钟就要结束。',
      '学习通知', '今天 12:15', now - 2 * hour, true, 'HOMEWORK', '第4章 二叉树遍历与线索化', 'work'),
    notice('n902', '《离散数学》第三章在线练习',
      '课程名称：离散数学\n作业名称：命题逻辑与推理演算\n截止时间：2026-12-12 23:55',
      '覃海燕', '昨天 19:20', now - day, true, 'HOMEWORK', '命题逻辑与推理演算', 'work'),
    notice('n903', '大学物理（下）期中测验',
      '课程名称：大学物理（下）\n考试名称：期中测验\n考试时间：12-15 19:00 至 12-15 21:00\n考试地点：明理楼 B-207',
      '蒙志远', '2天前', now - 2 * day, false, 'HOMEWORK', '期中测验', 'exam'),
    notice('n904', '【调课通知】数据结构本周四调整到周五',
      '课程名称：数据结构\n因任课教师外出参加教学研讨会，本周四第3-5节调整到周五第3-4节，上课地点在明科楼 512（计算机室1）。',
      '韦国强', '今天 10:05', now - 4 * hour, true, 'ANNOUNCEMENT'),
    notice('n905', '手势签到',
      '课程名称：离散数学\n覃海燕 发起了手势签到，请在 5 分钟内完成。',
      '覃海燕', '昨天 09:41', now - day - 2 * hour, false, 'SIGNIN'),
    notice('n906', '关于期末教学检查的通知',
      '各二级学院：本学期期末教学检查将于第 16 周开展，请同学们按时完成教学评价。',
      '教务处', '5天前', now - 5 * day, false, 'ANNOUNCEMENT')
  ], now))
  return book
}

function note(course: string, kind: string, body: string, done: boolean, alarm: number = 0): StudyEntry {
  const entry = new StudyEntry()
  entry.course = course
  entry.kind = kind
  entry.body = body
  entry.done = done
  entry.alarmAt = alarm
  return entry
}

export function demoNotebook(now: number = Date.now()): StudyBook {
  let book = new StudyBook()
  book = saveEntry(book, note('数据结构', 'task',
    '第4章习题 4-1 ~ 4-10，重点：二叉树遍历的非递归写法\n23:55 前交到学习通', false, now + 86400000), now - 3600000)
  book = saveEntry(book, note('数据结构', 'focus',
    '期中考点：\n1. 二叉树前中后序遍历与层序遍历\n2. 哈夫曼树的构造与编码长度计算\n3. B 树与 B+ 树的区别', false), now - 86400000)
  book = saveEntry(book, note('大学物理（下）', 'note',
    '麦克斯韦方程组积分与微分形式对应关系，闭卷考试可带无编程计算器。', true), now - 86400000)
  return book
}
