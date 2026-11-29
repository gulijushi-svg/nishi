export function createMemoryStore() {
  const map = new Map();
  return {
    kind: "memory",
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    async put(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
    entries() {
      return [...map.entries()];
    },
  };
}

export function createKvStore(kv) {
  return {
    kind: "kv",
    async get(key) {
      return kv.get(key, "json");
    },
    async put(key, value, ttlSeconds) {
      const options = ttlSeconds ? { expirationTtl: ttlSeconds } : undefined;
      await kv.put(key, JSON.stringify(value), options);
    },
    async delete(key) {
      await kv.delete(key);
    },
  };
}

export function resolveStore(env) {
  if (env.store) return env.store;
  if (env.NISHI) return createKvStore(env.NISHI);
  if (env.ALLOW_MEMORY_STORE === "1") {
    if (!env.__memoryStore) env.__memoryStore = createMemoryStore();
    return env.__memoryStore;
  }
  return null;
}

const FEED_TTL_SECONDS = 400 * 24 * 60 * 60;

export async function saveFeed(store, { schedule, grades, feedToken, account, tokenIsValid }) {
  let token = tokenIsValid(feedToken) ? feedToken : "";
  const studentId = schedule.student?.studentId || "";
  const indexKey = studentId ? `stu:${studentId}:${schedule.xnm}:${schedule.term}` : "";
  if (token) {
    const existing = await store.get(`feed:${token}`);
    const oldStudent = existing?.schedule?.student?.studentId || "";
    const oldAccount = existing?.account || "";
    if (existing && studentId && oldStudent && studentId !== oldStudent) token = "";
    else if (existing && !studentId && account && oldAccount && account !== oldAccount) token = "";
  }
  if (!token && indexKey) {
    const indexed = await store.get(indexKey);
    if (indexed?.token && tokenIsValid(indexed.token)) token = indexed.token;
  }
  if (!token) token = tokenIsValid.newToken();
  const record = {
    token,
    account,
    schedule,
    grades: grades || null,
    updatedAt: new Date().toISOString(),
  };
  await store.put(`feed:${token}`, record, FEED_TTL_SECONDS);
  if (indexKey) await store.put(indexKey, { token }, FEED_TTL_SECONDS);
  return record;
}
