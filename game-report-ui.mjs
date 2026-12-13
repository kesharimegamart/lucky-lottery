const css=`
:host{display:block;min-width:0;font:13px/1.45 system-ui,sans-serif;color:#183852;font-variant-numeric:tabular-nums}
*{box-sizing:border-box;min-width:0;overflow-wrap:anywhere}
details{border-top:1px solid #dae4ed}
summary{cursor:pointer;font-weight:650;padding:10px 0}
.outer{border:1px solid #cddde9;border-radius:10px;background:white;margin:8px 0;padding:0 9px}
.outer>summary{font-size:15px;color:#145180}
.row{display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:4px;align-items:center;text-align:right;padding:9px 2px}
.row>:first-child{text-align:left}
summary.row::-webkit-details-marker{display:none}
summary.row>:first-child:before{content:'▸ ';color:#267395}
details[open]>summary.row>:first-child:before{content:'▾ '}
small{display:block;font-size:11px;color:#50667a;font-weight:450}
.head,.total{background:#eef5fa;font-weight:700;border-radius:6px}
.head{font-size:12px;padding:6px 2px}
.pos{color:#007653}.neg{color:#b22936}
.bar{display:flex;gap:5px;margin:7px 0}
button,input{font:inherit;padding:7px;border-radius:6px;border:1px solid #bfd2df;background:#fff;color:inherit}
input{flex:1}button{cursor:pointer;color:#15567b;font-weight:700}
.clients{padding-left:6px;border-left:2px solid #76b3c9;margin-bottom:6px}
.stats{background:#f7fafc;padding:4px;margin-bottom:6px}
.stats .row{padding:3px 0;font-size:12px}
.note{color:#50667a;font-size:12px;padding:5px 0 8px}
`;
const fmt=n=>n.toLocaleString('en-IN');
const signed=n=>(n>0?'+':n<0?'−':'')+fmt(Math.abs(n));
function add(parent,tag,text,cls){
 const node=document.createElement(tag);node.textContent=text??'';node.className=cls||'';parent.append(node);return node;
}
export function mountReport(host,read,admin,nameFor=()=>null){
 const root=host.attachShadow({mode:'open'});
 add(root,'style',css);
 const box=add(root,'details','','outer');
 add(box,'summary','Cricket / Lottery  +/− हिसाब');
 const tools=add(box,'div','','bar'),search=add(tools,'input'),refresh=add(tools,'button','↻ Refresh');
 search.type='search';search.placeholder=admin?'एजेंट या क्लाइंट खोजें':'क्लाइंट खोजें';search.setAttribute('aria-label',search.placeholder);
 refresh.type='button';
 const panel=add(box,'div');
 let groups,version=0;
 function line(parent,label,a,b,cls='',tag='div'){
   const row=add(parent,tag,'','row '+cls);
   const name=add(row,'div',label);
   for(const n of [a,b])add(row,'div',typeof n==='string'?n:signed(n),n>0?'pos':n<0?'neg':'');
   return name;
 }
 function details(parent,item,team){
   const box=add(parent,'details');
   const name=line(box,item.name||item.code,item.cricket.net,item.lottery.net,'','summary');
   const note=[item.name&&item.code!==item.name?item.code:'',team?item.clients.length+' क्लाइंट':''].filter(Boolean);
   if(note.length)add(name,'small',note.join(' · '));
   const stats=add(box,'div','','stats');
   for(const [k,label] of [['spent','लगे (सेटल)'],['paid','मिले'],['pending','Pending'],['refund','रिफंड']])
     line(stats,label,fmt(item.cricket[k]),fmt(item.lottery[k]));
   if(team){
     const clients=add(box,'div','','clients');
     line(clients,'क्लाइंट','Cricket','Lottery','head');
     for(const c of item.clients)details(clients,c,false);
   }
   return box;
 }
 function render(){
   if(!groups)return;
   panel.replaceChildren();
   const term=search.value.trim().toLowerCase();
   const matches=x=>[x.name,x.code].some(s=>s?.toLowerCase().includes(term));
   const list=[];
   for(const g of groups){
     if(admin&&matches(g)){list.push(g);continue}
     const clients=g.clients.filter(matches);
     if(!admin)list.push(...clients);
     else if(clients.length){
       const filtered={...g,clients};
       for(const game of ['cricket','lottery']){
         filtered[game]={};
         for(const key of Object.keys(g[game]))filtered[game][key]=clients.reduce((s,c)=>s+c[game][key],0);
       }
       list.push(filtered);
     }
   }
   add(panel,'div','अब तक · क्लाइंट का फायदा (+) / नुकसान (−) · Coins','note');
   line(panel,admin?'एजेंट':'क्लाइंट','Cricket','Lottery','head');
   for(const item of list){
     const row=details(panel,item,admin);
     if(term&&admin&&!matches(item))row.open=true;
   }
   if(!list.length)add(panel,'div','कोई रिकॉर्ड नहीं','note');
   else line(panel,term?'चुने हुए कुल':'कुल',...['cricket','lottery'].map(game=>list.reduce((s,g)=>s+g[game].net,0)),'total');
   add(panel,'div','Pending और रिफंड कुल ± में शामिल नहीं हैं।','note');
 }
 async function load(){
   const token=++version;
   groups=null;panel.textContent='हिसाब खुल रहा है…';refresh.disabled=true;
   try{
     const data=await read({action:'gameReport'});
     if(token!==version||!host.isConnected)return;
     groups=data.groups;
     for(const team of groups)for(const c of team.clients)if(!c.name)c.name=nameFor(c.code)||'';
     render();
   }catch(e){
     if(token===version)panel.textContent=e.code==='functions/permission-denied'?'रिपोर्ट की अनुमति नहीं है।':'रिपोर्ट नहीं खुली। Refresh करें।';
   }finally{if(token===version)refresh.disabled=false}
 }
 function reset(){version++;groups=null;search.value='';panel.replaceChildren();refresh.disabled=false}
 box.ontoggle=()=>{if(box.open)load();else reset()};
 search.oninput=render;refresh.onclick=load;
 return {clear(){box.open=false;reset()},refresh(){if(box.open)return load()}};
}
