/** 郑州师范学院默认作息，与 Android `defaultPeriodTimes()` 一致。 */
export const PERIODS = [
  { period: 1, start: "08:10", end: "08:55" },
  { period: 2, start: "09:05", end: "09:50" },
  { period: 3, start: "10:10", end: "10:55" },
  { period: 4, start: "11:05", end: "11:50" },
  { period: 5, start: "12:20", end: "13:05" },
  { period: 6, start: "13:05", end: "13:50" },
  { period: 7, start: "14:10", end: "14:55" },
  { period: 8, start: "15:05", end: "15:50" },
  { period: 9, start: "16:10", end: "16:55" },
  { period: 10, start: "17:05", end: "17:50" },
  { period: 11, start: "18:30", end: "19:15" },
  { period: 12, start: "19:25", end: "20:10" },
  { period: 13, start: "20:20", end: "21:05" },
];

export function periodByNumber(period) {
  return PERIODS.find((item) => item.period === period) || null;
}
