/* PASIYA NEXUS: aurora layers, spotlight, tilt, scroll progress + GLOBAL settings (one set, applied on every page and every open tab) */
(function(){
  var D=document,H=D.documentElement;
  var reduceOS=matchMedia('(prefers-reduced-motion:reduce)').matches,touch=matchMedia('(hover:none)').matches||matchMedia('(pointer:coarse)').matches;
  function role(){
    if(window.PS_ROLE)return window.PS_ROLE;
    var p=location.pathname;
    if(/^\/qr(\/|$)/.test(p))return'qr';if(/^\/ai(\/|$)/.test(p))return'ai';if(/^\/bot(\/|$)/.test(p))return'bot';
    if(/^\/api(\/|$)/.test(p))return'api';if(/^\/pastpapers(\/|$)/.test(p))return'papers';return'ofc';
  }
  var ROLE=role(),KEY='nexus_cfg';
  var NAMES={ofc:'OFC',bot:'WA Bot',qr:'QR',ai:'AI',api:'API',papers:'Past Papers'};
  /* background animation starts OFF everywhere (snow too on phones); anyone can switch it ON in Settings > Page look */
  var DEF={skin:true,motion:false,bg:'both',spot:true,tilt:true,snow:!touch};
  var cfg=load();
  function load(){var c={},k;try{c=JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch(e){}for(k in DEF)if(typeof c[k]!==typeof DEF[k])c[k]=DEF[k];if(['both','aurora','stars','plain'].indexOf(c.bg)<0)c.bg='both';c.skin=true;/* Nexus skin is always on (no switch any more) */
    if(c.v!==3){c.motion=false;if(touch)c.snow=false}/* background animation is OFF by default everywhere; older saved settings start calm once */
    c.v=3;return c}
  function save(){try{localStorage.setItem(KEY,JSON.stringify(cfg))}catch(e){}}

  /* apply settings to the page (runs at start and on every change) */
  function apply(){
    H.classList.toggle('nx-skin-off',!cfg.skin);
    H.classList.toggle('nx-calm',!cfg.motion);
    H.classList.toggle('nx-no-spot',!cfg.spot);
    H.classList.toggle('nx-no-snow',!cfg.snow);
    H.dataset.nxBg=cfg.bg;
    [].forEach.call(D.querySelectorAll('link[rel=stylesheet]'),function(l){
      var h=l.getAttribute('href')||'';if(/\/nexus(-app)?\.css/.test(h))l.disabled=!cfg.skin;
    });
    try{D.dispatchEvent(new CustomEvent('ps:anim'))}catch(e){}
    var set=D.querySelector('.nx-set');if(!set)return;
    [].forEach.call(set.querySelectorAll('[data-k]'),function(el){
      var k=el.dataset.k;
      if(el.type==='checkbox')el.checked=!!cfg[k];
    });
    [].forEach.call(set.querySelectorAll('[data-bg]'),function(b){b.classList.toggle('on',b.dataset.bg===cfg.bg)});
    set.classList.toggle('nx-dim',!cfg.skin);
  }
  apply();
  addEventListener('storage',function(e){if(!e.key||e.key===KEY){cfg=load();apply()}});

  function build(){
    if(D.querySelector('.nx-bg'))return;
    var bg=D.createElement('div');bg.className='nx-bg';bg.setAttribute('aria-hidden','true');
    var dots='';for(var i=0;i<26;i++){var s=(3+Math.random()*13).toFixed(1);dots+='<i class="nx-dot" style="--x:'+(Math.random()*100).toFixed(1)+'%;--y:'+(8+Math.random()*92).toFixed(1)+'%;--s:'+s+'px;--b:'+(s>10?(Math.random()*3+1).toFixed(1):0)+'px;--dx:'+((Math.random()-.5)*80).toFixed(0)+'px;--t:'+(9+Math.random()*12).toFixed(1)+'s;--d:-'+(Math.random()*20).toFixed(1)+'s"></i>'}
    bg.innerHTML='<i class="nx-blob b1"></i><i class="nx-blob b2"></i><i class="nx-blob b3"></i><div class="nx-grid"></div><i class="nx-beam m1"></i><i class="nx-beam m2"></i>'+dots;
    D.body.insertBefore(bg,D.body.firstChild);
    var pr=D.createElement('div');pr.className='nx-prog';D.body.appendChild(pr);
    var sp=D.createElement('div');sp.className='nx-spot';D.body.appendChild(sp);

    var tick=false;
    function onScroll(){if(tick)return;tick=true;requestAnimationFrame(function(){
      var h=H.scrollHeight-innerHeight;pr.style.transform='scaleX('+(h>0?Math.min(1,scrollY/h):0)+')';tick=false;});}
    addEventListener('scroll',onScroll,{passive:true});onScroll();

    if(!touch){
      addEventListener('pointermove',function(e){if(!cfg.skin||!cfg.spot)return;sp.classList.add('on');sp.style.transform='translate('+e.clientX+'px,'+e.clientY+'px) translate(-50%,-50%)';},{passive:true});
      D.addEventListener('pointerleave',function(){sp.classList.remove('on')});
    }
    var cards='.link-card,.skill,.about-card,.card',tiltable='.link-card,.skill,.about-card';
    D.addEventListener('pointermove',function(e){
      if(!cfg.skin)return;
      var c=e.target.closest&&e.target.closest(cards);if(!c)return;
      var r=c.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
      c.style.setProperty('--mx',x+'px');c.style.setProperty('--my',y+'px');
      if(cfg.tilt&&cfg.motion&&!touch&&e.pointerType==='mouse'&&c.matches(tiltable)){
        var rx=((y/r.height)-.5)*-7,ry=((x/r.width)-.5)*9;
        c.style.transform='perspective(800px) rotateX('+rx+'deg) rotateY('+ry+'deg) translateY(-4px)';
      }
    },{passive:true});
    D.addEventListener('pointerout',function(e){var c=e.target.closest&&e.target.closest(cards);if(c&&!c.contains(e.relatedTarget))c.style.transform='';});
  }

  /* ---- per-page settings block inside the menu Settings panel ---- */
  function sw(k,label,hint){return '<label class="nx-row"><span><b>'+label+'</b><small>'+hint+'</small></span><input type="checkbox" data-k="'+k+'"><i class="nx-sw"></i></label>'}
  function buildSettings(){
    var pop=D.getElementById('psSettingsPop');if(!pop||pop.querySelector('.nx-set'))return !!(pop&&pop.querySelector('.nx-set'));
    var anchor=pop.querySelector('.ps-settings-music');if(!anchor)return false;
    var box=D.createElement('div');box.className='nx-set';
    box.innerHTML='<div class="nx-head"><b>Page look</b><span>'+(NAMES[ROLE]||ROLE)+' only</span></div>'+
      sw('motion','Background animation','Moving glow, stars and grid (off = static, saves battery)')+
      sw('spot','Cursor glow','Light that follows the mouse')+
      sw('tilt','3D card tilt','Cards lean toward the pointer')+
      sw('snow','Falling snow \u2744\uFE0F','Christmas snow and the top stripe')+
      '<div class="nx-lbl">Background</div><div class="nx-seg">'+
      '<button type="button" data-bg="both">Glow + stars</button><button type="button" data-bg="aurora">Glow only</button><button type="button" data-bg="stars">Stars only</button><button type="button" data-bg="plain">Plain</button></div>'+
      '<button type="button" class="nx-reset">Reset this page</button>';
    var div=D.createElement('div');div.className='ps-settings-divider';
    anchor.parentNode.insertBefore(box,anchor);anchor.parentNode.insertBefore(div,anchor);
    box.addEventListener('change',function(e){var k=e.target.dataset&&e.target.dataset.k;if(!k)return;cfg[k]=e.target.checked;save();apply()});
    box.addEventListener('click',function(e){
      var b=e.target.closest('[data-bg]');if(b){cfg.bg=b.dataset.bg;save();apply();return}
      if(e.target.closest('.nx-reset')){cfg=JSON.parse(JSON.stringify(DEF));try{localStorage.removeItem(KEY)}catch(x){}apply()}
    });
    apply();return true;
  }
  function watch(){
    if(buildSettings())return;
    var mo=new MutationObserver(function(){if(buildSettings())mo.disconnect()});
    mo.observe(D.body,{childList:true,subtree:true});setTimeout(function(){mo.disconnect()},15000);
  }

  var BADGE={ofc:'OFC',bot:'BOT',qr:'QR',ai:'AI',api:'API',papers:'PAPERS'};
  var PLUS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  function chrome(){
    var ok=true,b=D.querySelector('.psb-brand b');
    if(b){if(!b.querySelector('.nx-badge')){var s=D.createElement('span');s.className='nx-badge';s.textContent=BADGE[ROLE]||'OFC';b.appendChild(s)}}else ok=false;
    var dock=D.getElementById('psMobileDock');
    if(dock){
      if(!D.getElementById('nxCenter')){
        var slot=D.createElement('span');slot.className='nx-center-slot';
        slot.innerHTML='<button type="button" id="nxCenter" aria-label="Open settings" title="Settings">'+PLUS+'</button>';
        var items=dock.children;
        if(items.length>=2)dock.insertBefore(slot,items[2]||null);else dock.appendChild(slot);
        var btn=slot.firstChild;
        btn.addEventListener('click',function(e){
          e.stopPropagation();
          var real=D.getElementById('psDockSettings');if(real)real.click();
          setTimeout(function(){var pop=D.getElementById('psSettingsPop');btn.classList.toggle('open',!!(pop&&pop.classList.contains('open')))},60);
        });
        D.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('#nxCenter'))return;setTimeout(function(){var pop=D.getElementById('psSettingsPop');btn.classList.toggle('open',!!(pop&&pop.classList.contains('open')))},60)});
      }
    }else ok=false;
    return ok;
  }
  function watchChrome(){
    if(chrome())return;
    var mo=new MutationObserver(function(){if(chrome())mo.disconnect()});
    mo.observe(D.body,{childList:true,subtree:true});setTimeout(function(){mo.disconnect()},15000);
  }
  function init(){build();apply();watch();watchChrome()}
  if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',init);else init();
})();
