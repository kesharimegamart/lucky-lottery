let opened;
export function addFriend(auth,api){
 const user=auth.currentUser;
 if(!user||opened?.open)return;
 const host=document.createElement('div');
 document.body.append(host);
 const root=host.attachShadow({mode:'open'});
 root.innerHTML=`<style>
 *{box-sizing:border-box}dialog{margin:auto auto 0;width:min(100%,440px);max-width:100%;max-height:92dvh;padding:18px 18px calc(22px + env(safe-area-inset-bottom));background:linear-gradient(145deg,#481718,#200e12);border:1px solid #ca9d53;border-radius:22px 22px 0 0;color:#fff3db;font:15px/1.4 system-ui}
 dialog::backdrop{background:#110608aa}header{display:flex;justify-content:space-between;align-items:center;font-size:20px;font-weight:800;color:#ffdf91}
 input,button,a{display:block;width:100%;padding:11px 12px;border:1px solid #c5995f88;border-radius:11px;font:600 16px system-ui;color:inherit;background:#230e10;margin-top:4px}
 button,a{text-align:center;cursor:pointer;background:linear-gradient(#ffebaa,#ffc23b);color:#39200c;font-weight:800;text-decoration:none;margin-top:14px}
 header button{width:42px;margin:0;padding:6px;font-size:23px;background:none;color:#ffdf91;border:0}
 label,small,output{display:block;font-size:13px;color:#f5d9b1;margin-top:12px}output{color:#ffbda9}button:disabled{opacity:.55}
 a{background:#097342;color:white}p{overflow-wrap:anywhere} [hidden]{display:none!important}
 </style><dialog aria-label="Add Friend"><header>＋ Add Friend<button aria-label="बंद करें">×</button></header>
 <form><label>दोस्त का नाम<input required maxlength="40" autocomplete="off"></label>
 <label>Client ID<input required minlength="3" maxlength="32" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="जैसे RAVI25"></label>
 <label>नया पासवर्ड<input required type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="कम से कम 8 अक्षर"></label>
 <label>पासवर्ड फिर से लिखें<input required type="password" autocomplete="new-password" maxlength="128"></label>
 <small>दोस्त की सहमति से ID बनाएँ। अपना पासवर्ड न डालें। नई ID में 0 Coins होंगे।</small>
 <button>Create ID</button></form><output role="status"></output><div hidden><p></p><small>पहली बार लॉगिन के बाद दोस्त से Wallet में पासवर्ड बदलने को कहें।</small><a target="_blank" rel="noopener noreferrer">WhatsApp पर ID भेजें</a><small>सिर्फ़ ID और लिंक शेयर होंगे। पासवर्ड अलग से निजी तौर पर दें।</small></div></dialog>`;
 const get=s=>root.querySelector(s),dialog=opened=get('dialog'),form=get('form'),submit=get('form button'),close=get('header button'),msg=get('output');
 const [name,id,password,repeat]=form.querySelectorAll('input');
 dialog.showModal();
 const unsubscribe=auth.onAuthStateChanged(u=>{if(u!==user)dialog.close()});
 dialog.onclose=()=>{unsubscribe();form.reset();host.remove()};
 dialog.oncancel=e=>{if(submit.disabled)e.preventDefault()};
 close.onclick=()=>dialog.close();
 form.onsubmit=async e=>{
   e.preventDefault();
   if(submit.disabled||auth.currentUser!==user)return;
   const code=id.value.trim().toUpperCase();
   if(!name.value.trim()||!/^[-A-Z0-9_]{3,32}$/.test(code)){msg.textContent='नाम और Client ID जाँचें।';return}
   if(password.value!==repeat.value||password.value.trim().length<8){msg.textContent='दोनों पासवर्ड एक जैसे और कम से कम 8 अक्षर के रखें।';return}
   close.disabled=submit.disabled=true;msg.textContent='ID बन रही है…';
   try{
     const result=await api('clientFriend',{action:'create',name:name.value.trim(),id:code,password:password.value});
     if(!dialog.open||auth.currentUser!==user)return;
     form.reset();form.hidden=true;msg.textContent='';get('div').hidden=false;
     get('p').textContent='✓ Client ID बन गई · '+result.id;
     get('a').href='https://wa.me/?text='+encodeURIComponent('Lucky Lottery · Client ID '+result.id+'\nhttps://goluckylottery.com/client.html');
   }catch(err){msg.textContent=err.code==='functions/failed-precondition'?err.message:'ID बनने की पुष्टि नहीं हुई। Admin से जाँच करें।'}
   finally{close.disabled=submit.disabled=false}
 };
}
