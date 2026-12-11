import { roundCredit } from './round-rules.mjs';
import { roundTimeMs } from './round-wallet.mjs';

// Run with the server Firestore client after a round has ended.
export async function settleRoundEntry(db, roundId, entryId, clock = Date.now) {
  if (!/^[A-Za-z0-9_-]{1,165}$/.test(entryId)) throw new RangeError('Invalid entry ID');
  const publishMs = roundTimeMs(roundId);
  const round = db.collection('coinRounds').doc(roundId);
  const entry = round.collection('customerEntries').doc(entryId);

  return db.runTransaction(async tx => {
    const [roundSnapshot, entrySnapshot] = await tx.getAll(round, entry);
    if (!roundSnapshot.exists || !entrySnapshot.exists) throw new Error('Round or entry missing');

    const now = clock();
    if (now < publishMs) throw new Error('Round result is not due');
    const record = entrySnapshot.data();
    if (record.status !== 'pending') return record.status;

    const result = roundSnapshot.get('lockedResult');
    const lockedAt = roundSnapshot.get('lockedAt')?.toMillis();
    const locked = typeof result === 'string' && /^\d{3}$/.test(result) &&
      Number.isSafeInteger(lockedAt) && lockedAt < publishMs;
    const amount = locked ? roundCredit(record, result) * (record.quantity ?? 1) : record.cost;
    const status = locked ? (amount > 0 ? 'won' : 'lost') : 'refunded';
    const createdAt = new Date(now);

    if (amount > 0) {
      const wallet = db.collection('walletClients').doc(record.uid);
      const history = wallet.collection('transactions').doc('settle_' + roundId + '_' + entryId);
      const walletSnapshot = await tx.get(wallet);
      const balance = walletSnapshot.get('principalCoins');
      if (!walletSnapshot.exists || !Number.isSafeInteger(balance) ||
          !Number.isSafeInteger(balance + amount)) throw new Error('Invalid wallet balance');

      tx.update(wallet, { principalCoins: balance + amount, lastTransactionId: history.id });
      tx.create(history, {
        type: 'principal_add', amount, createdAt, roundId, entryId,
        reason: locked ? 'round_win' : 'round_refund',
      });
    }
    tx.update(entry, { status, creditedCoins: amount, settledAt: createdAt });
    return status;
  });
}
