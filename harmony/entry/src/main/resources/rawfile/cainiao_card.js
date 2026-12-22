(function(){
'use strict';
var ORIGIN='https://page.cainiao.com';
var PATH='/cn-app-web/identity-code/index.html';
if(location.origin!==ORIGIN||location.pathname!==PATH)return;
if(!window.__nishiCainiaoCard){
  var style=document.createElement('style');
  style.id='nishi-cainiao-style';
  style.textContent=[
    'html[data-nishi-card],html[data-nishi-card] body{margin:0!important;background:transparent!important;overflow-x:hidden!important}',
    'html[data-nishi-card] #root{position:fixed!important;left:0!important;top:0!important;width:100vw!important;overflow:hidden!important;clip-path:inset(50%)!important;transform:translateX(-200vw)!important;pointer-events:none!important}',
    '#nishi-cainiao-card[hidden],#nishi-cainiao-card [hidden]{display:none!important}',
    '#nishi-cainiao-card{box-sizing:border-box;padding:18px 16px 14px;color:#1A1B23;font:14px/1.45 system-ui,-apple-system,sans-serif;text-align:center}',
    '#nishi-cainiao-card header{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}',
    '#nishi-cainiao-card h2{margin:0;font-size:16px;font-weight:700;letter-spacing:0.2px}',
    '#nishi-cainiao-card .nishi-refresh{border:0;background:rgba(23,75,142,0.10);color:#174B8E;border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer}',
    '#nishi-cainiao-card .nishi-phone{font-size:15px;font-weight:600;margin-bottom:10px;opacity:0.9}',
    '#nishi-cainiao-card .nishi-code-box{box-sizing:border-box;background:#FFFFFF;border-radius:14px;padding:14px 10px;box-shadow:0 1px 4px rgba(0,0,0,0.06)}',
    '#nishi-cainiao-card [data-nishi-barcode]{display:block;width:100%;height:96px;object-fit:contain;margin:0 auto;cursor:pointer;transition:height 140ms ease}',
    '#nishi-cainiao-card [data-nishi-barcode][data-enlarged="true"]{height:144px}',
    '#nishi-cainiao-card .nishi-expiry{margin-top:10px;display:inline-block;padding:3px 10px;border-radius:999px;background:#EDF3FC;color:#174B8E;font-size:12px;font-weight:500}',
    '#nishi-cainiao-card .nishi-hint{margin-top:10px;font-size:12px;color:#5D6470}',
    '#nishi-cainiao-card .nishi-loading{padding:28px 12px 20px;display:flex;flex-direction:column;align-items:center;gap:16px}',
    '#nishi-cainiao-card .nishi-spinner{width:36px;height:36px;border:3px solid rgba(23,75,142,0.18);border-top-color:#174B8E;border-radius:50%;animation:nishi-spin 0.8s linear infinite}',
    '#nishi-cainiao-card .nishi-loading-text{font-size:19px;font-weight:700;line-height:1.35}',
    '@keyframes nishi-spin{to{transform:rotate(360deg)}}',
    // Match the native pickup card without restyling the provider's login or verification pages.
    '#nishi-cainiao-card[data-inline]{box-sizing:border-box;width:100%;height:100vh;padding:18px 16px;overflow:hidden;background:#fff;color:#1A1B23}',
    '#nishi-cainiao-card[data-inline] .nishi-ready{height:100%;display:flex;flex-direction:column;align-items:stretch}',
    '#nishi-cainiao-card[data-inline] header{min-height:26px;margin:0;gap:6px}',
    '#nishi-cainiao-card[data-inline] h2{font:600 17px/26px system-ui,sans-serif;letter-spacing:0;white-space:nowrap}',
    '#nishi-cainiao-card[data-inline] .nishi-refresh{display:none}',
    '#nishi-cainiao-card[data-inline] .nishi-expiry{margin:0;height:26px;max-width:58%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 10px;box-sizing:border-box;font:600 12px/26px system-ui,sans-serif;color:#005FB8;background:#EAF3FF;font-variant-numeric:tabular-nums}',
    '#nishi-cainiao-card[data-inline] .nishi-code-box{display:flex;align-items:center;min-height:0;flex:1;padding:0 5%;border:0;box-shadow:none;border-radius:0}',
    '#nishi-cainiao-card[data-inline] [data-nishi-barcode]{width:100%;height:clamp(92px,calc(100vh - 156px),104px);object-fit:fill;image-rendering:pixelated;-webkit-user-drag:none;-webkit-touch-callout:none}',
    '#nishi-cainiao-card[data-inline] .nishi-phone{order:1;margin:0;height:24px;font:600 17px/24px monospace;letter-spacing:0.4px;opacity:1}',
    '#nishi-cainiao-card[data-inline] .nishi-hint{order:2;font:12px/18px system-ui,sans-serif;margin-top:8px;color:#646B78}',
    '#nishi-cainiao-card[data-inline] [data-nishi-barcode][data-enlarged="true"]{height:100%}',
    '#nishi-cainiao-card[data-inline].nishi-enlarged header,#nishi-cainiao-card[data-inline].nishi-enlarged .nishi-phone{display:none}',
    '#nishi-cainiao-card[data-inline].nishi-enlarged .nishi-code-box{padding:0 1%}',
    'html[data-nishi-theme="dark"][data-nishi-card] body{background:#1C1C1E!important;min-height:100vh}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card{color:#F2F5FA}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card .nishi-refresh{background:rgba(168,199,250,0.16);color:#A8C7FA}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card .nishi-expiry{background:rgba(168,199,250,0.14);color:#B8D2FB}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card .nishi-hint{color:#A6B0C2}',
    'html[data-nishi-theme="dark"] #nishi-cainiao-card .nishi-spinner{border-color:rgba(168,199,250,0.22);border-top-color:#A8C7FA}'
  ].join('\n');
  (document.head||document.documentElement).appendChild(style);
  var card,barcode,phone,expiry,readyPane,loadingPane,sourceRoot,inlineMode=false,darkMode=false,scheduled=false,observer,timer;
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
      if(card.classList.contains('nishi-enlarged')){
        card.classList.remove('nishi-enlarged');
        card.querySelector('.nishi-hint').textContent='点按条码放大';
      }
      if(barcode){
        barcode.removeAttribute('src');
        barcode.removeAttribute('data-enlarged');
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
      '<header><h2>菜鸟出库码</h2><button type="button" class="nishi-refresh">刷新</button></header>'+
      '<div class="nishi-phone" hidden></div>'+
      '<div class="nishi-code-box"><img data-nishi-barcode alt="菜鸟出库码"></div>'+
      '<div class="nishi-expiry" hidden></div>'+
      '<div class="nishi-hint">点按条码可放大 · 仅供本人取件</div></div>';
    loadingPane=card.querySelector('.nishi-loading');
    readyPane=card.querySelector('.nishi-ready');
    barcode=card.querySelector('[data-nishi-barcode]');
    phone=card.querySelector('.nishi-phone');
    expiry=card.querySelector('.nishi-expiry');
    if(inlineMode){
      card.setAttribute('data-inline','');
      card.querySelector('header').appendChild(expiry);
      card.querySelector('.nishi-hint').textContent='点按条码放大';
    }
    card.querySelector('.nishi-refresh').addEventListener('click',function(){
      this.disabled=true;
      location.reload();
    });
    barcode.addEventListener('click',function(){
      var enlarged=this.getAttribute('data-enlarged')==='true';
      this.setAttribute('data-enlarged',enlarged?'false':'true');
      if(inlineMode){
        card.classList.toggle('nishi-enlarged',!enlarged);
        card.querySelector('.nishi-hint').textContent=enlarged?'点按条码放大':'点按条码缩小';
      }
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
    if(scheduled||document.hidden)return;
    scheduled=true;
    setTimeout(sync,120);
  }
  window.__nishiCainiaoCard=function(dark,inline){
    inlineMode=!!inline;
    darkMode=!!dark&&!inlineMode;
    sync();
    if(!observer&&typeof MutationObserver!=='undefined'){
      document.addEventListener('visibilitychange',queue);
      observer=new MutationObserver(queue);
      observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src','class','style']});
    }
    if(!timer){
      timer=setInterval(function(){if(!document.hidden)sync();},1000);
    }
  };
}
})();
