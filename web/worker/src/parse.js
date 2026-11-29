/**
 * 课表与成绩解析。课表对应 `WebScheduleParser`，成绩 JSON 对应 `GradeParser.parse`。
 * 登录后的成绩接口返回 JSON；教务网页里的 HTML 成绩表不在这一期。
 */
import { autoTerm, termOfXqm } from "../../pwa/lib/term.js";

function trimText(value) {
  if (value == null) return "";
  return String(value).trim();
}

function cleanText(value) {
  return trimText(value)
    .normalize("NFKC")
    .replace(/\u200B/g, "")
    .replace(/\uFEFF/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function first(obj, keys, { ignoreCase = false, clean = false } = {}) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return "";
  const text = (value) => (clean ? cleanText(value) : trimText(value));
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const value = text(obj[key]);
      if (value && !/^null$/i.test(value)) return value;
    }
  }
  if (!ignoreCase) return "";
  const actual = Object.keys(obj);
  for (const key of keys) {
    const found = actual.find((item) => item.toLowerCase() === key.toLowerCase());
    if (!found) continue;
    const value = text(obj[found]);
    if (value && !/^null$/i.test(value)) return value;
  }
  return "";
}

function intOrNull(value) {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  const text = trimText(value);
  if (!/^-?\d+$/.test(text)) return null;
  return Number(text);
}

function numberOrNull(value) {
  const text = cleanText(value).replace(/\s+/g, "");
  if (["", "-", "--", "—", "null", "none", "nan"].includes(text.toLowerCase())) return null;
  const numeric = Number(text.replace(/%$/, "").replace(/分$/, ""));
  return Number.isFinite(numeric) ? numeric : null;
}

function dayOf(text) {
  const chars = ["一", "二", "三", "四", "五", "六", "日", "天"];
  for (const char of String(text || "")) {
    const index = chars.indexOf(char);
    if (index >= 0) return index >= 6 ? 7 : index + 1;
  }
  return null;
}

function parseSections(raw) {
  if (!String(raw || "").trim()) return [];
  const out = [];
  for (const part0 of String(raw).split(/[,，;；]/)) {
    let text = part0.trim();
    if (text.endsWith("节")) text = text.slice(0, -1).trim();
    if (!text) continue;
    if (text.includes("-")) {
      const nums = [...text.matchAll(/\d+/g)].map((match) => Number(match[0]));
      if (nums.length >= 2) {
        const start = Math.min(24, Math.max(1, nums[0]));
        const end = Math.min(24, Math.max(start, nums[1]));
        out.push([start, end]);
      }
      continue;
    }
    const digits = [...text].filter((char) => char >= "0" && char <= "9").join("");
    if (!digits) continue;
    if (digits.length >= 2 && digits.length % 2 === 0 && digits.startsWith("0")) {
      const nums = digits.match(/.{2}/g).map((item) => Number(item));
      for (let i = 0; i + 1 < nums.length; i += 2) {
        out.push([Math.min(24, Math.max(1, nums[i])), Math.min(24, Math.max(1, nums[i + 1]))]);
      }
    } else {
      const n = Number(digits);
      if (Number.isFinite(n)) {
        const period = Math.min(24, Math.max(1, n));
        out.push([period, period]);
      }
    }
  }
  return out;
}

function parseWeeks(raw) {
  const text = String(raw || "").replace(/[{}第]/g, "").trim();
  if (!text) return Array.from({ length: 16 }, (_, index) => index + 1);
  const result = new Set();
  for (const part0 of text.split(/[,，;；]/)) {
    const part = part0.trim();
    if (!part) continue;
    const odd = part.includes("(单)") || part.includes("(单周)") || part.endsWith("单");
    const even = part.includes("(双)") || part.includes("(双周)") || part.endsWith("双");
    const numbers = [...part.matchAll(/\d+/g)].map((match) => Number(match[0]));
    if (numbers.length === 0) continue;
    const start = Math.min(30, Math.max(1, numbers[0]));
    const end = Math.min(30, Math.max(start, numbers[1] ?? start));
    for (let week = start; week <= end; week += 1) {
      if (odd && week % 2 === 0) continue;
      if (even && week % 2 === 1) continue;
      result.add(week);
    }
  }
  return [...result].sort((a, b) => a - b);
}

