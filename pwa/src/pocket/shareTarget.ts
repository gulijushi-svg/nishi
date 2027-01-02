import { extractPocketActivityId, MAX_SHARE_LENGTH, pocketHash, POCKET_PASTE } from './links.ts'

// Bundled into sw.js, never proxied or cached. A 303 converts the incoming POST
// to an ordinary app navigation, including when the app shell is offline.
export async function receive(request: Request, scope: string) {
  const redirect = (hash: string) => Response.redirect(new URL(hash, scope), 303)
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (type !== 'application/x-www-form-urlencoded' || Number(request.headers.get('content-length')) > MAX_SHARE_LENGTH * 12) {
    return redirect(POCKET_PASTE)
  }
  try {
    const data = await request.formData()
    for (const name of ['url', 'text', 'title']) {
      const id = extractPocketActivityId(data.get(name), new URL(scope).origin)
      if (id) return redirect(pocketHash(id))
    }
  } catch { /* Manual paste remains available. */ }
  return redirect(POCKET_PASTE)
}
