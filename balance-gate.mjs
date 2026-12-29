import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js';
import {getFirestore,onSnapshot,doc,getDocFromServer} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js';
import {watchLogin} from './session-watch.mjs?v=1';

const firebaseConfig = {
  apiKey: "AIzaSyBrhG_hJeFqtXOro0HI7C9OLdjd2T4ahsY",
  authDomain: "lucky-lottery-1d174.firebaseapp.com",
  projectId: "lucky-lottery-1d174",
  storageBucket: "lucky-lottery-1d174.firebasestorage.app",
  messagingSenderId: "124480241873",
  appId: "1:124480241873:web:4b2592767e7186dc3f05f0",
  measurementId: "G-TN1P1PTKJJ"
};
const app=initializeApp(firebaseConfig,'lucky-lottery-client');
const db=getFirestore(app);
let current;
const mask=document.getElementById('modeMask');
const reveal=()=>document.documentElement.removeAttribute('data-check-mode');
function startFull(){
  mask.remove();
  for(const old of document.querySelectorAll('script[type="text/lucky-pending"]')){
    const script=document.createElement('script');
    for(const {name,value} of old.attributes){
      if(name!=='type' && name!=='data-module')script.setAttribute(name,value);
    }
    if(old.hasAttribute('data-module'))script.type='module';
    script.textContent=old.textContent;
    old.replaceWith(script);
  }
  reveal();
}
function startBalance(){
  document.title='My Account';
  document.body.replaceChildren();
  const panel=document.createElement('div');
  document.body.append(panel);
  const root=panel.attachShadow({mode:'closed'});
  root.innerHTML=`<style>
    :host{all:initial;display:grid;place-items:center;position:fixed;inset:0;overflow:auto;background:#edf4f7;font:16px system-ui;color:#132e43;color-scheme:light}
    main{margin:auto;width:min(88vw,380px);box-sizing:border-box;padding:26px;background:white;border-radius:20px;box-shadow:0 14px 44px #16365318}
    h1{font-size:23px;margin:0 0 20px}label,small{display:block;font-size:14px;color:#465e70}
    input,button{box-sizing:border-box;width:100%;font:inherit;min-height:48px;border:1px solid #b7c9d2;border-radius:10px;padding:10px;margin:6px 0 16px}
    button{background:#006b59;color:white;font-weight:650;border:none;margin-bottom:0;cursor:pointer}
    button:disabled{opacity:.6}p{overflow-wrap:anywhere}strong{display:block;font-size:30px;overflow-wrap:anywhere}
    section{padding:18px;border-radius:14px;background:#e5f7ef;color:#005944;margin:18px 0}
    #error{color:#9a2934;font-size:14px}#error:empty{display:none}
  </style><main><h1>My Account</h1>
    <form hidden><label>Client ID<input name="code" autocomplete="username" maxlength="32" required></label>
    <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
    <button>Login</button></form>
    <article hidden><p id="name"></p><small id="client"></small>
    <section><small>कुल बैलेंस · Fun Coins</small><strong aria-live="polite">…</strong></section></article>
    <p id="error" role="alert"></p><button id="out" hidden>Logout</button></main>`;
  reveal();
  const auth=getAuth(app), el=q=>root.querySelector(q), form=el('form'), out=el('#out');
  watchLogin(auth);
  let stop, pendingId='';
  form.onsubmit=async e=>{
    e.preventDefault();
    const id=form.elements.code.value.trim().toUpperCase();
    const button=form.querySelector('button');
    button.disabled=true;
    el('#error').textContent='';
    try{
      if(!/^[A-Z0-9_-]{3,32}$/.test(id))throw Error();
      const lookup=await getDocFromServer(doc(db,'walletLoginIds',id));
      pendingId=id;
      window.luckyLoginAttempt=true;
      const email=lookup.exists()?lookup.data().email:id.toLowerCase()+'@clients.lucky-lottery.invalid';
      const {user}=await signInWithEmailAndPassword(auth,email,form.elements.password.value);
      try{localStorage.setItem('luckyClientId:'+user.uid,id)}catch{}
      form.reset();
    }catch{
      window.luckyLoginAttempt=false;
      el('#error').textContent='लॉगिन नहीं हुआ। ID, पासवर्ड और इंटरनेट जाँचें।';
    }finally{button.disabled=false;pendingId=''}
  };
  out.onclick=()=>signOut(auth);
  onAuthStateChanged(auth,user=>{
    stop?.();
    form.hidden=!!user;
    out.hidden=!user;
    el('article').hidden=true;
    el('strong').textContent='…';
    el('#error').textContent='';
    if(!user)return;
    let id=pendingId;
    try{id ||= localStorage.getItem('luckyClientId:'+user.uid)}catch{}
    const unavailable=()=>{
      if(auth.currentUser?.uid!==user.uid)return;
      el('article').hidden=true;
      el('#error').textContent='खाता उपलब्ध नहीं है। Admin से संपर्क करें।';
    };
    stop=onSnapshot(doc(db,'walletClients',user.uid),{includeMetadataChanges:true},snap=>{
      if(auth.currentUser?.uid!==user.uid || snap.metadata.fromCache)return;
      const w=snap.data();
      if(!w?.active || !Number.isFinite(w.principalCoins+w.commissionCoins))return unavailable();
      el('#error').textContent='';
      el('#name').textContent=w.name||user.displayName||'';
      el('#client').textContent=id?'Client ID · '+id:'';
      el('strong').textContent=(w.principalCoins+w.commissionCoins).toLocaleString('en-IN');
      el('article').hidden=false;
    },unavailable);
  });
}
onSnapshot(doc(db,'settings','siteMode'),{includeMetadataChanges:true},snap=>{
  if(snap.metadata.fromCache || snap.metadata.hasPendingWrites)return;
  const off=snap.exists() && snap.data().balanceOnly!==false;
  if(current===off)return;
  if(current!==undefined){
    document.documentElement.setAttribute('data-check-mode','');
    location.reload();
    return;
  }
  current=off;
  if(off)startBalance();else startFull();
},()=>{document.documentElement.setAttribute('data-check-mode','');if(!mask.isConnected)document.body.append(mask)});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
