// Transfer IDs are 15 ASCII bytes. Version 1-L, byte mode, mask 0.
export function matrix(id){
 if(!/^LL:[0-9A-F]{12}$/.test(id))throw Error('Invalid transfer ID');
 const bits=[],push=(n,len)=>{for(let i=len-1;i>=0;i--)bits.push(n>>i&1)};
 push(4,4);push(id.length,8);
 for(const x of id)push(x.charCodeAt(0),8);
 push(0,4);push(236,8);push(17,8);
 const mul=(x,y)=>{let r=0;while(y){if(y&1)r^=x;y>>=1;x=(x<<1)^((x&128)?285:0)}return r};
 const ecc=Array(7).fill(0);
 for(let i=0;i<152;i+=8){
  const n=bits.slice(i,i+8).reduce((a,v)=>a*2+v,0)^ecc.shift();
  ecc.push(0);[127,122,154,164,11,68,117].forEach((x,j)=>ecc[j]^=mul(x,n));
 }
 ecc.forEach(v=>push(v,8));
 const grid=Array.from({length:21},()=>Array(21).fill(null));
 for(const [cx,cy] of [[3,3],[17,3],[3,17]])for(let y=0;y<21;y++)for(let x=0;x<21;x++){
  const r=Math.max(Math.abs(cx-x),Math.abs(cy-y));
  if(r<=4)grid[y][x]=+(r!==2&&r!==4);
 }
 for(let i=8;i<=12;i++)grid[6][i]=grid[i][6]=1-i%2;
 const f=i=>0x77c4>>i&1;
 for(let i=0;i<8;i++){
  grid[i<6?i:i+1][8]=grid[8][20-i]=f(i);
 }
 for(let i=8;i<15;i++)grid[8][i===8?7:14-i]=grid[6+i][8]=f(i);
 grid[13][8]=1;
 let k=0,up=true;
 for(let col=20;col>0;col-=2){
  if(col===6)col--;
  for(let j=0;j<21;j++){
   const y=up?20-j:j;
   for(let x=col;x>=col-1;x--)if(grid[y][x]===null)grid[y][x]=bits[k++]^+((x+y)%2===0);
  }
  up=!up;
 }
 return grid;
}

