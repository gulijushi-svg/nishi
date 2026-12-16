import { Course, ScheduleData, dayOfWeek, initialSchedule, todayISO } from './ScheduleModel'

// Same fixture rows as NishiCore/Demo/DemoFixtures.swift. No identity, credentials or student data.
function demoCourse(name: string, place: string, teacher: string, day: number, first: number,
  last: number, weeks: number[], manual: boolean = false): Course {
  const row: Course = new Course()
  row.name = name
  row.place = place
  row.teacher = teacher
  row.campus = manual ? '' : '东校区'
  row.source = manual ? 'manual' : 'teaching'
  row.day = day
  row.first = first
  row.last = last
  row.weeks = weeks.slice()
  return row
}

export function demoSchedule(now: number = Date.now()): ScheduleData {
  const book: ScheduleData = initialSchedule(now)
  // Week 7, on the same Shanghai weekday in Home, agenda, calendar and grid.
  const elapsed: number = 6 * 7 + dayOfWeek(todayISO(now)) - 1
  book.termStart = todayISO(now - elapsed * 86400000)
  const all: number[] = []
  for (let week: number = 1; week <= 18; week++) all.push(week)
  const odd: number[] = all.filter((week: number) => week % 2 === 1)
  book.courses = [
    demoCourse('高等数学（上）', '明理楼 A-102', '陈立群', 1, 1, 2, all),
    demoCourse('数据结构', '明科楼 713', '韦国强', 1, 6, 7, all),
    demoCourse('线性代数', '明理楼 A-203', '陈立群', 2, 1, 2, all),
    demoCourse('大学英语（三）', '外语楼 304', '黄晓梅', 2, 3, 4, all),
    demoCourse('离散数学', '明理楼 A-305', '覃海燕', 3, 3, 4, all),
    demoCourse('大学物理（下）', '明理楼 B-207', '蒙志远', 3, 6, 7, all),
    demoCourse('程序设计基础实验', '明科楼 512', '韦国强', 4, 3, 5, all),
    demoCourse('大学体育（三）', '田径场', '李振华', 4, 8, 9, all),
    demoCourse('中国传统文化', '图书馆 报告厅', '梁文静', 5, 1, 2, odd),
    demoCourse('数据结构', '明科楼 713', '韦国强', 5, 3, 4, all),
    demoCourse('形势与政策', '明理楼 C-101', '罗永红', 6, 1, 2, [2, 4, 6, 8, 10, 12]),
    demoCourse('算法竞赛集训', '明科楼 408', '韦国强', 3, 11, 12, all.slice(0, 16), true)
  ]
  for (const row of book.courses) row.id = book.nextId++
  return book
}
