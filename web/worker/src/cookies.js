/** 只覆盖教务登录需要的 Cookie 语义：主机、路径、过期。 */

function defaultPath(url) {
  const path = new URL(url).pathname || "/";
  const slash = path.lastIndexOf("/");
  if (slash <= 0) return "/";
  return path.slice(0, slash);
}

function pathMatches(cookiePath, requestPath) {
  if (!cookiePath) return true;
  if (requestPath === cookiePath) return true;
  if (cookiePath.endsWith("/")) return requestPath.startsWith(cookiePath);
  return requestPath.startsWith(`${cookiePath}/`);
}

export function splitSetCookie(header) {
  if (!header) return [];
  const parts = [];
  let current = "";
  let inExpires = false;
  for (let i = 0; i < header.length; i += 1) {
    const char = header[i];
    if (!inExpires && header.slice(i, i + 8).toLowerCase() === "expires=") inExpires = true;
    if (inExpires && char === ";") inExpires = false;
    if (char === "," && !inExpires) {
      if (current.trim()) parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export class CookieJar {
  constructor(items = []) {
    this.items = items.map((item) => ({ ...item }));
  }

  static fromJSON(items) {
    return new CookieJar(Array.isArray(items) ? items : []);
  }

  toJSON() {
    return this.items.map((item) => ({ ...item }));
  }

  add(setCookie, requestUrl) {
    const segments = setCookie.split(";").map((part) => part.trim()).filter(Boolean);
    if (segments.length === 0) return;
    const [pair, ...attrs] = segments;
    const eq = pair.indexOf("=");
    if (eq <= 0) return;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    const url = new URL(requestUrl);
    const cookie = {
      name,
      value,
      domain: url.hostname,
      path: defaultPath(requestUrl),
      expires: null,
      secure: false,
      hostOnly: true,
    };
    for (const attr of attrs) {
      const [rawKey, ...rest] = attr.split("=");
      const key = rawKey.trim().toLowerCase();
      const attrValue = rest.join("=").trim();
      if (key === "path" && attrValue) cookie.path = attrValue;
      if (key === "domain" && attrValue) {
        cookie.domain = attrValue.replace(/^\./, "").toLowerCase();
        cookie.hostOnly = false;
      }
      if (key === "secure") cookie.secure = true;
      if (key === "max-age" && attrValue) {
        const seconds = Number(attrValue);
        if (Number.isFinite(seconds)) cookie.expires = Date.now() + seconds * 1000;
      }
      if (key === "expires" && attrValue && cookie.expires == null) {
        const time = Date.parse(attrValue);
        if (!Number.isNaN(time)) cookie.expires = time;
      }
    }
    this.items = this.items.filter((item) => !(item.name === cookie.name && item.domain === cookie.domain && item.path === cookie.path));
    if (cookie.expires != null && cookie.expires <= Date.now()) return;
    this.items.push(cookie);
  }

  absorb(response, requestUrl) {
    const lines = typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : splitSetCookie(response.headers.get("set-cookie"));
    for (const line of lines) this.add(line, requestUrl);
  }

  headerFor(requestUrl) {
    const url = new URL(requestUrl);
    const now = Date.now();
    return this.items.filter((cookie) => {
      if (cookie.expires != null && cookie.expires <= now) return false;
      if (cookie.secure && url.protocol !== "https:") return false;
      const host = url.hostname.toLowerCase();
      const domain = cookie.domain.toLowerCase();
      const hostOk = cookie.hostOnly ? host === domain : host === domain || host.endsWith(`.${domain}`);
      return hostOk && pathMatches(cookie.path, url.pathname);
    }).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
  }
}
