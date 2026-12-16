import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash,randomUUID} from 'node:crypto';
export const day=86400000;
export const digest=value=>createHash('sha256').update(value).digest('hex');
export const monthOf=ms=>new Date(ms+19800000).toISOString().slice(0,7);
export const held=d=>!d||!!(d.disputed||d.dispute||d.onHold||d.hold||d.cleanupHold||d.disputeId||d.pendingAdjustment||d.due||d.pendingRefund);
export function backup(db,tx,rows,now){
  if(!rows.length)return;
  const raw=Buffer.from(JSON.stringify(rows.map(d=>({path:d.ref.path,data:d.data()}))));
  const payload=gzipSync(raw);
  if(payload.length>800000){
    if(rows.length===1)throw Error('Backup too large');
    const mid=Math.floor(rows.length/2);
    backup(db,tx,rows.slice(0,mid),now);backup(db,tx,rows.slice(mid),now);return;
  }
  if(!gunzipSync(payload).equals(raw))throw Error('Backup validation failed');
  tx.create(db.collection('cleanupBackups').doc(monthOf(now)+'_'+randomUUID()),{
    createdAt:now,month:monthOf(now),expiresAt:now+35*day,count:rows.length,sha256:digest(raw),payload
  });
}
