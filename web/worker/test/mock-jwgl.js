import http from "node:http";
import { generateKeyPairSync, privateDecrypt, constants } from "node:crypto";

const PASSWORD = "correct-password-zebra";

function b64urlToB64(value) {
  const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
  return value.replace(/-/g, "+").replace(/_/g, "/") + pad;
}

function demoSchedule(account) {
  return {
    xsxx: {
      XM: "演示同学",
      XH_ID: account,
      BJMC: "24计算机科学与技术1班",
      JGMC: "信息科学与技术学院",
      ZYMCM: "计算机科学与技术",
      NJDM_ID: "2024",
    },
    kbList: [
      { kcmc: "高等数学（上）", cdmc: "明理楼 A-201", xm: "陈立群", xqj: "1", jc: "1-2", zcd: "1-16周", xqmc: "东校区" },
      { kcmc: "大学英语", cdmc: "博学楼 B-105", xm: "周敏", xqj: "2", jc: "3-4", zcd: "1-16周", xqmc: "东校区" },
      { kcmc: "程序设计基础", cdmc: "实验楼 C-301", xm: "示例教师", xqj: "3", jcs: "5-6,9-10", zcd: "1-16周", xqmc: "东校区" },
      { kcmc: "体育", cdmc: "田径场", xm: "李教练", xqj: "4", jc: "7-8", zcd: "1-16周", xqmc: "东校区" },
      { kcmc: "形势与政策", cdmc: "文德楼 101", xm: "赵老师", xqj: "5", jc: "1-2", zcd: "1-8周", xqmc: "东校区" },
      { kcmc: "大学物理实验", cdmc: "实验楼 D-102", xm: "实验员", xqj: "3", jc: "11-12", zcd: "1-16周(单)", xqmc: "东校区" },
    ],
  };
}

function demoGrades() {
  return {
    items: [
      { kch_id: "DEMO-MATH", kcmc: "高等数学（上）", jsxm: "陈立群", jxbmc: "测试班 1", xf: "4.0", kcxzmc: "必修", cj: "86", jd: "3.6", ksxz: "考试", kkbmmc: "信息科学与技术学院" },
      { kch_id: "DEMO-CS101", kcmc: "程序设计基础", jsxm: "示例教师", jxbmc: "测试班 1", xf: "3.0", kclbmc: "专业必修", kcxzmc: "必修", cj: "92", jd: "4.2", ksxz: "考试", kkbmmc: "信息科学与技术学院" },
      { kcmc: "大学英语", jsxm: "周敏", xf: "2.0", cj: "85", jd: "3.5", ksxz: "考试" },
    ],
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function startMockJwgl({ encrypt = false, csrf = true, captcha = false, emptyDirectSchedule = false } = {}) {
  const pair = encrypt ? generateKeyPairSync("rsa", { modulusLength: 1024 }) : null;
  const jwk = pair ? pair.publicKey.export({ format: "jwk" }) : null;
  const sessions = new Map();
  const requests = [];
  let guest = 0;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const body = await readBody(req);
    const form = body ? Object.fromEntries(new URLSearchParams(body)) : {};
    requests.push({
      method: req.method,
      path: url.pathname + url.search,
      headers: req.headers,
      form,
    });
    const cookie = req.headers.cookie || "";
    const send = (status, headers, text) => {
      res.writeHead(status, headers);
      res.end(text);
    };
    const loginHtml = (tip = "") => `<!DOCTYPE html><html><body>
      ${csrf ? `<input type="hidden" id="csrftoken" name="csrftoken" value="csrf-token,second"/>` : ""}
      <input type="hidden" name="mmsfjm" id="mmsfjm" value= ${encrypt ? "1" : "0"}>
      <p id="tips" class="bg_danger sl_danger">${tip}</p>
      <form action="/jwglxt/xtgl/login_slogin.html"></form>
      </body></html>`;

    if (req.method === "GET" && url.pathname === "/jwglxt/xtgl/login_slogin.html") {
      guest += 1;
      const id = `guest-${guest}`;
      sessions.set(id, { account: "" });
      send(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Set-Cookie": [
          `JSESSIONID=${id}; Path=/jwglxt; HttpOnly`,
          "route=mock-route; Path=/",
        ],
      }, loginHtml());
      return;
    }
    if (req.method === "GET" && url.pathname === "/jwglxt/xtgl/login_getPublicKey.html") {
      if (!pair) {
        send(404, { "Content-Type": "text/plain" }, "no key");
        return;
      }
      send(200, { "Content-Type": "application/json" }, JSON.stringify({
        modulus: b64urlToB64(jwk.n),
        exponent: b64urlToB64(jwk.e),
      }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/jwglxt/xtgl/login_slogin.html") {
      if (captcha) {
        send(200, { "Content-Type": "text/html; charset=utf-8" }, loginHtml("需要验证码"));
        return;
      }
      const sessionId = /JSESSIONID=([^;]+)/.exec(cookie)?.[1] || "";
      let plain = form.mm || "";
      if (encrypt) {
        try {
          plain = privateDecrypt(
            { key: pair.privateKey, padding: constants.RSA_PKCS1_PADDING },
            Buffer.from(form.mm, "base64"),
          ).toString("utf8");
        } catch {
          plain = "";
        }
      }
      if (!sessions.has(sessionId) || !cookie.includes("route=mock-route") || plain !== PASSWORD || !form.yhm) {
        send(200, { "Content-Type": "text/html; charset=utf-8" }, loginHtml("用户名或密码不正确"));
        return;
      }
      if (csrf && form.csrftoken !== "csrf-token,second") {
        send(200, { "Content-Type": "text/html; charset=utf-8" }, loginHtml("用户名或密码不正确"));
        return;
      }
      const logged = `logged-${sessionId}`;
      sessions.set(logged, { account: form.yhm });
      send(302, {
        Location: "/jwglxt/xtgl/index_initMenu.html",
        "Set-Cookie": `JSESSIONID=${logged}; Path=/jwglxt; HttpOnly`,
      }, "");
      return;
    }
    if (req.method === "GET" && url.pathname === "/jwglxt/xtgl/index_initMenu.html") {
      send(200, { "Content-Type": "text/html; charset=utf-8" }, "<html>index_initMenu</html>");
      return;
    }
    const sessionId = /JSESSIONID=([^;]+)/.exec(cookie)?.[1] || "";
    const session = sessions.get(sessionId);
    if (!session?.account) {
      send(200, { "Content-Type": "text/html; charset=utf-8" }, loginHtml("用户登录"));
      return;
    }
    if (req.method === "POST" && url.pathname === "/jwglxt/kbcx/xskbcx_cxXsKb.html") {
      send(200, { "Content-Type": "application/json; charset=utf-8" }, emptyDirectSchedule ? "{}" : JSON.stringify(demoSchedule(session.account)));
      return;
    }
    if (req.method === "POST" && url.pathname === "/jwglxt/kbcx/xskbcx_cxXsgrkb.html") {
      send(200, { "Content-Type": "application/json; charset=utf-8" }, JSON.stringify(demoSchedule(session.account)));
      return;
    }
    if (req.method === "POST" && url.pathname === "/jwglxt/cjcx/cjcx_cxXsgrcj.html") {
      send(200, { "Content-Type": "application/json; charset=utf-8" }, JSON.stringify(demoGrades()));
      return;
    }
    send(404, { "Content-Type": "text/plain" }, "not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    url: `http://127.0.0.1:${address.port}`,
    password: PASSWORD,
    requests,
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}
