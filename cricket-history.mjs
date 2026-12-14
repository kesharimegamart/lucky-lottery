// One wallet row per match, even if hundreds of receipts cross page boundaries.
// Look ahead by one visible row. The cursor never consumes that next row.
export async function walletPage(read,size,previous={},groupRounds=false) {
  const seen=new Set(previous.seen),docs=[];
  let after=previous.after, count=size+1;
  for(;;){
    const batch=await read(after,count);
    for(const doc of batch){
      const e=doc.data();
      const key=e.cricket&&e.matchId?'m:'+e.matchId:groupRounds&&e.roundId?'r:'+e.roundId:null;
      if(!key||!seen.has(key)){
        if(docs.length===size)return {docs,after,seen,more:true};
        if(key)seen.add(key);
        docs.push(doc);
      }
      after=doc;
    }
    if(batch.length<count)return {docs,after,seen,more:false};
    count=Math.min(250,Math.max(40,count*2));
  }
}
const fmt=n=>n.toLocaleString('en-IN');
const signed=n=>(n<0?'−':n>0?'+':'')+fmt(Math.abs(n));
const stamp=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',second:'2-digit'});
function add(parent,tag,text,cls){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  node.textContent=text??'';parent.append(node);return node;
}
function parts(label){
  const match=String(label).match(/^(.*) · ([12])\s*\/\s*(\d+)\s*ov · (.+)$/i);
  return match?{name:match[1],slot:match[2]+'-'+match[3],pick:match[4]}:{name:label,slot:'',pick:'अन्य'};
}
export function summarize(rows){
  const groups=new Map();
  let spent=0,returned=0,adjust=0,count=0;
  for(const row of rows){
    const {slot,pick}=parts(row.cricket);
    const delta=(row.type.endsWith('_deduct')?-1:1)*row.amount;
    const fix=row.reason==='cricket_adjustment';
    const key=JSON.stringify([slot,pick,fix]);
    if(!groups.has(key))groups.set(key,{slot,pick,fix,qty:0,cost:0,credit:0,records:[]});
    const group=groups.get(key);
    if(fix){adjust+=delta;group.credit+=delta}
    else if(delta<0){spent-=delta;group.cost-=delta;count++;group.qty++}
    else{returned+=delta;group.credit+=delta}
    group.records.push({delta,reason:row.reason,time:row.createdAt?.toMillis?.()});
  }
  const items=[...groups.values()].sort((a,b)=>a.slot.localeCompare(b.slot,'en',{numeric:true})||Number(a.fix)-Number(b.fix)||a.pick.localeCompare(b.pick,'en',{numeric:true}));
  return {items,spent,returned,adjust,count,net:returned+adjust-spent};
}
const css=`
:host{display:block;margin:5px 0;min-width:0;font:13px/1.45 system-ui,sans-serif;color:#fff1d8;--dim:#dfc6ac;--line:#a8886059;--wash:#ffffff0c;--accent:#ffdd82;--plus:#87edc1;--minus:#ffb3aa;font-variant-numeric:tabular-nums}
:host([admin]){color:#17354d;--dim:#536779;--line:#d9e3ec;--wash:#f3f7fb;--accent:#144976;--plus:#00715b;--minus:#a93842}
*{box-sizing:border-box;min-width:0;overflow-wrap:anywhere}
details.frame{border:1px solid var(--line);border-radius:8px;overflow:hidden}
summary{cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}
.frame>summary{display:flex;align-items:center;gap:6px;padding:9px;background:var(--wash)}
.frame>summary:before,.entry>summary:before{content:'▸';color:var(--accent)}
details[open]>summary:before{content:'▾'}
strong{display:block;color:var(--accent);font-size:13px}
small{display:block;color:var(--dim);font-size:11px}
.title{flex:1}.side{text-align:right;font-size:12px}
.panel{padding:6px 8px}.head,.entry>summary{display:grid;align-items:center;grid-template-columns:8px 1.1fr .55fr 1fr 1fr;gap:3px;font-size:12px;padding:7px 0;text-align:right}
.head{color:var(--dim);font-size:11px}.head span:nth-child(2),.entry span:nth-child(1){text-align:left}
.entry{border-top:1px solid var(--line)}
.slot{background:var(--wash);padding:5px 7px;margin-top:5px;font-size:12px;font-weight:700}
.receipts{max-height:195px;overflow:auto;background:var(--wash);padding:0 6px}
.line{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 0;font-size:12px}
.plus{color:var(--plus)}.minus{color:var(--minus)}
`;
function ledgerCard(name,subtitle,admin=false){
  const host=document.createElement('div');
  if(admin)host.setAttribute('admin','');
  const root=host.attachShadow({mode:'open'});
  add(root,'style',css);
  const card=add(root,'details',null,'frame'),head=add(card,'summary');
  const title=add(head,'div',null,'title');
  add(title,'strong',name);
  add(title,'small',subtitle);
  const side=add(head,'div','हिसाब देखें','side'),panel=add(card,'div',null,'panel');
  return {host,card,side,panel};
}
export function lotteryLedger(roundId,load){
  const [day,time]=roundId.split('_');
  const date=new Date(day+'T00:00:00+05:30');
  const label=isNaN(+date)?day:date.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});
  const {host,card,side,panel}=ledgerCard('Lottery · '+(time||'').replace('-',':'),label);
  let loaded=false;
  card.ontoggle=async()=>{
    if(!card.open||loaded)return;
    loaded=true;panel.textContent='•••';
    try{
      const rows=await load(roundId);
      if(!rows.length)throw Error();
      const {count,spent,returned,net}=summarize(rows);
      panel.replaceChildren();side.replaceChildren();
      add(side,'strong',signed(net),net<0?'minus':'plus');
      add(side,'small',fmt(count)+' एंट्री');
      const bar=add(panel,'div',null,'line');
      add(bar,'b','लगे '+fmt(spent));add(bar,'b','वापस '+fmt(returned));
      const list=add(panel,'div',null,'receipts');
      for(const r of rows.sort((a,b)=>(b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0))){
        const line=add(list,'div',null,'line');
        const text=add(line,'span',({round_entry:'एंट्री',round_win:'जीत',round_refund:'रिफंड'})[r.reason]||'Coins');
        if(r.details){
          text.style.overflowWrap='anywhere';
          if(!r.details.length){loaded=false;add(text,'small','चयन नहीं मिला · दोबारा खोलें')}
          for(const e of r.details){
            const pos=({'1':'पहला','2':'बीच','3':'आखिरी','12':'पहले दो','13':'पहला व आखिरी','23':'आखिरी दो'})[e.position];
            const status=({won:'जीत +'+fmt(e.creditedCoins??0),lost:'हार',refunded:'रिफंड',pending:'बाकी'})[e.status];
            add(text,'small',[e.category.toUpperCase(),e.pick||'',e.pick&&pos,r.details.length>1?fmt(e.cost)+' Coins':'',status].filter(Boolean).join(' · '));
          }
        }
        const when=r.createdAt?.toMillis?.();
        add(text,'small',when?stamp.format(when):'—');
        const debit=r.type.endsWith('_deduct');
        add(line,'b',signed(debit?-r.amount:r.amount),debit?'minus':'plus');
      }
    }catch{loaded=false;panel.textContent='हिसाब नहीं खुला। दोबारा खोलें।'}
  };
  return host;
}
export function cricketLedger(entry,load,admin=false){
  const [teams,...when]=parts(entry.cricket).name.split('|');
  const {host,card,side,panel}=ledgerCard(teams.trim(),['Cricket',...when.map(v=>v.trim())].join(' · '),admin);
  let loaded=false;
  card.ontoggle=async()=>{
    if(!card.open||loaded)return;
    loaded=true;panel.textContent='हिसाब लोड हो रहा है…';
    try{
      const rows=await load(entry.matchId);
      if(!rows.length)throw Error();
      const {items,count,spent,returned,adjust,net}=summarize(rows);
      panel.replaceChildren();side.replaceChildren();
      add(side,'strong',signed(net),net<0?'minus':'plus');
      add(side,'small',fmt(count)+' एंट्री');
      const bar=add(panel,'div',null,'line');
      add(bar,'b','लगे '+fmt(spent));add(bar,'b','वापस '+fmt(returned));
      if(items.some(g=>g.fix))add(panel,'small','स्कोर सुधार '+signed(adjust));
      add(panel,'small','वॉलेट में कुल बदलाव '+signed(net)+' Coins');
      let last=null;
      for(const g of items){
        if(last!==g.slot){
          last=g.slot;
          const [inning,over]=last.split('-');
          add(panel,'div',last?(inning==='1'?'पहली':'दूसरी')+' पारी · '+over+' ओवर':'अन्य','slot');
          const header=add(panel,'div',null,'head');
          for(const name of ['','चुनाव','संख्या','लगे','वापस'])add(header,'span',name);
        }
        const detail=add(panel,'details',null,'entry'),line=add(detail,'summary');
        for(const field of [g.fix?'सुधार':g.pick,g.fix?'—':fmt(g.qty),g.fix?'—':fmt(g.cost),g.fix?signed(g.credit):fmt(g.credit)])add(line,'span',field);
        detail.ontoggle=()=>{
          if(!detail.open||detail.childElementCount>1)return;
          const list=add(detail,'div',null,'receipts');
          for(const r of g.records.sort((a,b)=>b.time-a.time)){
            const receipt=add(list,'div',null,'line');
            const type={round_entry:'एंट्री',round_win:'जीत',round_refund:'रिफंड',cricket_adjustment:'सुधार · '+g.pick}[r.reason]||'Coins';
            const text=add(receipt,'span',type);add(text,'small',r.time?stamp.format(r.time):'—');
            add(receipt,'b',signed(r.delta),r.delta<0?'minus':'plus');
          }
        };
      }
    }catch{loaded=false;panel.textContent='हिसाब नहीं खुला। दोबारा खोलें।'}
  };
  return host;
}
