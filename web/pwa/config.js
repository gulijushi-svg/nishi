// 与页面同源时留空。Cloudflare Workers 同时托管页面和接口时就是这样。
// 页面在 https://nishiapp.app/app/ 时，改成 Worker 的 https 地址，不要以斜杠结尾。
window.NISHI_API_BASE = "";
