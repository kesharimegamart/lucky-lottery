import {onAuthStateChanged,signOut} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js';
import {getFirestore,doc,onSnapshot,runTransaction} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';

// auth_time stays fixed across ID-token refreshes. Never let a restored
// session replace a newer login, even if its tab was offline.
export function watchLogin(auth){
  const db=getFirestore(auth.app);
  let close,version=0,retry;
  const start=async user=>{
    const ticket=++version;
    close?.();close=null;clearTimeout(retry);
    if(!user)return;
    let fresh=window.luckyLoginAttempt===true;
    window.luckyLoginAttempt=false;
    const current=()=>ticket===version&&auth.currentUser===user;
    const again=()=>{if(current())retry=setTimeout(()=>start(user),15000)};
    try{
      const time=Number((await user.getIdTokenResult()).claims.auth_time);
      if(!current()||!Number.isSafeInteger(time))return;
      // Tabs of one browser share the device label. Use it only to break
      // ties when two sign-ins have the same Firebase auth_time second.
      let device='';
      try{
        const key='ll-install:'+user.uid;
        if(!localStorage.getItem(key))localStorage.setItem(key,crypto.randomUUID());
        device=localStorage.getItem(key);
      }catch{}
      const ref=doc(db,'loginSessions',user.uid);
      const expire=async()=>{
        if(!current())return;
        close?.();close=null;
        await signOut(auth);
      };
      let saving=false,changed=false;
      close=onSnapshot(ref,{includeMetadataChanges:true},async snap=>{
        if(!current()||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
        const latest=snap.data()||{};
        if(latest.time>time)return expire();
        if(saving){changed=true;return}
        if(latest.time===time&&(!device||latest.device===device)){fresh=false;return}
        if(latest.time===time&&latest.device&&!fresh)return expire();
        saving=true;
        try{
          const valid=await runTransaction(db,async tx=>{
            const previous=(await tx.get(ref)).data()||{};
            if(!current()||previous.time>time)return false;
            if(previous.time===time&&previous.device&&device&&previous.device!==device&&!fresh)return false;
            if(previous.time!==time||device&&previous.device!==device)tx.set(ref,device?{time,device}:{time});
            return true;
          });
          fresh=false;
          if(!valid)await expire();
        }catch{again()}finally{
          saving=false;
          if(changed&&current())start(user);
        }
      },again);
    }catch{again()}
  };
  onAuthStateChanged(auth,start);
  window.addEventListener('pageshow',e=>{if(e.persisted)start(auth.currentUser)});
}
