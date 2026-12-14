export function picker(parent,initial,change){
  const selected=new Set(initial.split(',').filter(Boolean));
  const bar=document.createElement('div'),label=document.createElement('span'),clear=document.createElement('button');
  bar.style.cssText='display:flex;align-items:center;gap:6px;margin:6px 0;font-size:13px';
  label.style.cssText='flex:1;overflow-wrap:anywhere;max-height:55px;overflow:auto';
  label.setAttribute('aria-live','polite');
  clear.type='button';clear.textContent='साफ करें';
  bar.append(label,clear);
  const grid=document.createElement('div');
  grid.style.cssText='display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;max-height:min(26dvh,210px);overflow:auto;padding:2px';
  parent.append(bar,grid);
  const read=()=>Array.from(selected).sort().join(',');
  function paint(){
    label.textContent=selected.size?selected.size+' चुने · '+read().replaceAll(',',', '):'01 से 99 तक नंबर चुनें';
    for(const b of grid.children){
      const yes=selected.has(b.textContent);
      b.setAttribute('aria-pressed',String(yes));
      b.style.background=yes?'#ffd562':'#301617';b.style.color=yes?'#321000':'#fff2da';
    }
  }
  clear.onclick=()=>{selected.clear();paint();change(read())};
  for(let n=1;n<=99;n++){
    const pick=String(n).padStart(2,'0'),b=document.createElement('button');
    b.type='button';b.textContent=pick;
    b.style.cssText='padding:0;min-width:0;min-height:38px;font-size:14px;border-radius:7px;border:1px solid #976942';
    b.onclick=()=>{if(!selected.delete(pick))selected.add(pick);paint();change(read())};
    grid.append(b);
  }
  paint();
  return {read,remove(pick){selected.delete(pick);paint();change(read())}};
}

// Each saved pick has its own wallet receipt. Keep the same ID on an uncertain retry.
const pending=new Map();
export async function sendPicks(uid,entry,call,active,done){
  const picks=entry.pick.split(',');
  let count=0;
  for(const pick of picks){
    const key=['cricket',uid,entry.matchId,entry.slot,'double',pick,entry.cost].join(':');
    let requestId=pending.get(key);
    try{requestId ||= sessionStorage.getItem(key)}catch{}
    requestId ||= crypto.randomUUID();
    pending.set(key,requestId);
    try{sessionStorage.setItem(key,requestId)}catch{}
    if(!active())throw Error('सेशन बदला। History देखें।');
    try{await call({...entry,pick,requestId})}
    catch(e){throw Error(count+'/'+picks.length+' सेव। '+pick+' की पुष्टि नहीं हुई। '+e.message+' History देखें।')}
    pending.delete(key);
    try{sessionStorage.removeItem(key)}catch{}
    if(active())done(pick,++count,picks.length);
  }
}
