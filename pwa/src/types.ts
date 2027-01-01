export interface PeriodTime { start: string; end: string }

export interface CourseBlock {
  name: string
  place: string
  teacher: string
  campus: string
  dayOfWeek: number
  startPeriod: number
  endPeriod: number
  weeks: number[]
  sample?: boolean
  source?: 'manual' | 'teaching'
}

export interface CourseNote {
  kind: '作业' | '笔记' | '考点'
  course: string
  content: string
  due: string
  done: boolean
  sample?: boolean
}

export interface GradeRecord {
  title: string
  grade: string
  credit: number
  gradePoint: number | null
  sample?: boolean
  source?: 'manual' | 'teaching'
}

export interface ExamItem {
  course: string
  time: string
  place: string
  campus: string
  seat: string
  examName: string
}

export interface NoticeTask {
  key: string
  kind: string
  courseName: string
  title: string
  deadline: string
  notSubmitted: boolean
  reminderCount: number
  timeText: string
  url: string
}

export interface NoticeChange {
  noticeId: string
  kind: 'MOVE' | 'SWAP' | 'CANCEL' | 'SYNC_HINT'
  kindLabel: string
  courseName: string
  toDay: number | null
  toStartPeriod: number | null
  toEndPeriod: number | null
  place: string
  excerpt: string
  timeText: string
}

export interface RawNotice {
  id: string
  title: string
  content: string
  sender: string
  timeText: string
  unread: boolean
  category: string
  deadline: string
  attachmentName: string
  attachmentUrl: string
}

export interface ElectricityRoom {
  roomName: string
  remainingKwh: number
  usedKwh: number
  isPoweredOn: boolean
  roomVerify: string
}

export interface ParcelItem {
  id?: string
  source?: 'local' | 'taobao' | 'sf' | 'pdd'
  code: string
  carrier: string
  station: string
  stationAddress?: string
  trackingNo: string
  receivedAt: number
  status: '待取件' | '已签收'
  summary?: string
  statusText?: string
  transit?: boolean
  rawMeta?: { stationId: string; stationType: string; cpCode: string; mimp?: boolean; shippingId?: string; shippingName?: string; orderSn?: string }
}

export interface Announcement {
  id: string
  title: string
  summary: string
  content: string
  level: 'info' | 'success' | 'warn'
  version?: string
  active: boolean
  createdAt: number
}

export interface FeedbackTicket {
  id: string
  category: string
  contact: string
  status: 'open' | 'replied' | 'closed'
  createdAt: number
  updatedAt: number
  messages: { role: 'user' | 'admin'; text: string; ts: number }[]
}

export interface TeachingTerm { xnm: number; term: number }

export interface TeachingSchedule extends TeachingTerm {
  courses: CourseBlock[]
  student?: AccountsSummary['teaching']['student']
  currentWeek?: number | null
  termStart?: string | null
  weekCount?: number | null
  termMetadataEstimated?: boolean
}

export interface AppState {
  teachingTerm?: TeachingTerm
  termStart: string
  weekCount: number
  periods: PeriodTime[]
  courses: CourseBlock[]
  notes: CourseNote[]
  grades: GradeRecord[]
  exams: ExamItem[]
  /** Epoch ms of the last successful exam sync (absent in older caches). */
  examsSyncedAt?: number
  notices: { tasks: NoticeTask[]; changes: NoticeChange[]; notices: RawNotice[]; syncedAt: number }
  electricity: { account: string; rooms: ElectricityRoom[]; fetchedAt: number; threshold: number }
  parcels: ParcelItem[]
  doneTaskKeys: string[]
  starredWater: string
  starredWash: number[]
  studentName: string
  teachingAccount?: string
  academicVault?: Record<string, { courses: CourseBlock[]; grades: GradeRecord[] }>
  showWeekend: boolean
  demo: boolean
  onboarded: boolean
}

export interface AccountsSummary {
  teaching: { connected: boolean; account?: string; student?: { id: string; name: string; major?: string; className?: string } | null }
  xuexitong: { connected: boolean; account?: string }
  water: { connected: boolean; phone?: string }
  wash: { connected: boolean; phone?: string }
  pocket: { connected: boolean; studentId?: string; realname?: string; userName?: string }
  pickup?: {
    taobao?: { connected: boolean; mobile?: string; nick?: string }
    sf?: { connected: boolean; phone?: string; mobile?: string; hasYjy?: boolean; hasMimp?: boolean }
    pdd?: { connected: boolean; nickname?: string; userId?: string }
  }
}

export type RootTab = 'home' | 'schedule' | 'study' | 'profile'
export type SubRoute =
  | null
  | 'water'
  | 'wash'
  | 'electricity'
  | 'pickup'
  | 'pocket'
  | 'classroom'
  | 'grades'
  | 'exams'
  | 'notices'
  | 'notes'
  | 'feedback'
  | 'appearance'
  | 'accounts'