const fmt=n=>n.toLocaleString('en-IN');
function el(p,tag,text='',cls=''){
 const n=document.createElement(tag);n.textContent=text;n.className=cls;p.append(n);return n;
}
function btn(p,label,fn,cls=''){
 const b=el(p,'button',label,cls);b.type='button';b.onclick=fn;return b;
}
function input(p,label,type='text',hint=''){
 const l=el(p,'label',label),n=el(l,'input');n.type=type;n.placeholder=hint;n.autocomplete='off';return n;
}
function numeric(n,len=12){
 n.inputMode='numeric';n.maxLength=len;n.oninput=()=>n.value=n.value.replace(/\D/g,'').slice(0,len);return n;
}
const css=`
*{box-sizing:border-box;min-width:0}dialog{margin:auto auto 0;width:min(100%,460px);max-width:100%;max-height:90dvh;overflow:auto;padding:18px 16px calc(18px + env(safe-area-inset-bottom));border:1px solid #d1a254;border-radius:24px 24px 0 0;background:linear-gradient(145deg,#451619,#200e11);color:#fff2df;font:15px/1.4 system-ui;overscroll-behavior:contain}
dialog::backdrop{background:#10060999}header,.pair{display:flex;align-items:center;gap:9px;justify-content:space-between}
header{padding-bottom:12px;border-bottom:1px solid #ffd88738}h2{margin:0;font-size:19px;color:#ffe3a1}
button,input{font:inherit;font-weight:650;color:inherit;border:1px solid #c09862a8;background:#2c1115;border-radius:11px;min-height:45px;padding:9px 12px;cursor:pointer}
button{touch-action:manipulation}button:disabled{opacity:.58}input{display:block;width:100%;margin-top:5px;font-size:16px;cursor:text}
header button{border:0;background:none;font-size:22px;padding:0;width:38px}
label{display:block;font-size:13px;color:#f5dbb9;margin-top:12px}
main{padding-top:12px;overflow-wrap:anywhere}
main>button{width:100%;margin-top:10px}.pair>*{flex:1}
.primary{background:linear-gradient(#ffeaa5,#ffc141);color:#351506;border-color:#ffdd79;font-weight:800}
small{display:block;color:#ddc1a8;font-size:12px;margin:6px 0}
.box{background:#1f1012;border:1px solid #ffdc822b;border-radius:13px;padding:13px;margin:8px 0}
strong{display:block;font-size:18px;color:#ffe29c}
canvas,video{display:block;margin:12px auto;width:min(100%,230px);border-radius:12px}
.center{text-align:center}.id{letter-spacing:1px;font:700 19px monospace}
output{display:block;color:#ffbb9a;margin-top:8px;overflow-wrap:anywhere}
[hidden]{display:none!important}
`;
let current;
export async function showTransfer(auth,api,start){
 if(current?.open||!auth.currentUser)return;
 const user=auth.currentUser,host=el(document.body,'div'),root=host.attachShadow({mode:'open'});
 el(root,'style',css);
 const d=current=el(root,'dialog');d.setAttribute('aria-label','Coin Transfer');
 const head=el(d,'header'),title=el(head,'h2','Coin Transfer'),close=btn(head,'×',()=>d.close());
 close.setAttribute('aria-label','बंद करें');
 const main=el(d,'main'),msg=el(d,'output');
 let profile,busy=false,stream,seq=0,unsub;
 const key='ll.pending.'+user.uid;
 const valid=()=>d.open&&auth.currentUser===user;
 function stop(){seq++;stream?.getTracks().forEach(t=>t.stop());stream=null}
 d.onclose=()=>{stop();unsub?.();host.remove();window.removeEventListener('pagehide',exit)};
 function exit(){d.close()}
 d.showModal();window.addEventListener('pagehide',exit);
 unsub=auth.onAuthStateChanged(u=>{if(u!==user)exit()});
 function screen(name){stop();title.textContent=name;main.replaceChildren();msg.textContent=''}
 async function work(task){
  if(busy||!valid())return;
  busy=true;stop();msg.textContent='कृपया प्रतीक्षा करें…';
  const controls=[...main.querySelectorAll('button,input')];controls.forEach(b=>b.disabled=true);
  try{await task();if(msg.textContent==='कृपया प्रतीक्षा करें…')msg.textContent=''}
  catch(e){msg.textContent=e.code?.startsWith('auth/')?'पासवर्ड जाँचें और फिर कोशिश करें।':e.code==='functions/not-found'||e.message==='internal'?'Transfer सेवा अभी उपलब्ध नहीं है।':e.message||'दोबारा कोशिश करें।'}
  finally{controls.forEach(b=>b.disabled=false);busy=false}
 }
 async function call(action,data={}){
  if(!valid())throw Error('Session बदल गया।');
  const res=await api('coinTransfer',{action,...data});
  if(!valid())throw Error('Session बदल गया।');
  return res;
 }
 function receive(){
  screen('Receive Coins');
  const box=el(main,'div','','box center');
  if(user.displayName)el(box,"strong",user.displayName);
  const canvas=el(box,'canvas');canvas.width=canvas.height=290;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,290,290);ctx.fillStyle='#180d13';
  matrix(profile.id).forEach((r,y)=>r.forEach((v,x)=>{if(v)ctx.fillRect(40+x*10,40+y*10,10,10)}));
  canvas.style.width='min(100%,174px)';
  canvas.setAttribute('aria-label','Receive QR');
  el(box,'strong',profile.id,'id');
  const share=btn(main,'WhatsApp पर QR भेजें',async()=>{
    if(!valid()||share.disabled)return;
    share.disabled=true;
    try{
      const file=new File([await png],'Lucky-Lottery-QR.png',{type:'image/png'});
      if(!valid())return;
      if(navigator.share&&navigator.canShare?.({files:[file]})){
        msg.textContent='WhatsApp चुनें।';
        await navigator.share({files:[file]});
        msg.textContent='';
      }else download();
    }catch(e){if(e.name==='AbortError')msg.textContent='';else download()}
    finally{share.disabled=false}
  },'whatsapp');
  share.style.cssText='background:#087744;border-color:#42cc89;color:white;font-weight:800';
  const png=new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  function download(){
    if(!valid())return;
    const link=el(main,'a');
    link.download='Lucky-Lottery-QR.png';link.href=canvas.toDataURL();link.click();link.remove();
    msg.textContent='डाउनलोड किया हुआ QR WhatsApp पर भेजें।';
  }
  btn(box,'ID कॉपी करें',async()=>{try{await navigator.clipboard.writeText(profile.id);msg.textContent='ID कॉपी हुई।'}catch{msg.textContent='ID दबाकर कॉपी करें।'}},'copy').style.cssText='min-height:40px;padding:4px 14px;margin-top:6px';
  el(main,'small','Coins पाने के लिए PIN की ज़रूरत नहीं है।','center');
 }
 function pinSetup(){
  screen(profile.hasPin?'Transfer PIN बदलें':'Transfer PIN बनाएँ');
  const password=input(main,'अपना Login पासवर्ड','password');password.autocomplete='current-password';
  const first=numeric(input(main,'नया PIN','password','6 अंक'),6),again=numeric(input(main,'PIN दोबारा डालें','password'),6);
  btn(main,'PIN सेव करें',()=>work(async()=>{
   if(!password.value||!/^\d{6}$/.test(first.value)||first.value!==again.value)throw Error('पासवर्ड और दोनों PIN जाँचें।');
   const {reauthenticateWithCredential,EmailAuthProvider}=await import('https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js');
   if(!valid())return;
   const credential=EmailAuthProvider.credential(user.email,password.value);password.value='';
   await reauthenticateWithCredential(user,credential);
   await user.getIdToken(true);
   await call('pin',{pin:first.value});profile.hasPin=true;send();msg.textContent='PIN सेव हुआ।';
  }),'primary');
  if(profile.hasPin)btn(main,'वापस',send);
 }
 async function scan(id,video){
  stop();const v=seq;
  if(!window.BarcodeDetector||!navigator.mediaDevices?.getUserMedia){msg.textContent='इस ब्राउज़र में स्कैन उपलब्ध नहीं है। ID डालें।';return}
  try{
   const reader=new BarcodeDetector({formats:['qr_code']});
   const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
   if(!valid()||v!==seq){media.getTracks().forEach(t=>t.stop());return}
   stream=media;video.srcObject=media;video.hidden=false;await video.play();
   const until=Date.now()+45000;
   while(valid()&&v===seq&&Date.now()<until){
    const hits=await reader.detect(video);if(v!==seq)return;
    if(hits.length){
     const raw=hits[0].rawValue.trim();
     if(!/^LL:[A-F0-9]{12}$/.test(raw))throw Error();
     id.value=raw;msg.textContent='QR मिला। नाम जाँचें।';break;
    }
    await new Promise(r=>setTimeout(r,180));
   }
  }catch{if(v===seq)msg.textContent='QR नहीं पढ़ पाए। कैमरा अनुमति जाँचें या ID डालें।'}
  finally{if(v===seq){stop();video.hidden=true}}
 }
 function send(){
  if(!profile.hasPin)return pinSetup();
  screen('Send Coins');
  const note=el(main,'div','🔒 Coins केवल Lucky Lottery Wallet में ही ट्रांसफर किए जा सकते हैं।');
  note.style.cssText='font-size:13px;color:#ffe3a1;font-weight:600;line-height:1.5';
  el(note,'small','कृपया भेजने से पहले प्राप्तकर्ता का नाम और ID जाँच लें।').style.fontWeight='400';
  const box=el(main,'div','','box');
  el(box,'strong',fmt(profile.mool+profile.commission)+' Coins');
  el(box,'small','मूल '+fmt(profile.mool)+'  ·  Commission '+fmt(profile.commission));
  if(profile.limit)el(box,'small','आज की बाकी सीमा '+fmt(Math.max(0,profile.limit-profile.used)));
  btn(main,'▣  QR स्कैन करें',()=>{if(stream){stop();video.hidden=true}else scan(id,video)});
  const video=el(main,'video');video.hidden=true;video.playsInline=true;video.muted=true;
  const id=input(main,'Transfer ID या Client ID','text','LL:…');id.maxLength=32;id.spellcheck=false;
  if(window.BarcodeDetector&&window.createImageBitmap){
   const file=el(main,'input');file.type='file';file.accept='image/*';file.hidden=true;
   btn(main,'गैलरी से QR चुनें',()=>file.click());
   file.onchange=()=>work(async()=>{
    video.hidden=true;
    const photo=file.files[0];if(!photo)return;
    if(photo.size>12000000)throw Error('छोटी तस्वीर चुनें।');
    let bitmap;
    try{
     bitmap=await createImageBitmap(photo);
     const hits=await new BarcodeDetector({formats:['qr_code']}).detect(bitmap);
     const raw=hits[0]?.rawValue?.trim();
     if(hits.length!==1||!/^LL:[A-F0-9]{12}$/.test(raw))throw Error();
     id.value=raw;msg.textContent='QR मिला। नाम जाँचें।';
    }catch{throw Error('QR नहीं पढ़ पाए। ID डालें।')}
    finally{bitmap?.close();file.value=''}
   });
  }
  const orig=el(main,'div','','pair');
  const m=numeric(input(orig,'मूल Coins','text','0'),15),c=numeric(input(orig,'Commission','text','0'),15);
  btn(main,'नाम और रकम जाँचें  →',()=>work(async()=>{
   video.hidden=true;
   const mool=Number(m.value),commission=Number(c.value);
   if(!mool&&!commission)throw Error('Coins भरें।');
   if(mool>profile.mool||commission>profile.commission)throw Error('उपलब्ध बैलेंस से ज़्यादा है।');
   const target=await call('lookup',{id:id.value.trim().toUpperCase()});
   confirmSend({...target,mool,commission,requestId:crypto.randomUUID()});
  }),'primary');
  btn(main,'PIN बदलें / भूल गए',pinSetup);
 }
 function success(r){
  localStorage.removeItem(key);screen('ट्रांसफर सफल');
  const box=el(main,'div','','box center');
  el(box,'strong','✓  '+fmt(r.mool+r.commission)+' Coins');
  el(box,'div',r.name+' · '+r.id);el(box,'small','Ref · '+r.requestId);
  btn(main,'हो गया',exit,'primary');
 }
 function confirmSend(r){
  screen('ट्रांसफर की पुष्टि');
  const box=el(main,'div','','box');el(box,'strong',r.name);el(box,'small',r.id);
  el(box,'div','मूल '+fmt(r.mool)+'  ·  Commission '+fmt(r.commission));
  el(box,'strong','कुल '+fmt(r.mool+r.commission)+' Coins');el(box,'small','चार्ज 0 · पुष्टि के बाद वापस नहीं ले सकते');
  const pin=numeric(input(main,'Transfer PIN','password','6 अंक'),6);
  btn(main,'पुष्टि करें और भेजें',()=>work(async()=>{
   if(!/^\d{6}$/.test(pin.value))throw Error('6 अंक डालें।');
   const secret=pin.value;pin.value='';
   const prior=JSON.parse(localStorage.getItem(key)||'null');
   if(prior&&prior.requestId!==r.requestId)throw Error('पुरानी रसीद जाँचने के लिए Send Coins फिर खोलें।');
   localStorage.setItem(key,JSON.stringify(r));
   try{await call('send',{id:r.id,to:r.to,name:r.name,mool:r.mool,commission:r.commission,requestId:r.requestId,pin:secret});success(r)}
   catch(e){
    if(e.code==='functions/failed-precondition'){localStorage.removeItem(key);throw e}
    throw Error('स्थिति जाँचने के लिए Send Coins फिर खोलें। इसी रसीद से दोबारा प्रयास करें।');
   }
  }),'primary');
  btn(main,'वापस',()=>{if(localStorage.getItem(key)){exit();return}send()});
 }
 await work(async()=>{
  profile=await call('profile');
  if(start==='send'){
   const saved=JSON.parse(localStorage.getItem(key)||'null');
   if(saved){
    const status=await call('status',{requestId:saved.requestId});
    if(status.done)return success(saved);
    confirmSend(saved);msg.textContent='पिछला ट्रांसफर अधूरा है।';
    btn(main,'स्थिति दोबारा जाँचें',()=>work(async()=>{
     const result=await call('status',{requestId:saved.requestId});
     if(result.done)return success(saved);
     if(confirm('अधूरा प्रयास रद्द करें?')){if((await call('discard',{requestId:saved.requestId})).done)return success(saved);localStorage.removeItem(key);send()}
    }));
    return;
   }
  }
  if(!profile.enabled)throw Error('Admin ने ट्रांसफर बंद किया है।');
  start==='receive'?receive():send();
 });
}

