/** Never forward arbitrary Want parameters, URL strings, account data or actions. */
export function localDestination(params: Object | undefined, reminder: Object | undefined,
  noteId?: Object): string {
  if (reminder === 'schedule' || reminder === 'laundry') return reminder as string
  if (reminder === 'study' || reminder === 'tasks') {
    if (typeof noteId === 'number' && Number.isSafeInteger(noteId) && noteId > 0) {
      return 'courseNote:' + noteId.toString()
    }
    return 'schedule'
  }
  if (typeof params !== 'string' || params.length > 1024) return ''
  try {
    const parsed: Record<string, Object> = JSON.parse(params) as Record<string, Object>
    if (parsed && parsed['nishiRoute'] === 'schedule') return 'schedule'
  } catch {
    // Other applications can supply malformed parameters to a public ability.
  }
  return ''
}

export function isRefreshRequest(message: string): boolean {
  if (message.length > 1024) return false
  try {
    const parsed: Record<string, Object> = JSON.parse(message) as Record<string, Object>
    return parsed !== null && parsed['nishiRefresh'] === 'schedule'
  } catch {
    return false
  }
}

// This is routing, not trust in the sender: even an apparently valid ID opens
// only an existing local course note, and never mutates or reports a record.
export function noteIdFromRoute(route: string): number {
  if (!/^courseNote:[1-9][0-9]{0,15}$/.test(route)) return 0
  const id = Number(route.slice(11))
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}
