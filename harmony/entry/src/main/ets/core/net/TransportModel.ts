/** An injectable, read-only transport for explicitly supported campus providers. */
export class ProviderRequest {
  provider: string;
  path: string;
  constructor(provider: string, path: string) {
    this.provider = provider;
    this.path = path;
  }
}

export class ProviderResponse {
  status: number;
  body: string;
  constructor(status: number, body: string) {
    this.status = status;
    this.body = body;
  }
}

export interface ProviderTransport {
  send(request: ProviderRequest): Promise<ProviderResponse>;
}

export interface ProviderSession {
  readAuthorization(provider: string): Promise<string | undefined>;
}

export class RequestTarget {
  url: string;
  requiresSession: boolean;
  constructor(url: string, requiresSession: boolean) {
    this.url = url;
    this.requiresSession = requiresSession;
  }
}

/** Origin and paths are controlled here, not by injected links or the feature UI. */
export function resolveTarget(request: ProviderRequest): RequestTarget {
  if (request.provider !== 'water') throw new Error('PROVIDER_NOT_AVAILABLE');
  if (request.path !== '/api/v1/ui/app/master') throw new Error('ENDPOINT_NOT_AVAILABLE');
  return new RequestTarget('https://i.ilife798.com' + request.path, true);
}

export function safeAuthorization(value: string | undefined): string {
  if (value === undefined || value.length === 0) throw new Error('SESSION_REQUIRED');
  if (value.length > 1024 || /[^\x20-\x7e]/.test(value) || value.trim() !== value) {
    throw new Error('INVALID_SESSION');
  }
  return value;
}

export function validateResponse(status: number, body: string): ProviderResponse {
  if (!Number.isInteger(status) || status < 100 || status > 599) throw new Error('INVALID_RESPONSE');
  if (status >= 300 && status < 400) throw new Error('UNEXPECTED_REDIRECT');
  if (body.length > 262144) throw new Error('RESPONSE_TOO_LARGE');
  if (status === 401 || status === 403) throw new Error('SESSION_EXPIRED');
  if (status >= 500 || status === 429) throw new Error('SERVICE_UNAVAILABLE');
  return new ProviderResponse(status, body);
}
