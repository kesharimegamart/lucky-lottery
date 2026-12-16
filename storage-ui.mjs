export function storagePanel(host,invoke,isAdmin){
  const el=(tag,t='')=>{const n=document.createElement(tag);n.textContent=t;host.append(n);return n};
  el('summary','Storage Management · डेटा सफ़ाई').style.cssText='cursor:pointer;font-weight:750;padding:6px 0';
  const line=t=>{const p=el('p',t);p.style.cssText='font-size:13px;line-height:1.6;margin:8px 0;white-space:pre-line;overflow-wrap:anywhere';return p};
  const state=line(''),last=line('');
  line('रात 2 बजे IST · पूरे मैच 3 दिन · लॉटरी रिज़ल्ट 30 दिन · पढ़े नोटिस 7 दिन · सामान्य लॉग 15 दिन · गेम एंट्री और ऑर्डर 30 दिन।');
  line('स्कोरबोर्ड हटने पर स्कोर नहीं बदल सकेंगे। जमा, निकासी, कमीशन और वॉलेट सुरक्षित हैं। विवाद हो तो Auto बंद रखें।');
  const preview=line(''),buttons=[];
  const names={matches:'मैच',results:'रिज़ल्ट',entries:'लॉटरी एंट्री',orders:'ऑर्डर',cricket:'क्रिकेट एंट्री',rounds:'राउंड',notifications:'नोटिस',logs:'लॉग'};
  const counts=c=>Object.entries(c).filter(([,v])=>v).map(([k,v])=>names[k]+' '+v).join(' · ');
  let enabled=false,shown=null,busy=false,ready=false;
  const call=async(action,extra={})=>(await invoke({action,...extra})).data;
  function btn(t,fn){
    const b=el('button',t);b.type='button';b.className='mini';b.style.cssText='margin:3px 5px 3px 0;min-height:40px';
    b.onclick=()=>work(fn);buttons.push(b);return b;
  }
  function sync(){
    for(const b of buttons)b.disabled=busy;
    toggle.textContent=enabled?'Auto बंद करें':'Auto चालू करें';
    toggle.disabled=busy||!ready||(!enabled&&!shown);
    manual.disabled=busy||!shown?.total;
  }
  async function status(){
    const r=await call('status');
    enabled=r.enabled;ready=true;
    state.textContent='Auto Cleanup '+(enabled?'ON':'OFF')+(r.busy?' · सफ़ाई जारी है':'');
    last.textContent=r.last?new Date(r.last.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' · हटे '+r.last.removed+' · '+counts(r.last.counts)+(r.last.complete?'':' · दोबारा जाँचें'):'अभी कोई सफ़ाई नहीं हुई।';
  }
  async function work(fn){
    if(busy||!isAdmin())return;
    busy=true;sync();notice.textContent='कृपया रुकें…';
    try{notice.textContent=(await fn())||''}
    catch(e){shown=null;notice.textContent=e.code==='functions/not-found'?'Firebase अपडेट बाकी है।':e.message}
    finally{busy=false;sync()}
  }
  btn('Preview देखें',async()=>{
    await status();shown=await call('preview');
    preview.textContent='हटने वाले रिकॉर्ड '+shown.total+(shown.more?' · अगली बार और जाँच होगी':'')+'\n'+counts(shown.counts)+'\n'+shown.examples.join(' · ');
  });
  const toggle=btn('',async()=>{
    if(!confirm(enabled?'रोज़ की सफ़ाई बंद करें?':'हर रात 2 बजे नियमों के अनुसार रिकॉर्ड हटेंगे। बैकअप 35 दिन रहेगा। चालू करें?'))return;
    await call('toggle',{enabled:!enabled,hash:shown?.hash||''});
    shown=null;preview.textContent='';await status();
  });
  const manual=btn('अभी साफ़ करें',async()=>{
    if(!confirm(shown.total+' रिकॉर्ड बैकअप बनाकर हटाएँ? वापस लाने के लिए बैकअप की ज़रूरत पड़ेगी।'))return;
    const r=await call('run',{hash:shown.hash});
    shown=null;preview.textContent='';await status();return r.removed+' रिकॉर्ड हटे।';
  });
  line('हर सफ़ाई से पहले बैकअप बनता है। Auto चालू रहने पर 35 दिन पुराने बैकअप हटते हैं। फ़ाइल निजी रखें।');
  const month=el('input');month.type='month';month.value=new Date(Date.now()+19800000).toISOString().slice(0,7);
  month.setAttribute('aria-label','बैकअप का महीना');month.style.maxWidth='175px';
  btn('बैकअप डाउनलोड',async()=>{
    const selected=month.value,parts=[];let cursor=null;
    do{
      const page=await call('backup',{month:selected,cursor});
      for(const item of page.items){
        const bytes=Uint8Array.from(atob(item.gzip),c=>c.charCodeAt(0));
        const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        const buf=await new Response(stream).arrayBuffer();
        const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),b=>b.toString(16).padStart(2,'0')).join('');
        if(sha!==item.sha256)throw Error('बैकअप जाँच असफल हुई।');
        parts.push(new Blob([buf]),'\n');
      }
      cursor=page.cursor;
    }while(cursor);
    if(!parts.length)return 'इस महीने का बैकअप नहीं मिला।';
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(parts,{type:'application/x-ndjson'}));
    a.download='Lucky-backup-'+selected+'.ndjson';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    return 'बैकअप डाउनलोड शुरू हुआ।';
  });
  const notice=line('');notice.setAttribute('role','status');
  host.ontoggle=()=>{if(host.open){shown=null;preview.textContent='';work(status)}};
  sync();
}
