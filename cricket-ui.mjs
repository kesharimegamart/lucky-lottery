const slots = ['1-6','1-10','1-15','1-20','2-6','2-10'];
const states = {ready:'Closed',open:'Open',locked:'Locked',settling:'Settling',refunding:'Refunding',cancelled:'Cancelled',result:'Result'};
const markets = {single:'Single Digit',parity:'Odd / Even',double:'Double Digit'};
const prices = {single:990,double:5000,parity:199};
const finished = s=>['result','cancelled'].includes(s);
function title(key) {
  const [innings,overs]=key.split('-');
  return (innings==='1'?'पहली':'दूसरी')+' पारी · '+overs+' ओवर'+(key==='1-20'?' / लंबी':'');
}
function outcome(key,score) {
  const digits=String(score).padStart(2,'0');
  return score+' रन · Single '+digits.slice(-1)+(key==='1-20'?' · Double '+digits.slice(-2):'')+(score%2?' · ODD':' · EVEN');
}
const css = `
:host{display:block;--line:#875a4188;--accent:#ffd764;--base:#301715;--soft:#ffffff0d;--muted:#ebceba;color:#fff5dd;font:15px/1.45 system-ui,sans-serif}
:host([admin]){--base:#fff;--accent:#174b79;--line:#d5e0e9;--soft:#f3f7fa;--muted:#44617b;color:#132c45}
*{box-sizing:border-box;min-width:0}header,.row{display:flex;align-items:center;justify-content:space-between;gap:6px}
header{margin-bottom:10px}h3,p{margin:5px 0;overflow-wrap:anywhere}h3{font-size:19px}small{display:block;color:var(--muted);font-size:12px}
button,input,select{border-radius:9px;padding:8px;border:1px solid var(--line);font:inherit;color:inherit;background:var(--base);min-height:42px;max-width:100%}
input,select{width:100%;font-size:16px}button{cursor:pointer;font-size:14px;font-weight:700;touch-action:manipulation}
button:disabled{opacity:.55}button.primary{background:var(--accent);color:var(--base)}button.warn{color:#fff;background:#963545}
article,section{border:1px solid var(--line);border-radius:12px;margin:9px 0;padding:11px;background:var(--soft)}
article strong{font-size:14px}article span{border-radius:20px;font-size:12px;padding:4px 9px;background:#536377;color:white;font-weight:700}
.open,.result{background:#117250}.locked,.cancelled,.refunding{background:#a43842}
.actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}.actions>*{flex:1 1 70px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}
output{display:block;color:var(--accent);font-weight:600;margin:6px 0;overflow-wrap:anywhere}
details{margin:12px 0}summary{font-weight:bold;cursor:pointer}b{color:var(--accent)}
`;
function el(parent,tag,text,cls) {
  const node=document.createElement(tag);
  if (text!=null) node.textContent=text;
  if (cls) node.className=cls;
  parent.append(node);
  return node;
}
export function mountCricket(host,call,admin,account) {
  const root=host.attachShadow({mode:'open'});
  el(root,'style',css);
  const header=el(root,'header');
  const heading=el(header,'h3',admin?'Cricket · Manual':'');
  const notice=el(root,'output');
  notice.setAttribute('aria-live','polite');
  const content=el(root,'div');
  let amount='100';
  const fmt=n=>n.toLocaleString('en-IN');
  const requests=new Map();
  let game,entries=[],selected='',market='single',value='',busy=false,session=0,active=false,queued=false;
  const scores=new Map();
  function button(parent,label,fn,cls) {
    const b=el(parent,'button',label,cls);
    b.type='button'; b.onclick=()=>{if(!busy) fn()};
    return b;
  }
  const refresh=button(header,admin?'Refresh':'↻',()=>run());
  refresh.setAttribute('aria-label','Refresh');
  if(!admin) refresh.style.cssText='flex:0 0 42px;font-size:20px;padding:0';
  async function run(command,auto=false) {
    if (!active) return;
    if (busy) { if(auto) queued=true; return; }
    const version=++session;
    busy=!auto;

    if (!auto) notice.textContent=command?'सेव हो रहा है…':'लोड हो रहा है…';
    if(command) root.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);
    let success='';
    try {
      if(command) {
        if(command.action==='enter') {
          const {count,uid,...entry}=command;
          const key=['cricket',uid,entry.matchId,entry.slot,entry.market,entry.pick].join(':');
          let saved=0;
          for(let i=0;i<count;i++){
            if(version!==session || account().uid!==uid) return;
            let requestId=requests.get(key);
            try {requestId ||= sessionStorage.getItem(key)} catch {}
            requestId ||= crypto.randomUUID();
            requests.set(key,requestId);
            try {sessionStorage.setItem(key,requestId)} catch {}
            notice.textContent='सेव हो रहा है · '+(i+1)+' / '+count;
            try {
              await call({...entry,requestId});
            } catch(err) {
              if(version!==session) return;
              success=saved+' / '+count+' एंट्री की पुष्टि हुई। '+(err.message||'नेटवर्क की दिक्कत')+' · दोबारा भेजने से पहले हिस्ट्री देखें।';
              break;
            }
            requests.delete(key);
            try {sessionStorage.removeItem(key)} catch {}
            saved++;
          }
          if(version!==session) return;
          if(saved===count) success=saved+' एंट्री सेव हुई · '+fmt(saved*100)+' Coins।';
          value='';amount='100';render();
        } else {
          await call(command);
          if(version!==session) return;
          success='अपडेट सेव हुआ।';
        }
      }
      const {data}=await call({action:'view'});
      if(version!==session) return;
      const changed=JSON.stringify([game,entries])!==JSON.stringify([data.match,data.entries]);
      if(game?.id!==data.match?.id) {selected='';scores.clear();value='';amount='100';market='single'}
      game=data.match; entries=data.entries;
      if(!auto || changed) render();
      if(!auto || notice.dataset.error) notice.textContent=success;
      notice.dataset.error='';
    } catch(error) {
      if(version!==session) return;
      notice.dataset.error='1';
      notice.textContent=success+' '+(error.code==='functions/not-found'?'Cricket सेवा अभी उपलब्ध नहीं है।':error.message)+' · Refresh करें।';
    } finally {
      if(version===session) {
        busy=false;
        if(command) root.querySelectorAll('button,input,select').forEach(b=>b.disabled=false);
        if(queued) {queued=false;run(null,true)}
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{if(active&&!document.hidden) run(null,true)});
  function manage(card,key,state) {
    const controls=el(card,'div',null,'actions');
    const send=(action,extra={})=>run({action,expected:state,slot:key,matchId:game.id,...extra});
    if(state==='ready') button(controls,'Open',()=>send('open'),'primary');
    if(state==='open') button(controls,'Lock',()=>send('lock'),'primary');
    if(state==='locked') {
      const input=el(controls,'input');
      input.inputMode='numeric'; input.placeholder='कुल रन'; input.maxLength=4;
      input.setAttribute('aria-label',title(key)+' कुल रन');
      input.value=scores.get(key)||'';
      input.oninput=()=>scores.set(key,input.value);
      button(controls,'Result',()=>{
        if(!/^\d{1,4}$/.test(input.value)) {notice.textContent='कुल रन अंक में डालें।';input.focus();return}
        const score=Number(input.value);
        if(confirm(game.name+' · '+title(key)+'\n'+outcome(key,score)+'\nरिज़ल्ट पक्का करें? बाद में बदलाव नहीं होगा।')) send('result',{score});
      },'primary');
    }
    if(['ready','open','locked'].includes(state)) button(controls,'Cancel',()=>{
      if(confirm(game.name+' · '+title(key)+'\nस्लॉट Cancel करके सभी एंट्री के पूरे Coins लौटाएँ? यह अंतिम होगा।')) send('cancel');
    },'warn');
    if(['settling','refunding'].includes(state)) button(controls,'हिसाब फिर चलाएँ',()=>send('resume'));
  }
  function entryForm(card,key) {
    const grid=el(card,'div',null,'grid');
    const kind=el(grid,'select');
    kind.setAttribute('aria-label','Category');
    for(const k of Object.keys(markets)) if(k!=='double'||key==='1-20') kind.add(new Option(markets[k],k));
    kind.value=market;
    kind.onchange=()=>{market=kind.value;value='';render()};
    const pick=el(grid,'select');
    pick.setAttribute('aria-label','Pick');
    pick.add(new Option('चुनें',''));
    const choices=market==='parity'?['odd','even']:Array.from({length:market==='single'?10:100},(_,n)=>String(n).padStart(market==='single'?1:2,'0'));
    choices.forEach(k=>pick.add(new Option(k.toUpperCase(),k)));
    pick.value=value;
    pick.onchange=()=>{value=pick.value};
    el(card,'strong','कितने Coins लगाएँ?');
    const quick=el(card,'div',null,'actions');
    const input=el(card,'input');
    input.inputMode='numeric';input.maxLength=16;input.style.marginTop='8px';
    input.setAttribute('aria-label','Coins');input.value=amount;
    const help=el(card,'small','100 के गुणक में भरें');
    const row=el(card,'div',null,'row');
    row.style.margin='10px 0';row.style.flexWrap='wrap';
    const cost=el(row,'strong'),reward=el(row,'b');
    const valid=()=>/^\d+$/.test(amount)&&Number(amount)>0&&Number(amount)%100===0&&Number.isSafeInteger(Number(amount)/100*prices[market]);
    function update(){
      amount=input.value;
      for(const btn of quick.children) {
        const checked=Number(btn.dataset.n)===Number(amount);
        btn.className=checked?'primary':'';
        btn.setAttribute('aria-pressed',String(checked));
      }
      cost.textContent=valid()?fmt(Number(amount))+' कटेंगे':'';
      reward.textContent=valid()?'जीत पर '+fmt(Number(amount)/100*prices[market]):'';
      help.textContent=valid()?fmt(Number(amount)/100)+' एंट्री × 100':'100 के गुणक में भरें';
    }
    for(const n of [100,500,1000]) button(quick,fmt(n),()=>{input.value=String(n);update()}).dataset.n=n;
    input.oninput=update;update();
    button(el(card,'div',null,'actions'),'एंट्री करें',()=>{
      if(!value) {pick.focus();notice.textContent='पहले अपना विकल्प चुनें।';return}
      if(!valid()) {input.focus();return}
      const {uid,balance}=account(),count=Number(amount)/100;
      if(!uid||!Number.isFinite(balance)||balance<Number(amount)){help.textContent='मूल Coins पर्याप्त नहीं हैं।';return}
      if(!confirm(game.name+' · '+title(key)+'\n'+markets[market]+' · '+value.toUpperCase()+'\n'+count+' × 100 = '+fmt(Number(amount))+' Coins · जीत पर '+fmt(count*prices[market])+(count>1?'\nएंट्री एक-एक करके सेव होंगी। स्लॉट लॉक होने पर सिर्फ सेव हुई एंट्री के Coins कटेंगे।':'')+'\nपक्का करें?')) return;
      run({action:'enter',matchId:game.id,slot:key,market,pick:value,count,uid});
    },'primary');
  }
  function render() {
    content.replaceChildren();
    if(!admin) heading.textContent=game?.name || '';
    if(game) {
      if(admin) el(content,'h3',game.name);
      if(admin) el(content,'small','हर 100 पर Single 990 · Odd / Even 199');
      if(admin) el(content,'small','Double 5,000 सिर्फ पहली पारी के 20 ओवर में।');
      if(admin) el(content,'p','हर स्लॉट को बताए गए ओवर पर खुद Lock करें।');
      for(const key of slots) {
        const {state,score}=game.board[key];
        const card=el(content,'article');
        const row=el(card,'div',null,'row');
        el(row,'strong',title(key));
        el(row,'span',states[state],state);
        if(admin && ['ready','open'].includes(state)) el(card,'small',(Number(key.split('-')[1])-2)+' ओवर पर Manual Lock');
        if(score!=null) el(card,'p',outcome(key,score));
        if(state==='cancelled') el(card,'small','रद्द · सभी एंट्री के Coins वापस।');
        if(state==='refunding') el(card,'small','रद्द · Coins वापस हो रहे हैं।');
        if(admin&&!finished(state)) manage(card,key,state);
        if(!admin&&state==='open') {
          if(!selected && slots.filter(k=>game.board[k].state==='open').length===1) selected=key;
          if(selected===key) entryForm(card,key);
          else button(el(card,'div',null,'actions'),'विकल्प चुनें',()=>{selected=key;amount='100';market='single';value='';render()});
        }
      }
    } else el(content,'p','अभी कोई मैच नहीं है।');
    if(admin && (!game||slots.every(k=>finished(game.board[k].state)))) {
      const box=el(content,'section');
      el(box,'h3','नया मैच');
      const input=el(box,'input');
      input.placeholder='टीम A vs टीम B · तारीख'; input.maxLength=60;
      input.setAttribute('aria-label','मैच का नाम');
      button(el(box,'div',null,'actions'),'6 स्लॉट बनाएँ',()=>{
        if(!input.value.trim()) {input.focus();return}
        run({action:'create',matchId:game?.id||null,name:input.value.trim(),requestId:crypto.randomUUID()});
      },'primary');
    }
    if(!admin) {
      el(content,'h3','मेरी क्रिकेट एंट्री');
      el(content,'small','पिछली 50 एंट्री');
      if(!entries.length) el(content,'p','अभी कोई एंट्री नहीं।');
      for(const e of entries) {
        const box=el(content,'article');
        el(box,'strong',e.name+' · '+title(e.slot));
        const state={pending:'Pending',won:'Won +'+e.credited,lost:'Lost',refunded:'Cancelled · Refund +'+e.credited};
        el(box,'p',e.pick.toUpperCase()+' · −100 · '+state[e.status]);
        el(box,'small',new Date(e.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+(e.score==null?'':' · '+e.score+' रन'));
      }
    }
  }
  return show=>{
    if(show==='refresh') {run(null,true);return}
    if(!admin) heading.textContent='';
    session++;active=show;busy=false;queued=false;
    content.replaceChildren();notice.textContent='';game=null;entries=[];scores.clear();selected='';value='';
    if(show) run();
  };
}
