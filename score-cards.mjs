export const styles=`
.scoreTile,.scoreTile *{box-sizing:border-box}
.scoreTile{display:block;width:100%;min-width:0;overflow:hidden;border:1.4px solid #e4bc65;border-radius:16px;background:linear-gradient(0deg,#00190edb,transparent 36px),url('./stadium.svg') bottom center/100% 84px no-repeat,linear-gradient(135deg,#07392a,#021e1a 67%);padding:10px 13px;color:#fff9eb;text-decoration:none;text-align:left;font:700 14px/1.35 system-ui;box-shadow:0 4px 12px #16050344}
.scoreTile .scTop,.scoreTile .scFoot,.scoreTile .scBalls,.scoreTile .scRates{display:flex;align-items:center;justify-content:space-between;gap:5px}
.scoreTile .scTop{color:#ffe6aa;font-size:13px;text-align:center;border-bottom:1px solid #fddb825e;padding-bottom:7px}
.scoreTile .scTop em{font:bold 11px system-ui;color:#7ffa9d;white-space:nowrap}
.scoreTile .scTop em.live:before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;background:#55ff71;box-shadow:0 0 8px #4fff58;margin-right:4px}
.scoreTile time{font:600 11px system-ui;font-variant-numeric:tabular-nums;border:1px solid #dcb96d91;border-radius:18px;padding:3px 6px;white-space:nowrap}
.scoreTile .scTeam{display:grid;grid-template-columns:25px minmax(0,1fr) auto 49px;gap:7px;align-items:center;padding:6px 0;overflow-wrap:anywhere}
.scoreTile .scTeam+.scTeam{border-top:1px solid #fff2}
.scoreTile .scTeam i{font:bold 11px/25px system-ui;text-align:center;border-radius:50%;background:#c2ed42;color:#11280d}
.scoreTile .scTeam i.blue{background:#1668d4;color:white}
.scoreTile .scTeam b{font:800 19px system-ui;color:#ffefc7}
.scoreTile .scTeam .batting{color:#baff98}
.scoreTile .scTeam small{font:600 11px system-ui;text-align:right;color:#ebfaef;white-space:nowrap}
.scoreTile .scBalls{border:1px solid #efd18455;background:#0318158c;border-radius:10px;padding:6px 9px;margin:3px auto 7px;font-size:12px;max-width:310px}
.scoreTile .scBalls span{border-radius:50%;background:#086664;color:white;font:700 12px/24px system-ui;width:24px;text-align:center;box-shadow:inset 0 0 0 1px #fff4}
.scoreTile .scNeed{text-align:center;font-size:17px;color:#ffda71}
.scoreTile .scRates{justify-content:center;gap:12px;font-size:12px;color:#fff3d5}
.scoreTile .scFoot{margin-top:32px;font-size:13px;text-shadow:0 1px 4px #000}
.scoreTile .scGo{border-radius:22px;background:linear-gradient(#ffe8a0,#eab440);color:#331b00;padding:5px 14px;text-shadow:none}
.scoreTile .scSchedule{text-align:center;padding:10px 0 0;font-size:15px}
.scTrack{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;gap:10px;align-items:start}
.scTrack>.scoreTile{flex:0 0 100%;scroll-snap-align:start}
.scDots{display:flex;justify-content:center;gap:6px;margin-top:6px}
.scDots span{width:7px;height:7px;border-radius:50%;background:#94663d}
.scDots .on{background:#ffdf73}
@media(prefers-reduced-motion:no-preference){.scoreTile em.live:before{animation:scPulse 1.6s ease-in-out infinite}.scoreTile .scFlash{animation:scPulse .65s reverse}@keyframes scPulse{50%{opacity:.63;filter:brightness(1.6);text-shadow:0 0 10px #54ff45}}}
@media(max-width:365px){.scoreTile{padding:8px;font-size:12px}.scoreTile .scTeam{gap:4px}.scoreTile .scRates{gap:6px;font-size:11px}.scoreTile .scTop{font-size:11px}}
`;
const previous=new Map();
export function tile(m,link){
 const node=document.createElement(link?'a':'div');
 if(link)node.href='./client.html?v=cards3&match='+encodeURIComponent(m.id)+'#cricketView';
 node.className='scoreTile';
 function add(parent,tag,text,cls=''){
  const e=document.createElement(tag);e.textContent=text;e.className=cls;parent.append(e);return e;
 }
 const teams=m.teams.map((t,i)=>{
  const p=/^(\d+\/\d+) \(([\d.]+) ov\)$/.exec(t.score);
  return {...t,i,display:p?.[1]||'—',ov:p?Number(p[2]).toFixed(1)+' OV':''}
 });
 const wait=m.waiting||teams.every(t=>!t.ov);
 const head=add(node,'div','','scTop');
 add(head,'em',m.upcoming?'UPCOMING':wait?'MATCH':'LIVE',!wait&&!m.upcoming?'live':'');
 add(head,'span',m.league||'Cricket');
 if(!m.upcoming)add(head,'time','↻ 00:30');
 const first=teams.find(t=>t.side===1),second=teams.find(t=>t.side===2),bat=second||first;
 const end=/finished|break|stumps|abandon|cancel/i.test(m.status||'');
 if(m.upcoming){
  add(node,'div',teams.map(t=>t.name).join(' vs '),'scSchedule');
  add(node,'div',new Date(m.start).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})+' IST','scNeed');
 }else{
  for(const t of teams.sort((a,b)=>(b.side||0)-(a.side||0))){
   const active=t===bat&&!end;
   const row=add(node,'div','','scTeam');
   const initials=t.name.trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
   add(row,'i',initials,t.i?'blue':'');
   add(row,'span',t.name+(active?' 🏏':''));
   const key=m.id+'-'+t.i;
   const flash=m.id&&previous.has(key)&&previous.get(key)!==t.display;
   add(row,'b',t.display,(active?'batting ':'')+(flash?'scFlash':''));
   if(m.id)previous.set(key,t.display);
   add(row,'small',t.ov);
  }
  if(m.last?.length&&!wait){
   const strip=add(node,'div','Last '+m.last.length,'scBalls');
   for(const x of m.last)add(strip,'span',x).style.background=({W:'#bf2035',4:'#1762d1',6:'#783ac9',0:'#54625c'})[x]||'#086664';
  }
  if(bat&&!wait){
   const balls=Math.floor(bat.overs)*6+Math.round(bat.overs%1*10);
   const left=(m.format==='ODI'?300:120)-balls;
   const stats=[];
   const chase=second&&first&&!m.revised&&['T20','ODI'].includes(m.format);
   const target=chase?first.runs+1:null,need=target-bat.runs;
   if(chase){
    if(!end&&need>0&&left>0&&bat.wickets<10)add(node,'div',left+' गेंदों में '+need+' रन चाहिए','scNeed');
    stats.push('Target '+target);
   }
   if(balls)stats.push('CRR '+(bat.runs*6/balls).toFixed(2));
   if(chase&&need>0&&left>0&&!end&&bat.wickets<10)stats.push('RRR '+(need*6/left).toFixed(2));
   if(stats.length)add(node,'div',stats.join('   ·   '),'scRates');
  }
 }
 const foot=add(node,'div','','scFoot');
 add(foot,'span',m.upcoming?'आगामी मैच':wait?'स्कोर की प्रतीक्षा':end?m.status:second?'दूसरी पारी':first?'पहली पारी':m.status||'');
 if(link)add(foot,'span',m.slotsDone?'रिज़ल्ट देखें  →':'स्लॉट देखें  →','scGo');
 return node;
}
export function fromGame(m){
 const live=m.live,ok=live?.ok&&Date.now()-live.at<75000;
 return {id:m.id,league:m.league,format:m.format,start:m.start,upcoming:m.start>Date.now()&&!m.started,waiting:!ok,status:live?.status,last:ok?live.last:[],revised:live?.revised,
 teams:[m.home,m.away].map((name,i)=>{
 const r=ok&&live.innings.find(r=>r.team===m.teamIds?.[i]);
 return r?{name,side:r.side,runs:r.score,wickets:r.wickets,overs:r.overs,score:r.score+'/'+r.wickets+' ('+r.overs+' ov)'}:{name,score:'—'}
 })};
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
   else draw([],true);
  }catch{draw([],true)}
  finally{busy=false;due=Date.now()+30000}
 }
 document.addEventListener('visibilitychange',tick);
 setInterval(tick,1000);tick();
 return ()=>{due=0;tick()};
}