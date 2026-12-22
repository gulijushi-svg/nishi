import { rcp } from '@kit.RemoteCommunicationKit'
import {
  ProviderRequest, ProviderResponse, ProviderSession, ProviderTransport, RequestTarget,
  resolveTarget, safeAuthorization, validateResponse
} from './TransportModel'

/**
 * A feature must inject an authorization provider; no account, cached
 * credentials or placeholder session is installed by default.
 * RCP starts with API 12; redirects and response caching are intentionally disabled.
 */
export class NativeTransport implements ProviderTransport {
  private authorization: ProviderSession
  constructor(authorization: ProviderSession) {
    this.authorization = authorization
  }

  async send(request: ProviderRequest): Promise<ProviderResponse> {
    const target: RequestTarget = resolveTarget(request)
    const value: string = safeAuthorization(await this.authorization.readAuthorization(request.provider))
    const headers: rcp.RequestHeaders = {
      'Accept': 'application/json',
      'Authorization': value,
      'Cache-Control': 'no-store'
    }
    const configuration: rcp.Configuration = {
      transfer: { autoRedirect: false, timeout: { connectMs: 8000, transferMs: 10000 } },
      security: { remoteValidation: 'system' }
    }
    const session: rcp.Session = rcp.createSession({ requestConfiguration: configuration })
    try {
      const requestValue: rcp.Request = new rcp.Request(target.url, 'GET', headers)
      let response: rcp.Response
      try {
        response = await session.fetch(requestValue)
      } catch {
        // Provider bodies, addresses and headers must not be written to logs or toasts.
        throw new Error('CONNECTION_FAILED')
      }
      if (response.body !== undefined && response.body.byteLength > 262144) {
        throw new Error('RESPONSE_TOO_LARGE')
      }
      const text: string | undefined = response.toString()
      return validateResponse(response.statusCode, text ?? '')
    } finally {
      session.close()
    }
  }
}
