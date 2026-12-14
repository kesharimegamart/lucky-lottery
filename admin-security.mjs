import {multiFactor,TotpMultiFactorGenerator as TOTP,getMultiFactorResolver,
  verifyBeforeUpdateEmail,sendEmailVerification,reload,onAuthStateChanged}
  from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js';

function add(parent,tag,text=''){
  const n=document.createElement(tag);
  n.textContent=text;parent.append(n);return n;
}
function panel(title){
  const host=add(document.body,'div');
  const root=host.attachShadow({mode:'open'});
  add(root,'style',`
    *{box-sizing:border-box}dialog{font:15px/1.5 system-ui;color:#16324a;background:white;border:0;border-radius:16px;padding:18px;width:min(92vw,370px);overflow-wrap:anywhere;max-height:90dvh}
    dialog::backdrop{background:#0b2035aa}
    h2{font-size:18px;margin:0 0 8px}
    button,input{display:block;width:100%;padding:11px;margin-top:10px;border-radius:9px;font:inherit;border:1px solid #bacbd5}
    button{font-weight:650;background:#006f65;color:white;cursor:pointer;border:none}
    button:last-child{background:#eaf2f5;color:#16324a}button:disabled{opacity:.55}
    code{display:block;padding:8px;background:#edf5f7;user-select:all}
    output{display:block;margin-top:8px;color:#922b24}
  `);
  const d=add(root,'dialog');d.setAttribute('aria-label',title);
  add(d,'h2',title);
  const body=add(d,'div'),msg=add(d,'output'),close=add(d,'button','बंद करें');
  msg.setAttribute('aria-live','polite');
  close.onclick=()=>d.close();
  d.onclose=()=>host.remove();
  d.oncancel=e=>{if(close.disabled)e.preventDefault()};
  d.showModal();
  function action(label,fn){
    const b=add(body,'button',label);
    b.onclick=async()=>{
      msg.textContent='';
      const buttons=[...d.querySelectorAll('button')];
      buttons.forEach(n=>n.disabled=true);
      try{await fn()}catch(e){
        msg.textContent=({
          'auth/requires-recent-login':'Logout करके दोबारा लॉगिन करें।',
          'auth/invalid-verification-code':'कोड सही नहीं है। नया कोड डालें।',
          'auth/invalid-otp':'कोड सही नहीं है। नया कोड डालें।',
          'auth/too-many-requests':'कुछ देर बाद फिर कोशिश करें।',
          'auth/operation-not-allowed':'पहले Firebase में यह सुविधा चालू करें।',
          'auth/email-already-in-use':'यह ईमेल दूसरे खाते से जुड़ा है।'
        })[e.code]||'पूरा नहीं हुआ। फिर कोशिश करें।';
      }finally{buttons.forEach(n=>n.disabled=false)}
    };
  }
  function code(label,submit){
    const field=add(body,'input');
    field.inputMode='numeric';field.autocomplete='one-time-code';field.maxLength=6;
    field.placeholder='6 अंकों का कोड';field.setAttribute('aria-label',field.placeholder);
    action(label,async()=>{
      const v=field.value.trim();field.value='';
      if(!/^\d{6}$/.test(v)){msg.textContent='6 अंक डालें।';return}
      await submit(v);
    });
    field.onkeydown=e=>{if(e.key==='Enter')field.nextElementSibling.click()};
    field.focus();
  }
  return {body,d,msg,action,code};
}

export function challenge(auth,error){
  const resolver=getMultiFactorResolver(auth,error);
  const hint=resolver.hints.find(h=>h.factorId===TOTP.FACTOR_ID);
  if(!hint)throw Error('Authenticator उपलब्ध नहीं है।');
  const {body,d,code}=panel('Admin Login');
  add(body,'p','Authenticator ऐप का कोड डालें।');
  code('Login करें',async value=>{
    window.luckyLoginAttempt=true;
    await resolver.resolveSignIn(TOTP.assertionForSignIn(hint.uid,value));
    d.close();
  });
}

export function settings(auth,uid){
  const user=auth.currentUser;
  if(!user||user.uid!==uid)return;
  const {body,d,action,code,msg}=panel('Admin सुरक्षा');
  const off=onAuthStateChanged(auth,u=>{if(u!==user)d.close()});
  d.addEventListener('close',off,{once:true});
  function done(text){body.replaceChildren();add(body,'p',text)}
  add(body,'div',user.email);
  action('Admin ईमेल बदलें',()=>{
    done('नए ईमेल पर मिले लिंक से पुष्टि करें। इससे इसी Admin का लॉगिन बदलेगा।');
    const field=add(body,'input');field.type='email';field.required=true;field.placeholder='नया ईमेल';
    action('पुष्टि लिंक भेजें',async()=>{
      if(!field.reportValidity())return;
      const address=field.value.trim();
      await verifyBeforeUpdateEmail(user,address);
      done(address+' का इनबॉक्स देखें। पुष्टि के बाद नए ईमेल से लॉगिन करें।');
    });
  });
  if(multiFactor(user).enrolledFactors.some(f=>f.factorId===TOTP.FACTOR_ID)){
    add(body,'p','Authenticator 2FA चालू है।');return;
  }
  action('Authenticator 2FA सेट करें',async()=>{
    await reload(user);
    if(!user.emailVerified){
      done('पहले मौजूदा Admin ईमेल की पुष्टि करें।');
      action('पुष्टि लिंक भेजें',async()=>{await sendEmailVerification(user);done('इनबॉक्स देखें। पुष्टि के बाद दोबारा लॉगिन करें।')});
      return;
    }
    const secret=await TOTP.generateSecret(await multiFactor(user).getSession());
    if(!d.open||auth.currentUser!==user)return;
    done('Authenticator ऐप में Lucky Lottery के लिए यह सेटअप कुंजी डालें। इसे किसी से साझा न करें।');
    add(body,'code',secret.secretKey);
    code('2FA चालू करें',async value=>{
      await multiFactor(user).enroll(TOTP.assertionForEnrollment(secret,value),'Lucky Lottery');
      done('Authenticator 2FA चालू है।');
    });
  });
}
