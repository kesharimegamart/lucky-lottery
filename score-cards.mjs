export const styles=`
.scoreTile{box-sizing:border-box;display:block;border:1px solid #ddb76b;border-radius:15px;background:radial-gradient(ellipse at 50% 160%,#49762f 0%,transparent 58%),linear-gradient(130deg,#083a2b,#05251f 70%);padding:11px 13px;color:#fff8e6;text-decoration:none;text-align:left;font:700 15px/1.35 system-ui;box-shadow:0 3px 10px #12000038}
.scoreTile+.scoreTile{margin-top:9px}
.scoreTile.soon{background:linear-gradient(115deg,#422126,#281319)}
.scoreTile .scLine{display:flex;align-items:center;justify-content:space-between;gap:9px;padding:4px 0;overflow-wrap:anywhere}
.scoreTile .scLine:first-child{font-size:12px;color:#ffdf97;padding:0 0 7px;border-bottom:1px solid #ffe7b32b;margin-bottom:4px}
.scoreTile .scLine strong{color:#ffe4a2;white-space:nowrap;font:800 16px/1.2 system-ui}
.scoreTile .scLine em{font-style:normal;white-space:nowrap;color:#8ef6ad}
.scoreTile.soon em{color:#ffe4a2}
.scoreTile time{font-variant-numeric:tabular-nums;white-space:nowrap;color:#fff7df}
.scoreTile .scGo{font-size:13px;text-align:center;color:#ffde88;border-top:1px solid #ffe7b32b;margin-top:6px;padding-top:7px}
a.scoreTile:active{filter:brightness(1.18)}
`;
export function tile(m,link){
 const node=document.createElement(link?'a':'div');
 if(link)node.href='./client.html?v=cards1&match='+encodeURIComponent(m.id)+'#cricketView';
 node.className='scoreTile'+(m.upcoming?' soon':'');
 function add(parent,tag,text,cls=''){
  const el=document.createElement(tag);el.textContent=text;el.className=cls;parent.append(el);return el;
 }
 const head=add(node,'div','','scLine');
 add(head,'em',m.upcoming?'Upcoming':'● LIVE');
 add(head,'span',m.league||'Cricket');
 if(!m.upcoming)add(head,'time','↻ 00:30');
 if(m.upcoming){
  add(node,'div',m.teams.map(t=>t.name).join(' vs '),'scLine');
  add(node,'div',new Date(m.start).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})+' IST','scLine');
 }else for(const t of m.teams){
  const row=add(node,'div','','scLine');add(row,'span',t.name);add(row,'strong',t.score||'—');
 }
 if(link)add(node,'div','स्लॉट देखें  →','scGo');
 return node;
}
export function watchScores(host,read,draw,enabled=()=>true){
 let due=0,busy=false;
 async function tick(){
  if(document.hidden||!enabled()){due=0;return}
  const left=Math.max(0,Math.ceil((due-Date.now())/1000));
  for(const clock of host.querySelectorAll('.scoreTile time'))clock.textContent='↻ 00:'+String(left).padStart(2,'0');
  if(left||busy)return;
  busy=true;
  try{
   const {data}=await read();
   if(data.ok&&enabled())draw(data.matches);
   else draw([]);
  }catch{draw([])}
  finally{busy=false;due=Date.now()+30000}
 }
 document.addEventListener('visibilitychange',tick);
 setInterval(tick,1000);tick();
 return ()=>{due=0;tick()};
}