export function transferAdmin(host,auth,api,isAdmin){
 const root=host.attachShadow({mode:'open'});
 el(root,'style',`
 *{box-sizing:border-box;min-width:0}details{border:1px solid #cfdede;background:white;border-radius:12px;padding:12px;color:#153348;font:14px system-ui;margin-top:10px}
 summary{cursor:pointer;font-weight:750}button,input{border-radius:8px;padding:10px;border:1px solid #bdcfd8;color:inherit;background:white;font:inherit;max-width:100%}
 button{cursor:pointer;font-weight:700}button:disabled{opacity:.5}.primary{color:white;background:#155483}label{display:block;margin:10px 0}input:not([type=checkbox]){width:100%;margin-top:4px}
 .row{padding:9px 0;border-top:1px solid #dfebef;overflow-wrap:anywhere}small{color:#4d6776;display:block;margin-top:4px}output{display:block;color:#9c3634;margin:8px 0}h4{margin:18px 0 8px}
 `);
 const wrap=el(root,'details');el(wrap,'summary','⇄  Coin Transfers');
 const area=el(wrap,'div'),msg=el(wrap,'output');
 let version=0;
 function run(task){
  const v=version;
  return async()=>{
   if(v!==version||!isAdmin())return;
   msg.textContent='लोड हो रहा है…';
   const all=area.querySelectorAll('button,input');all.forEach(e=>e.disabled=true);
   try{await task();if(v===version&&msg.textContent==='लोड हो रहा है…')msg.textContent=''}
   catch(e){if(v===version)msg.textContent=e.message}
   finally{all.forEach(e=>e.disabled=false)}
  };
 }
 function clear(){version++;area.replaceChildren();msg.textContent=''}
 auth.onAuthStateChanged(()=>{wrap.open=false;clear()});
 wrap.ontoggle=()=>{
  clear();if(!wrap.open||!isAdmin())return;
  const v=version;
  async function call(action,data={}){
   const {data:r}=await api({action,...data});
   if(v!==version||!isAdmin())throw Error('बंद');return r;
  }
  run(async()=>{
   const s=await call('settings');
   const label=el(area,'label'),on=el(label,'input');on.type='checkbox';on.checked=s.enabled;
   label.append(' सभी Clients के लिए ट्रांसफर चालू');
   const limit=numeric(input(area,'प्रति Client रोज़ाना सीमा · 0 = असीमित','text','0'),15);
   limit.value=s.limit;
   btn(area,'सेव करें',run(async()=>{
    if(!limit.value)throw Error('सीमा भरें।');
    await call('save',{enabled:on.checked,limit:Number(limit.value)});msg.textContent='सेव हुआ।';
   }),'primary');
   const id=input(area,'Client ID या Transfer ID'),result=el(area,'div');
   id.oninput=()=>result.replaceChildren();
   function show(row,code){
    result.replaceChildren();el(result,'strong',row.name+' · '+(row.blocked?'बंद':'चालू'));
    btn(result,row.blocked?'Transfer खोलें':'Transfer रोकें',run(async()=>{
     if(confirm(row.name+' के लिए भेजना और पाना '+(row.blocked?'चालू':'बंद')+' करें?'))
      show(await call('block',{id:code,to:row.to,blocked:!row.blocked}),code);
    }));
   }
   btn(area,'Client जाँचें',run(async()=>{
    const code=id.value.trim().toUpperCase();show(await call('inspect',{id:code}),code);
   }));
   el(area,'h4','Transfer History · IST');
   const list=el(area,'div');let cursor;
   async function load(reset){
    const page=await call('history',reset?{}:{cursor});
    if(reset)list.replaceChildren();
    cursor=page.cursor;more.hidden=!cursor;
    if(!page.rows.length&&!cursor)el(list,'small','कोई ट्रांसफर नहीं।');
    for(const t of page.rows){
     const line=el(list,'div','','row');
     el(line,'strong',(t.senderName||t.fromId)+' → '+t.name+' · '+fmt(t.mool+t.commission));
     el(line,'small',t.fromId+' → '+t.toId);
     el(line,'small','मूल '+fmt(t.mool)+' · Commission '+fmt(t.commission));
     el(line,'small',new Date(t.createdAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}));
     el(line,'small','Ref · '+t.requestId);
    }
   }
   const more=btn(area,'और देखें',run(()=>load(false)));more.hidden=true;
   btn(area,'↻ Refresh',run(()=>load(true)));
   await load(true);
  })();
 };
}
