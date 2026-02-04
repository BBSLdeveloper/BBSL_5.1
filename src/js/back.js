// Global back button wiring
(function(){
  function initBack(){
    document.querySelectorAll('.back-btn').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        try{
          if(window.history && window.history.length>1) window.history.back();
          else window.location.href = 'home.html';
        }catch(e){ window.location.href = 'home.html'; }
      });
      // hide if no referrer/history
      try{ if(!(window.history && window.history.length>1)) btn.style.opacity=.45; }catch(e){}
    });
  }
  // Tiny performance diagnostics (enabled with #debug in URL)
  try {
    if ((location && String(location.hash||'').includes('debug'))) {
      setTimeout(() => {
        const t = performance && performance.now ? Math.round(performance.now()) : null;
        const lsSize = (()=>{ try{ let s=0; for(const k in localStorage){ if(!localStorage.hasOwnProperty(k)) continue; const v=localStorage.getItem(k); s += (k.length + (v?v.length:0)); } return Math.round(s/1024); }catch(_){ return null; }})();
        const div = document.createElement('div');
        div.style.cssText = 'position:fixed;right:10px;bottom:10px;background:#111;color:#fff;padding:6px 10px;border-radius:8px;font-size:11px;opacity:.85;z-index:99999;border:1px solid #444';
        div.textContent = `[dbg] ready @ ${t}ms | localStorage ~${lsSize}KB`;
        document.body.appendChild(div);
        setTimeout(()=>{ try{ div.remove(); }catch(_){ } }, 5000);
      }, 0);
    }
  } catch(_) { }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', initBack); else initBack();
})();
