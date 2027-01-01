export type AppUpdate = { apply: () => void }

// Activation affects every open window. Only the window in which the user
// accepted the update may reload. Other windows keep their unsaved forms.
export function watchAppUpdates(
  sw: ServiceWorkerContainer,
  offer: (update: AppUpdate) => void,
  reload = () => location.reload(),
) {
  let controlled = Boolean(sw.controller)
  let accepted = false
  let disposed = false
  let registration: ServiceWorkerRegistration | undefined
  let installing: ServiceWorker | null = null

  const onControllerChange = () => {
    if (!sw.controller) return
    if (controlled) {
      if (accepted) reload()
      else offer({ apply: reload })
    }
    controlled = true
  }
  const apply = () => {
    if (disposed || accepted) return
    // A different tab may already have activated the waiting worker.
    const waiting = registration?.waiting
    if (!waiting) return reload()
    accepted = true
    waiting.postMessage('activate')
  }
  const checkWaiting = () => {
    if (registration?.waiting && sw.controller) offer({ apply })
  }
  const watchInstalling = () => {
    installing?.removeEventListener('statechange', checkWaiting)
    installing = registration?.installing ?? null
    installing?.addEventListener('statechange', checkWaiting)
    checkWaiting()
  }

  sw.addEventListener('controllerchange', onControllerChange)
  sw.register('./sw.js').then(reg => {
    if (disposed) return
    registration = reg
    reg.addEventListener('updatefound', watchInstalling)
    watchInstalling()
  }).catch(() => { /* The app also runs without a service worker. */ })

  return () => {
    disposed = true
    sw.removeEventListener('controllerchange', onControllerChange)
    registration?.removeEventListener('updatefound', watchInstalling)
    installing?.removeEventListener('statechange', checkWaiting)
  }
}
