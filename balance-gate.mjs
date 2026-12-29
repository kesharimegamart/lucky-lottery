import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js';
import {getFirestore,onSnapshot,doc} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';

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
function openPage(off){
  const page=document.body.dataset.page;
  const from=new URLSearchParams(location.search).get('walletFrom');
  if(off && page==='index'){
    location.replace('./client.html?walletFrom=home');
    return;
  }
  if(!off && page==='client' && from==='agent'){location.replace('./agent.html');return}
  if(!off && page==='client' && from==='home'){
    location.replace('./index.html');
    return;
  }
  if(off)document.documentElement.setAttribute('data-wallet-only','');
  startFull();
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
  openPage(off);
},()=>{document.documentElement.setAttribute('data-check-mode','');if(!mask.isConnected)document.body.append(mask)});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