function findKbList(data, depth = 0) {
  if (depth > 5 || !data || typeof data !== "object") return null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = findKbList(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const key of ["kbList", "kbxx", "tmp_list"]) {
    if (Array.isArray(data[key])) return data[key];
  }
  for (const value of Object.values(data)) {
    if (value && typeof value === "object") {
      const found = findKbList(value, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function asObject(value) {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function parseSchedule(raw) {
  const data = asObject(raw?.data);
  if (!data) return null;
  const kbList = findKbList(data);
  if (!kbList || kbList.length === 0) return null;
  const xnm = intOrNull(raw.xnm) ?? autoTerm().xnm;
  const term = termOfXqm(raw.xqm);
  const studentInfo = data.xsxx || data.student || data.studentInfo || null;
    const className = trimText(studentInfo?.BJMC);
  const student = {
    name: trimText(studentInfo?.XM),
    studentId: first(studentInfo, ["XH_ID", "XH", "xh_id"]),
    className,
    department: first(studentInfo, ["JGMC", "YXMC", "department"]),
    major: first(studentInfo, ["ZYMCM", "ZYMC", "major"]),
    grade: first(studentInfo, ["NJDM_ID", "NJMC", "grade"]),
  };
  const blocks = [];
  for (const item of kbList) {
    if (!item || typeof item !== "object") continue;
    const name = first(item, ["kcmc", "kcm", "courseName"]);
    if (!name) continue;
    const day = intOrNull(item.xqj) ?? dayOf(trimText(item.xqjmc));
    if (!day) continue;
    const sectionText = first(item, ["jcs", "jc", "classSessions"]);
    const sections = parseSections(sectionText);
    if (sections.length === 0) continue;
    const weekText = first(item, ["zcd", "kkzc", "zc", "classWeek"]);
    const weeks = parseWeeks(weekText);
    if (weeks.length === 0) continue;
    for (const [start, end] of sections) {
      blocks.push({
        name,
        place: first(item, ["cdmc", "classroomName", "jxcd"]),
        teacher: first(item, ["xm", "jsxm", "teacher"]),
        campus: first(item, ["xqmc", "campus"]),
        dayOfWeek: Math.min(7, Math.max(1, day)),
        startPeriod: start,
        endPeriod: end,
        weeks,
        weeksText: weekText,
        className,
      });
    }
  }
  if (blocks.length === 0) return null;
  const merged = new Map();
  for (const block of blocks) {
    const key = [block.name, block.dayOfWeek, block.startPeriod, block.endPeriod, block.place, block.teacher].join("|");
    const old = merged.get(key);
    if (!old) merged.set(key, block);
    else old.weeks = [...new Set([...old.weeks, ...block.weeks])].sort((a, b) => a - b);
  }
  return {
    xnm,
    term,
    fetchedAt: Date.now(),
    student,
    courses: [...merged.values()].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startPeriod - b.startPeriod),
  };
}

function findItems(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  for (const key of ["items", "rows", "data"]) {
    if (Array.isArray(data[key])) return data[key];
  }
  return null;
}

const PASSED_GRADES = new Set(["优秀", "良好", "中等", "及格", "通过"]);

function normalizeGrade(value) {
  return cleanText(value).replace(/\s+/g, "");
}

function isLetterGradeRecord(record) {
  const nature = cleanText(record.gradeNature);
  return ["等级制", "五级制", "两级制", "等级考核"].some((label) => nature.includes(label));
}

export function parseGrades(raw) {
  const data = asObject(raw?.data) || (raw && typeof raw === "object" ? raw : null);
  if (!data) return null;
  const items = findItems(data) || findItems(raw);
  if (!items) return null;
  const xnm = intOrNull(first(raw, ["xnm"])) ?? intOrNull(first(data, ["xnm"])) ?? autoTerm().xnm;
  const term = termOfXqm(first(raw, ["xqm", "term"]) || first(data, ["xqm", "term"]));
  const records = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const title = first(item, ["kcmc", "courseName", "title", "KCMC"], { ignoreCase: true, clean: true });
    if (!title) continue;
    const gradeOptions = { ignoreCase: true, clean: true };
    const grade = first(item, ["cj", "grade", "CJ", "score"], gradeOptions);
    const score = ["cj", "grade", "score", "CJ"].map((key) => numberOrNull(first(item, [key], gradeOptions))).find((value) => value != null) ?? null;
    records.push({
      courseId: first(item, ["kch_id", "kch", "course_id", "KCH", "KCH_ID"], gradeOptions),
      title,
      teacher: first(item, ["jsxm", "jsxx", "teacher", "JSXM"], gradeOptions),
      className: first(item, ["jxbmc", "bjmc", "class_name", "JXBMC"], gradeOptions),
      credit: numberOrNull(first(item, ["xf", "credit", "XF"], gradeOptions)) ?? 0,
      category: first(item, ["kclbmc", "kklxmc", "category", "KCLBMC"], gradeOptions),
      nature: first(item, ["kcxzmc", "kcxz", "nature", "KCXZMC"], gradeOptions),
      grade,
      score,
      gradePoint: numberOrNull(first(item, ["jd", "gradePoint", "grade_point", "JD"], gradeOptions)),
      gradeNature: first(item, ["ksxz", "grade_nature", "KSXZ"], gradeOptions),
      college: first(item, ["kkbmmc", "college", "KKBMMC"], gradeOptions),
    });
  }
  const student = data.xsxx || data.student || items[0] || null;
  const snapshot = {
    xnm,
    term,
    fetchedAt: Date.now(),
    studentName: first(student, ["xm", "studentName", "name", "XM"], { ignoreCase: true, clean: true }),
    records,
    usedFallbackGradePoint: false,
  };
  if (snapshot.records.some((record) => record.gradePoint != null)) return snapshot;
  const numericScores = snapshot.records.filter((record) => {
    if (record.score == null || record.score < 0 || record.score > 100) return false;
    return !isLetterGradeRecord(record);
  });
  if (numericScores.length === 0) return snapshot;
  snapshot.usedFallbackGradePoint = true;
  snapshot.records = snapshot.records.map((record) => {
    if (record.score == null || record.score < 0 || record.score > 100 || isLetterGradeRecord(record)) return record;
    return { ...record, gradePoint: record.score < 60 ? 0 : (record.score - 50) / 10 };
  });
  return snapshot;
}

export function summarizeGrades(snapshot) {
  if (!snapshot) return null;
  const scored = snapshot.records.filter((record) => record.score != null && record.credit > 0);
  const creditSum = scored.reduce((sum, record) => sum + record.credit, 0);
  const graded = snapshot.records.filter((record) => record.gradePoint != null && record.credit > 0);
  const gradedCredit = graded.reduce((sum, record) => sum + record.credit, 0);
  const passed = snapshot.records.filter((record) => {
    const numeric = record.score ?? numberOrNull(record.grade);
    if (numeric != null && numeric >= 60) return true;
    return PASSED_GRADES.has(normalizeGrade(record.grade));
  }).length;
  return {
    totalCredits: snapshot.records.reduce((sum, record) => sum + record.credit, 0),
    weightedAverage: creditSum > 0 ? scored.reduce((sum, record) => sum + record.credit * record.score, 0) / creditSum : null,
    gpa: gradedCredit > 0 ? graded.reduce((sum, record) => sum + record.credit * record.gradePoint, 0) / gradedCredit : null,
    passedCount: passed,
    totalCount: snapshot.records.length,
    usedFallbackGradePoint: snapshot.usedFallbackGradePoint,
  };
}
