/* PASIYA dark / light. Visitor choice "pasiya_mode" wins; otherwise the admin default from /api/theme. */
(function(){
var D=document,H=D.documentElement,b;
function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
function set(k,v){try{localStorage.setItem(k,v)}catch(e){}}
function apply(){
  var m=get('pasiya_mode')||get('pasiya_def_mode')||'dark';
  H.dataset.theme=m; H.style.colorScheme=m;
  var t=D.querySelector('meta[name=theme-color]'); if(t)t.content=m==='light'?'#f1f5fa':'#070a14';
  if(b){b.textContent=m==='light'?'\u263E':'\u2600';b.setAttribute('aria-label',m==='light'?'Switch to dark theme':'Switch to light theme')}
}
function setDefault(m){if(m==='dark'||m==='light'){set('pasiya_def_mode',m);apply()}}
window.PSMode={setDefault:setDefault};
var st=D.createElement('style');st.textContent=':root[data-theme=light] #psbg{display:none!important}';D.head.appendChild(st);
apply();
fetch('/api/theme',{cache:'no-store'}).then(function(r){return r.json()}).then(function(j){setDefault(j&&j.mode)}).catch(function(){});
addEventListener('storage',apply); addEventListener('pageshow',apply);
D.addEventListener('DOMContentLoaded',function(){
  b=D.createElement('button');b.type='button';b.setAttribute('data-ps-keep','1');
  b.style.cssText='position:fixed;left:14px;bottom:calc(96px + env(safe-area-inset-bottom,0px));z-index:2147483000;width:44px;height:44px;border-radius:50%;border:1px solid var(--a,#12a5c7);background:var(--a,#12a5c7);color:var(--on-a,#fff);font-size:20px;cursor:pointer';
  b.onclick=function(){set('pasiya_mode',H.dataset.theme==='light'?'dark':'light');apply()};
  D.body.appendChild(b);apply();
});
})();
