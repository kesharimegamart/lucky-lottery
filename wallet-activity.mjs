const inactivityMs = 30 * 24 * 60 * 60 * 1000;

export function countsAsWalletActivity(record) {
  return ['principal_add', 'principal_deduct', 'commission_add', 'commission_deduct'].includes(record.type) &&
    !['round_win', 'round_refund'].includes(record.reason);
}

export async function touchWalletActivity(db, uid, activityMs) {
  if (!Number.isSafeInteger(activityMs) || activityMs <= 0) return;
  const activity = db.collection('walletActivity').doc(uid);
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(activity);
    if (activityMs > (snapshot.get('lastActivityAt')?.toMillis() || 0)) {
      transaction.set(activity, { lastActivityAt: new Date(activityMs) }, { merge: true });
    }
  });
}

export async function closeInactiveWallet(db, uid, nowMs) {
  const activity = db.collection('walletActivity').doc(uid);
  const wallet = db.collection('walletClients').doc(uid);
  return db.runTransaction(async transaction => {
    const [walletSnapshot, activitySnapshot] = await transaction.getAll(wallet, activity);
    if (walletSnapshot.get('active') !== true) return 'inactive';
    const lastActivity = activitySnapshot.get('lastActivityAt')?.toMillis();
    if (!lastActivity) {
      // Give legacy wallets a full window from their first scheduled check.
      transaction.set(activity, { lastActivityAt: new Date(nowMs) }, { merge: true });
      return 'initialized';
    }
    if (nowMs - lastActivity < inactivityMs) return 'active';
    transaction.update(wallet, { active: false });
    return 'closed';
  });
}
