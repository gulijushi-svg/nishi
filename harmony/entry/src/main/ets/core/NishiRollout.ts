// Rollout switch and strictly payload-free shadow counters for generated NishiLang modules.
// Default is nishi_primary: generated parsers serve the app. native_only is the rollback.
// Keep zero @kit.* imports and strict ArkTS 1.1 API 12 / erasable TS compatibility.

export type NishiDomain = 'electricity' | 'classroom' | 'xuexitong' | 'pickup' | 'pocket' | 'credit'

export type NishiRolloutMode = 'native_only' | 'shadow' | 'nishi_primary'

export class NishiShadowStats {
  readonly invocations: number
  readonly matches: number
  readonly mismatches: number
  readonly shadowErrors: number

  constructor(
    invocations: number = 0,
    matches: number = 0,
    mismatches: number = 0,
    shadowErrors: number = 0
  ) {
    this.invocations = invocations
    this.matches = matches
    this.mismatches = mismatches
    this.shadowErrors = shadowErrors
  }
}

class MutableShadowStats {
  public invocations: number = 0
  public matches: number = 0
  public mismatches: number = 0
  public shadowErrors: number = 0
}

export class NishiRollout {
  private static readonly DOMAINS: ReadonlyArray<NishiDomain> = [
    'electricity',
    'classroom',
    'xuexitong',
    'pickup',
    'pocket',
    'credit'
  ]

  private static readonly modes: Map<NishiDomain, NishiRolloutMode> = NishiRollout.initModes()
  private static readonly counters: Map<NishiDomain, MutableShadowStats> = NishiRollout.initCounters()

  private static initModes(): Map<NishiDomain, NishiRolloutMode> {
    const map: Map<NishiDomain, NishiRolloutMode> = new Map<NishiDomain, NishiRolloutMode>()
    for (let i: number = 0; i < NishiRollout.DOMAINS.length; i++) {
      map.set(NishiRollout.DOMAINS[i], 'nishi_primary')
    }
    return map
  }

  private static initCounters(): Map<NishiDomain, MutableShadowStats> {
    const map: Map<NishiDomain, MutableShadowStats> = new Map<NishiDomain, MutableShadowStats>()
    for (let i: number = 0; i < NishiRollout.DOMAINS.length; i++) {
      map.set(NishiRollout.DOMAINS[i], new MutableShadowStats())
    }
    return map
  }

  private static counterOf(domain: NishiDomain): MutableShadowStats {
    const existing: MutableShadowStats | undefined = NishiRollout.counters.get(domain)
    if (existing !== undefined) {
      return existing
    }
    const fresh: MutableShadowStats = new MutableShadowStats()
    NishiRollout.counters.set(domain, fresh)
    return fresh
  }

  static modeOf(domain: NishiDomain): NishiRolloutMode {
    const mode: NishiRolloutMode | undefined = NishiRollout.modes.get(domain)
    return mode !== undefined ? mode : 'nishi_primary'
  }

  static setMode(domain: NishiDomain, mode: NishiRolloutMode): void {
    NishiRollout.modes.set(domain, mode)
  }

  static setAll(mode: NishiRolloutMode): void {
    for (let i: number = 0; i < NishiRollout.DOMAINS.length; i++) {
      NishiRollout.modes.set(NishiRollout.DOMAINS[i], mode)
    }
  }

  static statsOf(domain: NishiDomain): NishiShadowStats {
    const c: MutableShadowStats = NishiRollout.counterOf(domain)
    return new NishiShadowStats(c.invocations, c.matches, c.mismatches, c.shadowErrors)
  }

  static resetStats(): void {
    for (let i: number = 0; i < NishiRollout.DOMAINS.length; i++) {
      NishiRollout.counters.set(NishiRollout.DOMAINS[i], new MutableShadowStats())
    }
  }

  static resetAll(): void {
    NishiRollout.setAll('native_only')
    NishiRollout.resetStats()
  }

  static execute<T>(
    domain: NishiDomain,
    nativeFn: () => T,
    generatedFn: () => T,
    equivalent: (a: T, b: T) => boolean
  ): T {
    const mode: NishiRolloutMode = NishiRollout.modeOf(domain)
    if (mode === 'native_only') {
      return nativeFn()
    }
    const counter: MutableShadowStats = NishiRollout.counterOf(domain)
    counter.invocations += 1
    if (mode === 'shadow') {
      const nativeResult: T = nativeFn()
      try {
        const generatedResult: T = generatedFn()
        if (equivalent(nativeResult, generatedResult)) {
          counter.matches += 1
        } else {
          counter.mismatches += 1
        }
      } catch {
        counter.shadowErrors += 1
      }
      return nativeResult
    }
    try {
      return generatedFn()
    } catch {
      counter.shadowErrors += 1
      return nativeFn()
    }
  }
}
