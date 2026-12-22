/** Original iOS GitHubUpdateChecker source. Only public release metadata is read. */
export const LATEST_RELEASE_URL: string = 'https://api.github.com/repos/gulijushi-svg/nishi/releases/latest'
export const MAX_RELEASE_BYTES: number = 131072
export const RELEASE_READ_FAILED: string = '无法读取 GitHub 发布，请稍后重试'
const RELEASE_ASSET_BASE: string = 'https://github.com/gulijushi-svg/nishi/releases/download/'

class ReleaseAsset {
  name: string = ''
  browser_download_url: string = ''
  state: string = ''
  size: number = 0
}

class ReleaseResponse {
  tag_name: string = ''
  draft: boolean = true
  prerelease: boolean = true
  assets: ReleaseAsset[] = []
}

function versionParts(value: string): number[] {
  if (typeof value !== 'string' || /[^vV0-9.]/.test(value) || !/^[vV]?\d{1,9}(\.\d{1,9}){0,3}$/.test(value)) {
    return []
  }
  return value.replace(/^[vV]/, '').split('.').map((part: string): number => Number(part))
}

function compareVersion(left: number[], right: number[]): number {
  for (let i: number = 0; i < Math.max(left.length, right.length); i++) {
    const difference: number = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

function isHarmonyAsset(asset: ReleaseAsset, tag: string, releaseVersion: number[]): boolean {
  if (asset === null || typeof asset !== 'object' || asset.state !== 'uploaded' ||
    !Number.isSafeInteger(asset.size) || asset.size <= 0 || typeof asset.name !== 'string' ||
    asset.name.length > 128 || /[^A-Za-z0-9._-]/.test(asset.name)) return false
  // A maintainer-named release package is not proof of signing or installability.
  // No APK, IPA, ZIP, source bundle, debug or unsigned preview counts.
  const match: RegExpMatchArray | null =
    asset.name.match(/^nishi-(?:harmonyos|harmony)-([vV]?\d+(?:\.\d+){0,3})-(?:release|signed|release-signed)\.(?:hap|app)$/i)
  if (match === null) return false
  const assetVersion: number[] = versionParts(match[1])
  return assetVersion.length > 0 && compareVersion(assetVersion, releaseVersion) === 0 &&
    asset.browser_download_url === RELEASE_ASSET_BASE + tag + '/' + asset.name
}

/** No links, notes, filenames or server error text are forwarded. */
export function evaluateRelease(status: number, data: string, current: string): string {
  if (status === 403 || status === 429) return 'GitHub 暂时无法提供查询，请稍后重试'
  if (status !== 200 || data.length > MAX_RELEASE_BYTES) return RELEASE_READ_FAILED

  let release: ReleaseResponse
  try {
    release = JSON.parse(data) as ReleaseResponse
  } catch {
    return RELEASE_READ_FAILED
  }
  if (release === null || typeof release !== 'object' || release.draft !== false ||
    release.prerelease !== false || !Array.isArray(release.assets)) return RELEASE_READ_FAILED

  const latest: number[] = versionParts(release.tag_name)
  if (latest.length === 0) return RELEASE_READ_FAILED
  if (!release.assets.some((asset: ReleaseAsset): boolean => isHarmonyAsset(asset, release.tag_name, latest))) {
    return '最新发布未提供鸿蒙安装包'
  }

  const installed: number[] = versionParts(current)
  if (installed.length === 0) return '发现鸿蒙发布 ' + release.tag_name + '（本机版本不可读）'
  const order: number = compareVersion(latest, installed)
  if (order > 0) return '发现鸿蒙新版本 ' + release.tag_name + '（当前 ' + current + '）'
  if (order < 0) return '当前版本 ' + current + ' 高于公开鸿蒙版本 ' + release.tag_name
  return '已是最新鸿蒙版本（' + release.tag_name + '）'
}
