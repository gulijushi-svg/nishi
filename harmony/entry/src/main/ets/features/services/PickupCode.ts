// A zero deadline denotes an untimed code. Invalid deadlines must never become untimed.
export function pickupSecondsLeft(expiresAt: number, now: number): number {
  if (expiresAt === 0) return -1
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return 0
  return Math.ceil((expiresAt - now) / 1000)
}

export function pickupCountdown(seconds: number): string {
  if (seconds <= 0) return ''
  const rest: number = seconds % 60
  return Math.floor(seconds / 60).toString() + ':' + (rest < 10 ? '0' : '') + rest.toString() + ' 后失效'
}

export function canRenderPickupCode(content: string, qr: boolean): boolean {
  // ArkUI truncates oversized QR content. Reject it instead of encoding a different value.
  if (content.length > 512 || content.trim() === '' || content.trim().toLowerCase() === 'null') return false
  return qr || (content.length <= 80 && /^[\x20-\x7e]+$/.test(content))
}

// ISO/IEC 15417 Code 128 symbol widths (0..105 = 6 runs summing to 11; 106 = STOP 7 runs summing to 13).
export const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
]

function digitRunLength(text: string, start: number): number {
  let i: number = start
  while (i < text.length) {
    const ch: number = text.charCodeAt(i)
    if (ch < 48 || ch > 57) break
    i++
  }
  return i - start
}

/** Encodes ASCII 0x20..0x7E into ISO/IEC 15417 Code 128 (auto Code B/C) binary modules with quiet zones. */
export function encodeCode128Modules(content: string, quietModules: number = 10): number[] {
  if (!canRenderPickupCode(content, false)) return []
  const codes: number[] = []
  let i: number = 0
  let inCodeC: boolean = digitRunLength(content, 0) >= 4 ||
    (content.length === 2 && digitRunLength(content, 0) === 2)
  codes.push(inCodeC ? 105 : 104)
  while (i < content.length) {
    const run: number = digitRunLength(content, i)
    if (inCodeC) {
      if (run >= 2) {
        codes.push(Number(content.slice(i, i + 2)))
        i += 2
      } else {
        codes.push(100) // Switch to Code B
        inCodeC = false
      }
    } else {
      if (run >= 4 && (run % 2 === 0 || i + run === content.length)) {
        if (run % 2 === 1) {
          codes.push(content.charCodeAt(i) - 32)
          i++
        }
        codes.push(99) // Switch to Code C
        inCodeC = true
      } else {
        codes.push(content.charCodeAt(i) - 32)
        i++
      }
    }
  }
  let checksum: number = codes[0]
  for (let k: number = 1; k < codes.length; k++) {
    checksum = (checksum + k * codes[k]) % 103
  }
  codes.push(checksum)
  codes.push(106) // STOP

  const modules: number[] = []
  for (let q: number = 0; q < quietModules; q++) modules.push(0)
  for (let k: number = 0; k < codes.length; k++) {
    const pat: string = CODE128_PATTERNS[codes[k]]
    for (let r: number = 0; r < pat.length; r++) {
      const bit: number = r % 2 === 0 ? 1 : 0
      const width: number = pat.charCodeAt(r) - 48
      for (let w: number = 0; w < width; w++) modules.push(bit)
    }
  }
  for (let q: number = 0; q < quietModules; q++) modules.push(0)
  return modules
}
