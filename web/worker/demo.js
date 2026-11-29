import { startDevServer } from "./dev-server.js";
import { startMockJwgl } from "./test/mock-jwgl.js";

const mock = await startMockJwgl();
process.env.ACADEMIC_BASE = `${mock.url}/jwglxt/`;
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "demo-only-secret-not-for-production";
process.env.RATE_LIMIT = "0";
startDevServer();
console.log(`演示页面 http://127.0.0.1:${process.env.PORT || 8787}`);
console.log("演示学号 20240001");
console.log("演示密码只存在于本地教务替身，不是真实账号。");
console.log(`演示密码 ${mock.password}`);
