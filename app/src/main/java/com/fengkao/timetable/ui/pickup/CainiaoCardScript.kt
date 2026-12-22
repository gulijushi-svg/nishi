package com.fengkao.timetable.ui.pickup

/**
 * Pure presentation script for the official Cainiao identity-code page, inspired by
 * MIT-licensed HandyCode (`cainiao-layout.js` / `official-identity.js`).
 *
 * Security invariants:
 * - Runs only on exact `https://page.cainiao.com/cn-app-web/identity-code/index.html`.
 * - Never reads cookies, storage, network APIs, or any native JS bridge.
 * - Restores the untouched official `#root` whenever login, verification, phone binding,
 *   or an unrecognized DOM layout appears.
 */
internal object CainiaoCardScript {
    const val LOADING_MESSAGE = "正在获取菜鸟驿站身份码"

    private const val SCRIPT = """(function(){
'use strict';
var ORIGIN='https://page.cainiao.com';
var PATH='/cn-app-web/identity-code/index.html';
if(location.origin!==ORIGIN||location.pathname!==PATH)return;
if(!window.__nishiCainiaoCard){
  var style=document.createElement('style');
  style.id='nishi-cainiao-style';
  style.textContent=[
    'html[data-nishi-card],html[data-nishi-card] body{margin:0!important;background:transparent!important;overflow-x:hidden!important}',
    'html[data-nishi-card] #root{position:fixed!important;left:0!important;top:0!important;width:100vw!important;transform:translateX(-200vw)!important;pointer-events:none!important}',
    '#nishi-cainiao-card[hidden],#nishi-cainiao-card [hidden]{display:none!important}',
    '#nishi-cainiao-card{position:fixed;inset:0;overflow:auto;box-sizing:border-box;padding:18px 16px;background:#FFF;color:#1A1B23;font:14px/1.4 system-ui,-apple-system,sans-serif;text-align:center}',
    '#nishi-cainiao-card .nishi-ready{min-height:100%;display:flex;flex-direction:column;gap:6px}',
    '#nishi-cainiao-card header{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;min-height:26px}',
    '#nishi-cainiao-card h2{margin:0;font-size:17px;font-weight:600}',
    '#nishi-cainiao-card .nishi-phone{font-size:16px;font-weight:600;font-variant-numeric:tabular-nums}',
    '#nishi-cainiao-card .nishi-code-box{box-sizing:border-box;margin:auto 0;background:#FFFFFF;border-radius:12px;padding:8px}',
    '#nishi-cainiao-card [data-nishi-barcode]{display:block;width:100%;height:104px;image-rendering:pixelated;margin:0 auto;cursor:pointer;transition:height 140ms ease}',
    '#nishi-cainiao-card [data-nishi-barcode][data-enlarged="true"]{height:148px}',
    '#nishi-cainiao-card .nishi-expiry{padding:4px 10px;border-radius:999px;background:#EAF3FF;color:#005FB8;font-size:12px;font-weight:600}',
    '#nishi-cainiao-card .nishi-hint{font-size:12px;color:#646B78}',
    '#nishi-cainiao-card .nishi-loading{padding:28px 12px 20px;display:flex;flex-direction:column;align-items:center;gap:16px}',
    '#nishi-cainiao-card .nishi-spinner{width:36px;height:36px;border:3px solid rgba(23,75,142,0.18);border-top-color:#174B8E;border-radius:50%;animation:nishi-spin 0.8s linear infinite}',
    '#nishi-cainiao-card .nishi-loading-text{font-size:19px;font-weight:700;line-height:1.35}',
    '@keyframes nishi-spin{to{transform:rotate(360deg)}}',
    '@media (max-width:320px){#nishi-cainiao-card{padding:12px}#nishi-cainiao-card h2{font-size:16px}#nishi-cainiao-card .nishi-expiry{padding:4px 7px}#nishi-cainiao-card [data-nishi-barcode]{height:88px}}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card{background:#272931;color:#F2F5FA}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card .nishi-expiry{background:rgba(168,199,250,0.14);color:#B8D2FB}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card .nishi-hint{color:#A6B0C2}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card .nishi-spinner{border-color:rgba(168,199,250,0.22);border-top-color:#A8C7FA}'
  ].join('\n');
  (document.head||document.documentElement).appendChild(style);
  var card,barcode,phone,expiry,readyPane,loadingPane,sourceRoot,darkMode=false,scheduled=false,observer,timer;
  function visible(el){
    if(!el||!el.getClientRects||!el.getClientRects().length)return false;
    var s=getComputedStyle(el);
    return s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0;
  }
  function isAuthUrl(raw){
    try{
      var u=new URL(raw,location.href);
      if(!/(^|\.)(taobao|tmall|alipay|cainiao|alibaba)\.com$/i.test(u.hostname))return false;
      return /^(login|passport|aq|sec)\./i.test(u.hostname)||/(^|\/)(login|punish|verify|baxia)(\.|\/|_|-|$)/i.test(u.pathname);
    }catch(_){return false;}
  }
  function needsOfficialUi(){
    if(isAuthUrl(location.href))return true;
    var frames=document.querySelectorAll('iframe');
    for(var i=0;i<frames.length;i++){
      var f=frames[i];
      if(!visible(f))continue;
      var src=f.getAttribute('src')||f.src||'';
      var r=f.getBoundingClientRect();
      if((!src||src==='about:blank')&&r.width>=window.innerWidth*0.75&&r.height>=window.innerHeight*0.45)return true;
      if(src&&isAuthUrl(src))return true;
    }
    var inputs=document.querySelectorAll('input,textarea,[contenteditable="true"],[role="textbox"]');
    for(var j=0;j<inputs.length;j++){
      var el=inputs[j];
      if(card&&card.contains(el))continue;
      if(visible(el))return true;
    }
    if(visible(document.querySelector('[class*="modal-auth-auth-modal-body-"]')))return true;
    if(visible(document.querySelector('[class^="bind-phone-root-"]')))return true;
    return false;
  }
  function hideCard(){
    if(card){
      card.hidden=true;
      if(barcode){
        barcode.removeAttribute('src');
        if(barcode.hasAttribute('data-enlarged')){
          barcode.removeAttribute('data-enlarged');
          card.querySelector('.nishi-hint').textContent='点按条码放大';
        }
      }
    }
    document.documentElement.removeAttribute('data-nishi-card');
    if(sourceRoot)sourceRoot.removeAttribute('inert');
  }
  function showSource(){
    hideCard();
    document.documentElement.setAttribute('data-nishi-official','1');
  }
  function updateText(el,selector,pattern){
    var orig=sourceRoot&&sourceRoot.querySelector(selector);
    var m=orig&&orig.textContent&&orig.textContent.match(pattern);
    var t=m?m[0]:'';
    if(el.textContent!==t)el.textContent=t;
    el.hidden=!t;
  }
  function mount(){
    card=document.createElement('section');
    card.id='nishi-cainiao-card';
    card.hidden=true;
    card.innerHTML='<div class="nishi-loading"><div class="nishi-spinner" aria-hidden="true"></div>'+
      '<div class="nishi-loading-text">正在获取菜鸟驿站身份码</div></div>'+
      '<div class="nishi-ready" hidden>'+
      '<header><h2>菜鸟出库码</h2><div class="nishi-expiry" hidden></div></header>'+
      '<div class="nishi-code-box"><img data-nishi-barcode alt="菜鸟出库码" role="button" tabindex="0"></div>'+
      '<div class="nishi-phone" hidden></div>'+
      '<div class="nishi-hint">点按条码放大</div></div>';
    loadingPane=card.querySelector('.nishi-loading');
    readyPane=card.querySelector('.nishi-ready');
    barcode=card.querySelector('[data-nishi-barcode]');
    phone=card.querySelector('.nishi-phone');
    expiry=card.querySelector('.nishi-expiry');
    barcode.addEventListener('click',function(){
      var enlarged=this.getAttribute('data-enlarged')==='true';
      this.setAttribute('data-enlarged',enlarged?'false':'true');
      card.querySelector('.nishi-hint').textContent=enlarged?'点按条码放大':'点按条码还原';
    });
    barcode.addEventListener('keydown',function(e){
      if(e.key==='Enter'||e.key===' '){e.preventDefault();this.click();}
    });
    document.body.appendChild(card);
  }
  function pinRoot(){
    var root=document.getElementById('root');
    if(root){
      sourceRoot=root;
      sourceRoot.setAttribute('inert','');
    }
  }
  function showLoading(){
    if(!document.body)return;
    document.documentElement.removeAttribute('data-nishi-official');
    if(!card)mount();
    loadingPane.hidden=false;
    readyPane.hidden=true;
    card.hidden=false;
    document.documentElement.setAttribute('data-nishi-card','loading');
    pinRoot();
  }
  function showReady(){
    loadingPane.hidden=true;
    readyPane.hidden=false;
    card.hidden=false;
    document.documentElement.removeAttribute('data-nishi-official');
    document.documentElement.setAttribute('data-nishi-card','ready');
    pinRoot();
  }
  function sync(){
    scheduled=false;
    if(!document.body)return;
    document.documentElement.setAttribute('data-nishi-theme',darkMode?'dark':'light');
    if(needsOfficialUi()){showSource();return;}
    var code=document.getElementById('auth-code-id');
    var root=document.getElementById('root');
    if(!root||!code||!root.contains(code)||!visible(code)||!code.complete||!code.naturalWidth){
      showLoading();
      return;
    }
    sourceRoot=root;
    if(!card)mount();
    var src=code.currentSrc||code.src;
    if(!src){showLoading();return;}
    if(barcode.getAttribute('src')!==src)barcode.src=src;
    if(!barcode.complete||!barcode.naturalWidth){
      showLoading();
      return;
    }
    updateText(phone,'[class^="home-name-"]',/\b1\d{2}[*＊•]{4}\d{4}\b/);
    updateText(expiry,'[class^="info-bottom-root-"]',/\d+(?:分钟|秒)后自动刷新/);
    showReady();
  }
  function queue(){
    if(scheduled)return;
    scheduled=true;
    requestAnimationFrame(sync);
  }
  window.__nishiCainiaoCard=function(dark){
    darkMode=!!dark;
    sync();
    if(!observer&&typeof MutationObserver!=='undefined'){
      observer=new MutationObserver(queue);
      observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src','class','style']});
    }
    if(!timer){
      document.addEventListener('load',function(e){
        if(e.target===barcode||e.target.id==='auth-code-id')queue();
      },true);
      document.addEventListener('visibilitychange',function(){if(!document.hidden)sync();});
      timer=setInterval(function(){if(!document.hidden)sync();},1000);
    }
  };
}
})();"""

    /** Reads only presentation flags written by this script. Never inspects cookies or storage. */
    const val PHASE_PROBE =
        "(function(){var h=document.documentElement;" +
            "if(h.getAttribute('data-nishi-official')==='1')return 'official';" +
            "if(h.getAttribute('data-nishi-card')==='ready')return 'ready';" +
            "return 'loading';})()"

    internal fun bootstrap(dark: Boolean): String =
        "$SCRIPT\nwindow.__nishiCainiaoCard && window.__nishiCainiaoCard($dark);"
}

internal enum class CainiaoCardPhase { LOADING, READY, OFFICIAL }

internal fun parseCainiaoCardPhase(raw: String?): CainiaoCardPhase {
    val value = raw?.trim()?.removeSurrounding("\"")?.removeSurrounding("'")
    return when (value) {
        "ready" -> CainiaoCardPhase.READY
        "official" -> CainiaoCardPhase.OFFICIAL
        else -> CainiaoCardPhase.LOADING
    }
}
