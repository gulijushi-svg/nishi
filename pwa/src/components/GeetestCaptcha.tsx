import { useEffect, useRef } from 'preact/hooks'

export const GEETEST_CAPTCHA_ID = 'd6ee898c223af2b2374447d5af25d51b'
export const GEETEST_SCRIPT_URL = 'https://static.geetest.com/v4/gt4.js'

export interface GeetestValidate {
  lot_number: string
  captcha_output: string
  pass_token: string
  gen_time: string
}

type GeetestWindow = Window & {
  initGeetest4?: (config: Record<string, unknown>, cb: (captcha: GeetestInstance) => void) => void
}

interface GeetestInstance {
  appendTo?: (el: HTMLElement) => void
  onSuccess?: (cb: () => void) => void
  onError?: (cb: (err?: unknown) => void) => void
  onClose?: (cb: () => void) => void
  onReady?: (cb: () => void) => void
  show?: () => void
  showCaptcha?: () => void
  getValidate?: () => GeetestValidate | undefined
  destroy?: () => void
}

const scriptPromises = new WeakMap<GeetestWindow, Promise<void>>()

/**
 * Loads Geetest v4's gt4.js exactly once per window. When window.initGeetest4
 * already exists (e.g. injected in tests or cached by another mount), resolves
 * synchronously without touching the DOM or network.
 */
export function loadGeetestScript(targetWin?: Window): Promise<void> {
  const w = (targetWin ?? window) as GeetestWindow
  if (typeof w.initGeetest4 === 'function') return Promise.resolve()

  const existing = scriptPromises.get(w)
  if (existing) return existing

  const promise = new Promise<void>((resolve, reject) => {
    const doc = w.document
    const prev = doc.querySelector<HTMLScriptElement>(`script[src="${GEETEST_SCRIPT_URL}"]`)
    const script = prev ?? doc.createElement('script')
    let settled = false

    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      w.clearTimeout(timer)
      script.removeEventListener('load', onLoad)
      script.removeEventListener('error', onError)
      if (ok && typeof w.initGeetest4 === 'function') resolve()
      else {
        scriptPromises.delete(w)
        script.remove()
        reject(new Error('极验脚本加载失败，请检查网络后重试'))
      }
    }
    const onLoad = () => finish(true)
    const onError = () => finish(false)
    const timer = w.setTimeout(() => finish(false), 15000)

    script.addEventListener('load', onLoad)
    script.addEventListener('error', onError)
    if (!prev) {
      script.src = GEETEST_SCRIPT_URL
      script.async = true
      script.charset = 'utf-8'
      script.crossOrigin = 'anonymous'
      ;(doc.head || doc.documentElement).appendChild(script)
    }
  })

  scriptPromises.set(w, promise)
  return promise
}

export function GeetestCaptcha({
  onSuccess,
  onClose,
  onError,
  onReady,
}: {
  onSuccess: (result: GeetestValidate) => void
  onClose?: () => void
  onError?: (msg: string) => void
  onReady?: () => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const captchaRef = useRef<GeetestInstance | null>(null)
  const callbacksRef = useRef({ onSuccess, onClose, onError, onReady })
  callbacksRef.current = { onSuccess, onClose, onError, onReady }

  useEffect(() => {
    let mounted = true
    const container = containerRef.current
    if (!container) return

    loadGeetestScript(window)
      .then(() => {
        if (!mounted || !containerRef.current) return
        const initGeetest4 = (window as GeetestWindow).initGeetest4
        if (typeof initGeetest4 !== 'function') {
          callbacksRef.current.onError?.('极验加载失败，请重试')
          return
        }
        try {
          initGeetest4(
            { captchaId: GEETEST_CAPTCHA_ID, product: 'bind', language: 'zh' },
            (captchaObj: GeetestInstance) => {
              if (!mounted || !containerRef.current) {
                try { captchaObj.destroy?.() } catch { /* ignore */ }
                return
              }
              captchaRef.current = captchaObj
              containerRef.current.innerHTML = ''
              captchaObj.appendTo?.(containerRef.current)
              captchaObj.onSuccess?.(() => {
                if (!mounted) return
                try {
                  const v = captchaObj.getValidate?.()
                  if (v && v.lot_number) {
                    callbacksRef.current.onSuccess({
                      lot_number: v.lot_number,
                      captcha_output: v.captcha_output,
                      pass_token: v.pass_token,
                      gen_time: v.gen_time,
                    })
                  }
                } catch {
                  callbacksRef.current.onError?.('极验校验结果读取失败，请重试')
                }
              })
              captchaObj.onError?.(() => {
                if (mounted) callbacksRef.current.onError?.('极验加载失败，请重试')
              })
              captchaObj.onClose?.(() => {
                if (mounted) callbacksRef.current.onClose?.()
              })
              callbacksRef.current.onReady?.()
              try {
                captchaObj.show?.()
              } catch {
                callbacksRef.current.onError?.('极验唤起失败，请重试')
              }
            },
          )
        } catch {
          if (mounted) callbacksRef.current.onError?.('极验初始化失败，请重试')
        }
      })
      .catch((err: unknown) => {
        if (mounted) callbacksRef.current.onError?.(err instanceof Error ? err.message : '极验加载失败，请重试')
      })

    return () => {
      mounted = false
      const captchaObj = captchaRef.current
      captchaRef.current = null
      if (captchaObj) {
        try { captchaObj.destroy?.() } catch { /* ignore */ }
      }
      if (container) container.innerHTML = ''
    }
  }, [])

  return <div ref={containerRef} class="sf-geetest-container" data-testid="geetest-container" />
}
