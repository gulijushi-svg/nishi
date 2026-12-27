import { useEffect, useRef, useState } from 'preact/hooks'
import { Image as ImageIcon, Keyboard } from 'lucide-preact'

// 同时支持原生 BarcodeDetector 与懒加载 jsQR，确保 iPhone Safari / Android / 桌面均可实时扫码与相册识图。
export function QrScanner({
  title,
  hint = '请将设备二维码贴纸放入框内',
  onResult,
  onManual,
  onClose,
}: {
  title: string
  hint?: string
  onResult: (code: string) => void
  onManual: () => void
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState(hint)

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer = 0
    let stopped = false

    async function run() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('当前浏览器不支持相机调用，可从相册选图或手动输入')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (stopped) {
          stream.getTracks().forEach(t => t.stop())
          return
        }
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()

        const nativeDetector = 'BarcodeDetector' in window
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ? new (window as any).BarcodeDetector({ formats: ['qr_code', 'code_128'] })
          : null
        const jsQR = nativeDetector ? null : (await import('jsqr')).default

        const scanOnce = async () => {
          if (stopped || !video || video.readyState < 2) return
          try {
            if (nativeDetector) {
              const found = await nativeDetector.detect(video)
              if (found?.[0]?.rawValue) {
                stopped = true
                onResult(String(found[0].rawValue).trim())
                return
              }
            } else if (jsQR && canvasRef.current) {
              const w = Math.min(640, video.videoWidth || 640)
              const h = Math.round(w * ((video.videoHeight || 480) / (video.videoWidth || 640)))
              const canvas = canvasRef.current
              canvas.width = w
              canvas.height = h
              const ctx = canvas.getContext('2d', { willReadFrequently: true })
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h)
                const imgData = ctx.getImageData(0, 0, w, h)
                const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' })
                if (decoded?.data) {
                  stopped = true
                  onResult(decoded.data.trim())
                  return
                }
              }
            }
          } catch { /* ignore frame decode error */ }
        }
        // 180ms 节流解码，避免移动端主线程发烫掉帧
        timer = window.setInterval(scanOnce, 180)
      } catch {
        setStatus('未获得相机权限或非 HTTPS 环境，请从相册选图或手动输入')
      }
    }

    run()
    return () => {
      stopped = true
      window.clearInterval(timer)
      if (stream) stream.getTracks().forEach(t => t.stop())
    }
  }, [onResult])

  const onAlbumPick = async (ev: Event) => {
    const file = (ev.target as HTMLInputElement).files?.[0]
    if (!file) return
    setStatus('正在识别图片中的二维码…')
    try {
      const jsQR = (await import('jsqr')).default
      const bmp = await createImageBitmap(file)
      const scale = Math.min(1, 1000 / Math.max(bmp.width, bmp.height))
      const w = Math.round(bmp.width * scale)
      const h = Math.round(bmp.height * scale)
      const canvas = canvasRef.current || document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('no ctx')
      ctx.drawImage(bmp, 0, 0, w, h)
      bmp.close?.()
      const img = ctx.getImageData(0, 0, w, h)
      const decoded = jsQR(img.data, w, h)
      if (decoded?.data) return onResult(decoded.data.trim())
      setStatus('未识别到二维码，请换一张清晰照片或手动输入')
    } catch {
      setStatus('图片识别失败，请改用手动输入')
    }
  }

  return (
    <div class="scanner-full" role="dialog" aria-modal="true" aria-label={title}>
      <div class="scanner-top">
        <button type="button" class="scanner-pill" onClick={onClose}>关闭</button>
        <strong>{title}</strong>
        <span style={{ width: 56 }} />
      </div>
      <div class="scanner-stage">
        <video ref={videoRef} autoPlay playsInline muted />
        <canvas ref={canvasRef} style={{ display: 'none' }} />
        <div class="scanner-box"><div class="scanner-laser" /></div>
        <p class="scanner-hint">{status}</p>
      </div>
      <div class="scanner-foot">
        <label class="scanner-act">
          <ImageIcon size={18} />从相册选图
          <input type="file" accept="image/*" hidden onChange={onAlbumPick} />
        </label>
        <button type="button" class="scanner-act primary" onClick={onManual}>
          <Keyboard size={18} />改用手动输入
        </button>
      </div>
    </div>
  )
}
