import {HttpsError} from 'firebase-functions/v2/https';
export async function checkLogin(db,auth){
  if(!auth)return;
  const time=auth.token.auth_time;
  if(!Number.isSafeInteger(time))throw new HttpsError('unauthenticated','Sign in again');
  const ref=db.collection('loginSessions').doc(auth.uid);
  const current=await ref.get();
  if(current.get('time')===time)return;
  await db.runTransaction(async tx=>{
    const previous=(await tx.get(ref)).get('time')||0;
    if(previous>time)throw new HttpsError('unauthenticated','Signed in on another device');
    if(previous<time)tx.set(ref,{time});
  });
}
