import {doc,onSnapshot,runTransaction} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js';

export function mountMode(auth,db){
  const host=document.getElementById('siteControl');
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>
  :host([hidden]){display:none}:host{display:block;margin:12px 0}
  div{display:flex;align-items:center;justify-content:space-between;gap:8px;background:#edf5f8;border-radius:12px;padding:12px;color:#12344c;font:14px system-ui}
  small{display:block;font-size:13px;margin-top:3px}
  button{border:0;min-width:78px;border-radius:22px;min-height:44px;font:bold 15px system-ui;background:#006b56;color:white;cursor:pointer}
  button[aria-checked=false]{background:#9b3922}button:disabled{opacity:.55}
  </style><div><span><b>Lottery & Cricket</b><small aria-live="polite"></small></span>
  <button role="switch" aria-label="Lottery and cricket" disabled>…</button></div>`;
  const button=root.querySelector('button'), label=root.querySelector('small');
  const ref=doc(db,'settings','siteMode');
  const read=s=>s.exists() && s.data().balanceOnly!==false;
  let off,stop,busy=false;
  function render(){
    button.disabled=busy||off===undefined;
    button.textContent=off===undefined?'…':off?'OFF':'ON';
    button.setAttribute('aria-checked',String(off===false));
    label.textContent=busy?'सेव हो रहा है…':off===undefined?'कनेक्शन जाँचें':off?'सिर्फ वॉलेट':'पूरी साइट';
  }
  onAuthStateChanged(auth,user=>{
    stop?.();off=undefined;render();
    host.hidden=user?.uid!=='G88cofmUeuMxAU8zXVOeoKyjx8n1';
    if(host.hidden)return;
    stop=onSnapshot(ref,{includeMetadataChanges:true},s=>{
      if(s.metadata.hasPendingWrites)return;
      off=s.metadata.fromCache?undefined:read(s);render();
    },()=>{off=undefined;render()});
  });
  button.onclick=async()=>{
    if(button.disabled || !confirm(off?'ON करें? पूरी साइट फिर खुलेगी।':'लॉटरी और क्रिकेट बंद करें? वॉलेट और ट्रांसफर चालू रहेंगे।'))return;
    const before=off;
    busy=true;render();
    try{
      await runTransaction(db,async tx=>{
        if(read(await tx.get(ref))!==before)throw Error('Mode changed');
        tx.set(ref,{balanceOnly:!before});
      });
    }catch{alert('मोड सेव नहीं हुआ। वर्तमान स्थिति जाँचें और फिर कोशिश करें।')}
    finally{busy=false;render()}
  };
}
