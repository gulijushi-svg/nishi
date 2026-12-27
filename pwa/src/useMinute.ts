import { useEffect, useState } from 'preact/hooks'

// 在整分钟和应用重新可见时校正时间，避免锁屏后仍显示上节课。
export function useMinute() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: number
    function update() {
      window.clearTimeout(timer)
      if (document.hidden) return
      const current = new Date()
      setNow(current)
      timer = window.setTimeout(update, 60000 - current.getTime() % 60000)
    }
    update()
    document.addEventListener('visibilitychange', update)
    window.addEventListener('pageshow', update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('pageshow', update)
    }
  }, [])
  return now
}
