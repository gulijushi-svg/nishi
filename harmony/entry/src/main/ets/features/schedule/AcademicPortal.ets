import { webview } from '@kit.ArkWeb'
import { SCHOOL_LOGIN_URL, isSchoolAuthenticatedCandidate, isSchoolPage } from '../../core/net/SchoolOrigin'
import { AcademicData, AcademicTerm } from '../study/AcademicData'
import { AcademicFeed, AcademicQuery, WebGradeResult, fetchWebGradeEvidence } from '../study/AcademicFeed'
import { SCHOOL, WEB_TIMETABLE_URL, ScheduleFeed, ScheduleQuery, WebTimetableTerm, fetchCourses, parseWebTimetableTerm,
  readTimetableTermScript, scriptResult, startScript, takeScript } from './PortalProtocol'
import { ParityPageTitle } from '../profile/ParitySettings'
import { httpTeachingFailure, teachingDiagnosticHelp, webTeachingFailure } from '../teaching/TeachingProtocol'

class DocumentFeed implements ScheduleFeed {
  private operation: (query: ScheduleQuery) => Promise<string>
  private valid: () => boolean

  constructor(operation: (query: ScheduleQuery) => Promise<string>, valid: () => boolean) {
    this.operation = operation
    this.valid = valid
  }

  active(): boolean {
    return this.valid()
  }

  read(query: ScheduleQuery): Promise<string> {
    return this.operation(query)
  }
}

class GradeDocument implements AcademicFeed {
  private source: DocumentFeed

  constructor(source: DocumentFeed) {
    this.source = source
  }

  active(): boolean {
    return this.source.active()
  }

  async read(source: AcademicQuery): Promise<string> {
    const query: ScheduleQuery = new ScheduleQuery()
    query.origin = source.origin
    query.path = source.path
    query.form = source.form
    query.method = source.method
    return this.source.read(query)
  }
}

/** Original Android fallback only: official Web login → 读取成绩 / 读取当前课表.
 * No new login form, cookie extraction, JS bridge, raw import or exposed generic endpoint. */
@Component
export struct AcademicPortal {
  @Prop scope: string = 'schedule'
  @Prop year: number = 2026
  @Prop semester: number = 1
  onAcademicResponse: ((data: AcademicData) => void) | undefined = undefined
  onGradeResponse: ((data: AcademicData, student: string) => void) | undefined = undefined
  onScheduleResponse: ((text: string, year: number, term: number) => void) | undefined = undefined
  onResponse: (text: string) => void = (_text: string) => {}
  onClose: () => void = () => {}
  @State private message: string = '请在网页中登录教务系统'
  @State private ready: boolean = false
  @State private querying: boolean = false
  @State private blocked: boolean = false
  private controller: webview.WebviewController = new webview.WebviewController()
  private serial: number = 0
  private epoch: number = 0
  private alive: boolean = false

  aboutToAppear(): void {
    this.alive = true
  }

  aboutToDisappear(): void {
    this.alive = false
    this.epoch++
  }

  private supported(): boolean {
    return this.scope === 'grades' || this.scope === 'schedule'
  }

  private intercept(request: WebResourceRequest): boolean {
    if (isSchoolPage(request.getRequestUrl())) return false
    if (request.isMainFrame()) this.message = '已阻止离开郑州师范学院教务系统'
    return true
  }

  private stop(message: string): void {
    this.epoch++
    this.ready = false
    this.querying = false
    this.blocked = true
    this.message = message
    try { this.controller.stop() } catch { /* Web released */ }
  }

  private changed(url: string, committed: boolean): void {
    this.epoch++
    this.querying = false
    this.ready = false
    if (this.blocked) return
    if (!isSchoolPage(url)) {
      this.stop('非教务系统地址，已停止加载')
      return
    }
    if (!committed) return
    this.ready = isSchoolAuthenticatedCandidate(url)
    this.message = this.ready ? (this.scope === 'grades' ? '登录后可读取所选学期成绩' : '登录后可读取当前课表') :
      '请在网页中登录教务系统'
  }

