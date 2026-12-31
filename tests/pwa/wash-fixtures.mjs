// Both washHome and washInspect sign three requests concurrently. Hold failure
// responses until all three calls have reached the fake transport so no sibling
// can outlive the mock when Promise.all rejects on its first failed response.
export function mockWashBatch(reply) {
  const ready = Promise.withResolvers()
  const timeout = setTimeout(() => ready.reject(new Error('Missing request in wash batch')), 5000)
  let remaining = 3
  return async (...args) => {
    if (--remaining === 0) {
      clearTimeout(timeout)
      ready.resolve()
    }
    await ready.promise
    return reply(...args)
  }
}
