import { common } from '@kit.AbilityKit'
import { fileIo, picker } from '@kit.CoreFileKit'

// Self-contained PDF syntax, no online conversion. Text uses the standard
// Simplified Chinese CID collection, with a Unicode map for copy/search.
function hexText(value: string): string {
  let out: string = ''
  for (let i: number = 0; i < value.length; i++) {
    const code: number = value.charCodeAt(i)
    if (code >= 0xdc00 && code <= 0xdfff) continue
    const safe: number = code >= 0xd800 && code <= 0xdbff ? 0x25a1 : (code < 32 ? 32 : code)
    out += safe.toString(16).padStart(4, '0').toUpperCase()
  }
  return '<' + out + '>'
}

function wrap(input: string, maxUnits: number): string[] {
  let units: number = 0
  let line: string = ''
  const output: string[] = []
  for (let i: number = 0; i < input.length; i++) {
    const code: number = input.charCodeAt(i)
    const width: number = code < 128 ? 1 : 2
    if (input.charAt(i) === '\n' || units + width > maxUnits) {
      output.push(line)
      units = 0
      line = ''
      if (input.charAt(i) === '\n') continue
    }
    units += width
    line += input.charAt(i)
  }
  if (line !== '') output.push(line)
  return output
}

function paint(text: string, x: number, y: number, size: number, color: string): string {
  return 'BT /F ' + size + ' Tf ' + color + ' rg 1 0 0 1 ' + x + ' ' + y +
    ' Tm ' + hexText(text) + ' Tj ET\n'
}

function streamObject(content: string): string {
  return '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream'
}

export function buildStudyPdf(title: string, subtitle: string, lines: string[]): string {
  if (title.trim() === '' || title.length > 24 || subtitle.length > 100 || lines.length === 0) {
    throw new Error('INVALID_REPORT')
  }
  const display: string[] = []
  lines.forEach((input: string) => {
    if (input.length > 8000) throw new Error('REPORT_TOO_LARGE')
    wrap(input, 76).forEach((row: string) => { display.push(row) })
    if (display.length > 6000) throw new Error('REPORT_TOO_LARGE')
  })
  if (display.length === 0) throw new Error('EMPTY_REPORT')
  const count: number = Math.ceil(display.length / 30)
  const objects: string[] = []
  const kids: string[] = []
  for (let i: number = 0; i < count; i++) kids.push((7 + i * 2) + ' 0 R')
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push('<< /Type /Pages /Count ' + count + ' /Kids [' + kids.join(' ') + '] >>')
  objects.push('<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H ' +
    '/DescendantFonts [4 0 R] /ToUnicode 6 0 R >>')
  objects.push('<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /FontDescriptor 5 0 R ' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 /W [1 95 500] >>')
  objects.push('<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] ' +
    '/ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>')
  objects.push(streamObject('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Nishi-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\n' +
    'endcodespacerange\n2 beginbfrange\n<0000> <D7FF> <0000>\n<E000> <FFFF> <E000>\nendbfrange\n' +
    'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n'))
  const ink: string = '0.07 0.16 0.28'
  const blue: string = '0.03 0.28 0.60'
  const muted: string = '0.28 0.36 0.46'
  for (let page: number = 0; page < count; page++) {
    const contentId: number = 8 + page * 2
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F 3 0 R >> >> /Contents ' + contentId + ' 0 R >>')
    let stream: string = '0.03 0.28 0.60 rg 37 788 5 23 re f\n'
    stream += paint(title, 54, 792, 21, blue)
    const subtitles: string[] = wrap(subtitle, 96)
    for (let i: number = 0; i < Math.min(2, subtitles.length); i++) {
      stream += paint(subtitles[i], 39, 764 - i * 15, 10, muted)
    }
    const start: number = page * 30
    for (let i: number = 0; i < Math.min(30, display.length - start); i++) {
      const y: number = 720 - i * 22
      if (i % 2 === 0) stream += '0.94 0.97 1 rg 36 ' + (y - 6) + ' 523 22 re f\n'
      stream += paint(display[start + i], 44, y, 11, ink)
    }
    stream += paint('泥石 · 个人学习记录，非官方证明', 38, 39, 10, muted)
    stream += paint((page + 1) + ' / ' + count, 486, 39, 10, muted)
    objects.push(streamObject(stream))
  }
  // Streams contain ASCII only; byte offsets equal string lengths.
  let output: string = '%PDF-1.4\n'
  const offsets: number[] = []
  for (let i: number = 0; i < objects.length; i++) {
    offsets.push(output.length)
    output += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n'
  }
  const startXref: number = output.length
  output += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  offsets.forEach((offset: number) => { output += offset.toString().padStart(10, '0') + ' 00000 n \n' })
  return output + 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + startXref + '\n%%EOF\n'
}

export async function saveStudyPdf(context: common.Context, title: string, subtitle: string, lines: string[],
  valid: () => boolean = (): boolean => true): Promise<boolean> {
  if (!valid()) return false
  const content: string = buildStudyPdf(title, subtitle, lines)
  const options: picker.DocumentSaveOptions = new picker.DocumentSaveOptions()
  const safe: string = title.replace(/[^A-Za-z0-9\u4e00-\u9fff-]/g, '')
  options.newFileNames = [safe + '-' + Date.now() + '.pdf']
  const destinations: string[] = await new picker.DocumentViewPicker(context).save(options)
  if (!valid() || destinations.length === 0) return false
  const out: fileIo.File = await fileIo.open(destinations[0], fileIo.OpenMode.WRITE_ONLY)
  try {
    const size: number = (await fileIo.stat(out.fd)).size
    if (!valid()) return false
    if (size !== 0) throw new Error('FILE_EXISTS')
    const written: number = await fileIo.write(out.fd, content)
    if (written !== content.length) throw new Error('PARTIAL_FILE')
    await fileIo.fsync(out.fd)
    return true
  } finally {
    await fileIo.close(out)
  }
}
