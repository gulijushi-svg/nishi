import { rcp } from '@kit.RemoteCommunicationKit'
import { evaluateRelease, LATEST_RELEASE_URL, MAX_RELEASE_BYTES, RELEASE_READ_FAILED } from './ReleaseStatus'

/** Called only by the existing About action. No downloads, redirects or account data. */
export async function checkHarmonyUpdate(currentVersion: string): Promise<string> {
  const configuration: rcp.Configuration = {
    transfer: { autoRedirect: false, timeout: { connectMs: 5000, transferMs: 9000 } },
    security: { remoteValidation: 'system' }
  }
  let session: rcp.Session | undefined
  try {
    session = rcp.createSession({ requestConfiguration: configuration })
    const headers: rcp.RequestHeaders = {
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'Nishi-HarmonyOS',
      'Cache-Control': 'no-cache'
    }
    const response: rcp.Response = await session.fetch(new rcp.Request(LATEST_RELEASE_URL, 'GET', headers))
    if (response.statusCode !== 200) return evaluateRelease(response.statusCode, '', currentVersion)
    if (response.body !== undefined && response.body.byteLength > MAX_RELEASE_BYTES) return RELEASE_READ_FAILED
    return evaluateRelease(response.statusCode, response.toString() ?? '', currentVersion)
  } catch {
    return RELEASE_READ_FAILED
  } finally {
    if (session !== undefined) {
      try {
        session.close()
      } catch {
        // The public response has already been handled; do not log raw transport details.
      }
    }
  }
}
