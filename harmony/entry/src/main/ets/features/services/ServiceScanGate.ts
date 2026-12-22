// Single-flight ScanKit lifecycle gate shared by WaterParity and WashParity.
// Distinguishes temporary ScanKit overlay/backgrounding from page destruction, demo switch, or account logout.

export class ScanOutcome {
  kind: string
  value: string

  constructor(kind: string, value: string = '') {
    this.kind = kind
    this.value = value
  }
}

export class CampusScanGate {
  private alive: boolean = false
  private active: boolean = false
  private inFlight: boolean = false
  private nextToken: number = 0
  private flightToken: number = 0
  private flightStamp: string = ''
  private pending: ScanOutcome | undefined = undefined
  private pendingStamp: string = ''

  mount(active: boolean): void {
    this.alive = true
    this.active = active
  }

  destroy(): void {
    this.alive = false
    this.active = false
    this.invalidate()
  }

  invalidate(): void {
    this.inFlight = false
    this.flightToken = 0
    this.flightStamp = ''
    this.pending = undefined
    this.pendingStamp = ''
    this.nextToken++
  }

  isScanning(): boolean {
    return this.inFlight
  }

  hasPending(): boolean {
    return this.pending !== undefined
  }

  isBusy(): boolean {
    return this.inFlight || this.pending !== undefined
  }

  begin(stamp: string): number {
    if (!this.alive || !this.active || this.inFlight || this.pending !== undefined || stamp === '') return 0
    this.inFlight = true
    this.flightToken = ++this.nextToken
    this.flightStamp = stamp
    return this.flightToken
  }

  /** Returns true when deactivation is temporary (ScanKit overlay) and must preserve scan state. */
  deactivate(): boolean {
    this.active = false
    return this.inFlight || this.pending !== undefined
  }

  /** Consumes any buffered scan outcome at most once when the page returns to active state. */
  activate(currentStamp: string): ScanOutcome {
    this.active = true
    const buffered = this.pending
    const bufferedStamp = this.pendingStamp
    this.pending = undefined
    this.pendingStamp = ''
    if (buffered === undefined) return new ScanOutcome('none')
    if (!this.alive || currentStamp === '' || currentStamp !== bufferedStamp) return new ScanOutcome('none')
    return buffered
  }

  /**
   * Settles an in-flight scan result once.
   * Delivers immediately when active and session stamp still matches;
   * buffers once while temporarily backgrounded; drops if invalidated, destroyed, or stamp changed.
   */
  settle(token: number, currentStamp: string, outcome: ScanOutcome): ScanOutcome {
    if (!this.inFlight || token <= 0 || token !== this.flightToken) return new ScanOutcome('none')
    const expectedStamp = this.flightStamp
    this.inFlight = false
    this.flightToken = 0
    this.flightStamp = ''
    if (!this.alive || currentStamp === '' || currentStamp !== expectedStamp) return new ScanOutcome('none')
    if (this.active) return outcome
    this.pending = outcome
    this.pendingStamp = expectedStamp
    return new ScanOutcome('none')
  }
}
