// 支付宝 WebView（appId=20000067）内的收银桥接页脚本。
// 从 location.hash 读取 orderStr（不经过 HTTP 请求、不修改原串字符），调用官方 AlipayJSBridge.tradePay。
// 外部 JS 文件 + 零内联脚本：即使将来服务端加上 script-src 'self' CSP 头也照样能跑。
(function () {
  var params = new URLSearchParams(String(location.hash || '').replace(/^#/, ''))
  var orderStr = params.get('orderStr') || ''
  var amount = params.get('amount') || ''

  var amountEl = document.getElementById('amount')
  var titleEl = document.getElementById('title')
  var msgEl = document.getElementById('msg')
  var retryBtn = document.getElementById('retry')
  var backLink = document.getElementById('back')

  if (amount && /^[0-9.]+$/.test(amount)) {
    amountEl.textContent = '¥' + amount
    amountEl.classList.remove('hidden')
  }

  function bridge() {
    return window.AlipayJSBridge || null
  }

  function popWindow() {
    var b = bridge()
    if (b) {
      try { b.call('popWindow'); return } catch (e) { /* fall through */ }
    }
    try { window.close() } catch (e) { /* ignore */ }
    if (history.length > 1) {
      try { history.back() } catch (e) { /* ignore */ }
    }
  }

  backLink.addEventListener('click', function (e) {
    e.preventDefault()
    popWindow()
  })

  if (!orderStr) {
    titleEl.textContent = '缺少支付参数'
    msgEl.textContent = '没有拿到有效的订单支付串，请返回泥石校园重新发起付款（历史订单 → 待支付 → 去支付）。'
    retryBtn.classList.add('hidden')
    return
  }

  var inFlight = false
  var autoStarted = false

  function onResult(result) {
    inFlight = false
    var code = String((result && result.resultCode) || '')
    if (code === '9000') {
      titleEl.textContent = '支付成功'
      msgEl.textContent = '即将返回泥石校园，订单状态会自动刷新。'
      retryBtn.classList.add('hidden')
      setTimeout(popWindow, 600)
      return
    }
    if (code === '6001') {
      titleEl.textContent = '已取消付款'
      msgEl.textContent = '这笔订单仍是待支付状态，不会重复扣款。可点击下方按钮继续付款，或返回泥石校园取消订单。'
      retryBtn.textContent = '继续支付宝付款'
      retryBtn.classList.remove('hidden')
      return
    }
    titleEl.textContent = code === '8000' || code === '6004' ? '支付结果确认中' : '支付未完成'
    msgEl.textContent = '支付宝返回码：' + (code || '未知') +
      '。若银行卡已扣款请勿重复支付，先关闭此页回泥石校园刷新订单状态。'
    retryBtn.textContent = '重新唤起支付宝收银台'
    retryBtn.classList.remove('hidden')
  }

  function startPay() {
    if (inFlight) return
    var b = bridge()
    if (!b) {
      titleEl.textContent = '未检测到支付宝环境'
      msgEl.textContent = '请在支付宝 App 内打开本页（从泥石校园点「打开支付宝付款」）。'
      retryBtn.classList.add('hidden')
      return
    }
    inFlight = true
    titleEl.textContent = '请在下方确认付款'
    msgEl.textContent = '正在弹出支付宝官方收银台，仅支持支付宝付款。'
    retryBtn.classList.add('hidden')
    try {
      b.call('tradePay', { orderStr: orderStr }, onResult)
    } catch (e) {
      inFlight = false
      titleEl.textContent = '唤起收银台失败'
      msgEl.textContent = '请重试，或返回泥石校园在「历史订单 → 待支付」里继续支付。'
      retryBtn.classList.remove('hidden')
    }
  }

  retryBtn.addEventListener('click', startPay)

  function tryAutoStart() {
    if (autoStarted || bridge() === null) return
    autoStarted = true
    startPay()
  }

  document.addEventListener('AlipayJSBridgeReady', tryAutoStart, { once: true })
  tryAutoStart()
  if (!autoStarted) {
    titleEl.textContent = '正在等待支付宝支付组件…'
    msgEl.textContent = '若长时间没有反应，说明本页未在支付宝 App 内打开，请返回泥石校园重新点击「打开支付宝付款」。'
    var attempts = 0
    var timer = setInterval(function () {
      attempts += 1
      tryAutoStart()
      if (autoStarted) {
        clearInterval(timer)
      } else if (attempts >= 15) {
        clearInterval(timer)
        titleEl.textContent = '未检测到支付宝环境'
        msgEl.textContent = '本页需要在支付宝 App 内打开才能拉起收银台。请返回泥石校园重新点击「打开支付宝付款」，或在「企鹅洗衣/胖乖生活」小程序的待支付订单中完成付款。'
      }
    }, 200)
  }
})()