  private current(token: number): boolean {
    if (!this.alive || this.blocked || token !== this.epoch || !this.ready) return false
    try { return isSchoolAuthenticatedCandidate(this.controller.getUrl()) } catch { return false }
  }

  private restartWeb(): void {
    this.epoch++
    this.ready = false
    this.message = '请在网页中登录教务系统'
    if (this.blocked) { this.blocked = false; return }
    try { this.controller.loadUrl(SCHOOL_LOGIN_URL) } catch { this.stop('网页暂时不可用，请返回后重试') }
  }

  private openTimetable(): void {
    if (this.scope !== 'schedule' || this.querying || this.blocked) return
    this.epoch++
    this.ready = false
    try { this.controller.loadUrl(WEB_TIMETABLE_URL) } catch { this.stop('无法打开课表页，请返回后重试') }
  }

  private onTimetable(): boolean {
    try { return this.controller.getUrl().split('?')[0] === WEB_TIMETABLE_URL.split('?')[0] } catch { return false }
  }

  private async read(query: ScheduleQuery, token: number): Promise<string> {
    if (query.origin !== SCHOOL || !this.current(token)) throw new Error('SESSION_CHANGED')
    const serial: number = ++this.serial
    const start: string = scriptResult(await this.controller.runJavaScript(startScript(query, serial)))
    if (start !== 'started') throw new Error('NOT_READY')
    const deadline: number = Date.now() + 14500
    for (let attempt: number = 0; attempt < 75 && Date.now() <= deadline; attempt++) {
      await new Promise<void>((resolve: () => void) => { setTimeout(() => resolve(), 200) })
      if (!this.current(token)) throw new Error('SESSION_CHANGED')
      const raw: string = scriptResult(await this.controller.runJavaScript(takeScript(query, serial)))
      if (!this.current(token)) throw new Error('SESSION_CHANGED')
      if (raw.startsWith('ok:')) return raw.slice(3)
      if (raw !== 'waiting') throw new Error('INTERRUPTED')
    }
    throw new Error('TIMED_OUT')
  }

  private async run(): Promise<void> {
    if (!this.supported() || this.querying || !this.current(this.epoch)) return
    const token: number = this.epoch
    this.querying = true
    this.message = this.scope === 'grades' ? '正在读取成绩…' : '正在读取当前课表…'
    const feed: DocumentFeed = new DocumentFeed(
      (query: ScheduleQuery) => this.read(query, token), () => this.current(token)
    )
    try {
      if (this.scope === 'schedule') {
        const result: string = scriptResult(await this.controller.runJavaScript(readTimetableTermScript()))
        if (!this.current(token)) throw new Error('SESSION_CHANGED')
        const selected: WebTimetableTerm = parseWebTimetableTerm(result)
        const raw: string = await fetchCourses(feed, selected.year, selected.semester)
        if (this.current(token)) {
          if (this.onScheduleResponse !== undefined) this.onScheduleResponse(raw, selected.year, selected.semester)
          else this.onResponse(raw)
        }
      } else {
        const result: WebGradeResult = await fetchWebGradeEvidence(new GradeDocument(feed),
          new AcademicTerm(this.year, this.semester))
        if (this.current(token)) {
          if (this.onGradeResponse !== undefined) this.onGradeResponse(result.data, result.verifiedStudent)
          else if (this.onAcademicResponse !== undefined) this.onAcademicResponse(result.data)
        }
      }
    } catch (error) {
      if (!this.alive || token !== this.epoch) return
      const code: string = error instanceof Error ? error.message : ''
      this.message = code === 'SESSION_REQUIRED' || code === 'SESSION_CHANGED' ?
        '登录已失效，请重新登录' : code === 'TIMETABLE_TERM_REQUIRED' ?
          '请先打开课表页并选择学期' : code === 'TERM_MISMATCH' ?
            '教务返回的学期与所选学期不一致，原课表未修改。' : code === 'WEB_OWNER_MISMATCH' ?
              '教务返回的学号不一致，原课表未修改。' : '未读取到数据，请确认已登录。原有记录未改动。'
    } finally {
      if (this.alive && token === this.epoch) this.querying = false
    }
  }

