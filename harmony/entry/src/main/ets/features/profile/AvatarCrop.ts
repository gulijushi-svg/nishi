/** All distances are measured in source pixels. The preview and encoder use this same square. */
export class AvatarCrop {
  x: number
  y: number
  side: number

  constructor(x: number, y: number, side: number) {
    this.x = x
    this.y = y
    this.side = side
  }
}

export function avatarCrop(width: number, height: number, zoom: number = 1,
  centerX: number = width / 2, centerY: number = height / 2): AvatarCrop {
  const scale: number = Number.isFinite(zoom) ? Math.max(1, Math.min(4, zoom)) : 1
  const side: number = Math.max(1, Math.round(Math.min(width, height) / scale))
  const x: number = Math.round((Number.isFinite(centerX) ? centerX : width / 2) - side / 2)
  const y: number = Math.round((Number.isFinite(centerY) ? centerY : height / 2) - side / 2)
  return new AvatarCrop(Math.max(0, Math.min(width - side, x)), Math.max(0, Math.min(height - side, y)), side)
}

export function moveAvatar(crop: AvatarCrop, width: number, height: number, frame: number,
  dx: number, dy: number): AvatarCrop {
  const unit: number = crop.side / Math.max(1, frame)
  return avatarCrop(width, height, Math.min(width, height) / crop.side,
    crop.x + crop.side / 2 - dx * unit, crop.y + crop.side / 2 - dy * unit)
}

// ImageKit may return an EXIF number or a human-readable orientation.
export function avatarOrientation(value: string): number {
  const label = value.trim().toLowerCase().replace(/[\s_-]/g, '')
  if (/^[1-8]$/.test(label)) return Number(label)
  const names: string[] = ['topleft', 'topright', 'bottomright', 'bottomleft', 'lefttop', 'righttop', 'rightbottom', 'leftbottom']
  return Math.max(1, names.indexOf(label) + 1)
}

// Only the application's existing opaque account keys may become path components.
export function avatarOwner(teaching: string, learning: string, demo: boolean): string {
  if (demo) return 'demo'
  if (teaching !== '') return /^[a-f0-9]{64}$/.test(teaching) ? 'school-' + teaching : ''
  if (learning !== '') return /^[a-f0-9]{32}$/.test(learning) ? 'study-' + learning : ''
  return 'local'
}
