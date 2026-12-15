export const SCHOOL_LOGIN_URL: string = 'https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html'

/** Approved origin for the user-operated academic login surface only. */
export function isSchoolPage(raw: string): boolean {
  if (raw.length > 4096 || /[\x00-\x20\x7f\\]/.test(raw)) return false
  const match: RegExpExecArray | null = /^https:\/\/jwgl\.zznu\.edu\.cn(\/jwglxt\/[^?#]*)(?:\?[^#]*)?(?:#.*)?$/.exec(raw)
  if (match === null) return false
  const path: string = match[1]
  if (/%(?:2e|2f|5c|25|00)/i.test(path)) return false
  return !path.split('/').some((segment: string) => segment === '.' || segment === '..')
}

/** Use only after the Web component has reported this exact trusted page committed. */
export function isSchoolAuthenticatedCandidate(raw: string): boolean {
  return isSchoolPage(raw) && !raw.includes('/login') && !raw.includes('/logout')
}