  build() {
    Column({ space: 8 }) {
      ParityPageTitle({ title: this.scope === 'grades' ? '网页读取成绩' : '网页导入课表',
        canBack: true, back: this.onClose })
      if (!this.blocked && this.supported()) {
        Web({ src: SCHOOL_LOGIN_URL, controller: this.controller, incognitoMode: true })
          .width('100%').layoutWeight(1).javaScriptAccess(true).domStorageAccess(true)
          .fileAccess(false).geolocationAccess(false).multiWindowAccess(false).allowWindowOpenMethod(false)
          .mixedMode(MixedMode.None)
          .onLoadIntercept((event: OnLoadInterceptEvent) => this.intercept(event.data))
          .onOverrideUrlLoading((request: WebResourceRequest) => this.intercept(request))
          .onPageBegin((event: OnPageBeginEvent) => this.changed(event.url, false))
          .onPageEnd((event: OnPageEndEvent) => this.changed(event.url, true))
          .onSslErrorEventReceive((event: OnSslErrorEventReceiveEvent) => {
            event.handler.handleCancel()
            if (!this.blocked) this.stop(teachingDiagnosticHelp('NISHI-WEB-TLS'))
          })
          .onErrorReceive((event: OnErrorReceiveEvent) => {
            if (this.blocked || !event.request.isMainFrame()) return
            const code: number = event.error.getErrorCode()
            // Aborted navigations can occur during normal redirects or when reopening the Web view.
            if (code !== -3) this.stop(teachingDiagnosticHelp(webTeachingFailure(code)))
          })
          .onHttpErrorReceive((event: OnHttpErrorReceiveEvent) => {
            if (this.blocked || !event.request.isMainFrame()) return
            this.stop(teachingDiagnosticHelp(httpTeachingFailure('WEB', event.response.getResponseCode())))
          })
          .enabled(!this.querying)
      } else { Blank() }
      Column({ space: 9 }) {
        Text(this.message).fontSize(13).lineHeight(19).fontColor($r('app.color.nishi_muted'))
        Row({ space: 8 }) {
          Button(this.scope === 'grades' || this.blocked ? '重新登录' : '打开课表页').height(45).layoutWeight(1).fontSize(13)
            .backgroundColor($r('app.color.nishi_accent_soft')).fontColor($r('app.color.nishi_accent'))
            .enabled(this.supported() && !this.querying).onClick(() => {
              if (this.scope === 'grades' || this.blocked) this.restartWeb(); else this.openTimetable()
            })
          Button(this.scope === 'grades' ? '读取成绩' : '读取当前课表').height(45).layoutWeight(1).fontSize(13)
            .backgroundColor($r('app.color.nishi_action')).fontColor($r('app.color.nishi_on_action'))
            .enabled(this.supported() && this.ready && !this.blocked && !this.querying &&
              (this.scope !== 'schedule' || this.onTimetable())).onClick(() => this.run())
        }.width('100%')
        Text('登录由教务网页处理；泥石不保存或上传教务密码。')
          .fontSize(11).lineHeight(17).fontColor($r('app.color.nishi_muted'))
      }.width('100%').alignItems(HorizontalAlign.Start).padding(12).backgroundColor($r('app.color.nishi_surface'))
    }.padding({ left: 13, right: 13, top: 5, bottom: 10 }).width('100%').height('100%')
      .backgroundColor($r('app.color.nishi_bg'))
  }
}
