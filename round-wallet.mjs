import { entryRule, roundPhase } from './round-rules.mjs';

export function roundTimeMs(roundId) {
  if (typeof roundId !== 'string' ||
      !/^20\d{2}-\d{2}-\d{2}_(?:(?:1\d|20)-(?:00|30)|21-00)$/.test(roundId)) {
    throw new RangeError('Invalid round ID');
  }
  const [day, time] = roundId.split('_');
  const timeText = time.replace('-', ':');
  const parsed = new Date(day + 'T' + timeText + ':00+05:30');
  const sameLocalDate = Number.isFinite(parsed.getTime()) &&
    new Date(parsed.getTime() + 330 * 60000).toISOString().slice(0, 10) === day;
  if (!sameLocalDate) throw new RangeError('Invalid round date');
  return parsed.getTime();
}

// Call from a trusted server with the UID from a verified Firebase ID token.
export async function placeRoundEntry(db, { uid, roundId, requestId, category, pick = '', position = '' }, clock = Date.now) {
  if (typeof uid !== 'string' || !/^[A-Za-z0-9]{20,128}$/.test(uid) ||
      typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)) {
    throw new RangeError('Invalid identity or request ID');
  }

  const publishMs = roundTimeMs(roundId);
  const { cost } = entryRule(category, pick, position);
  const wallet = db.collection('walletClients').doc(uid);
  const round = db.collection('coinRounds').doc(roundId);
  const entry = round.collection('customerEntries').doc(uid + '_' + requestId);
  const history = wallet.collection('transactions').doc('round_' + roundId + '_' + requestId);

  return db.runTransaction(async transaction => {
    const [walletSnapshot, roundSnapshot, existing] = await transaction.getAll(wallet, round, entry);
    if (existing.exists) {
      const previous = existing.data();
      if (previous.category !== category || previous.pick !== pick || previous.position !== position) {
        throw new Error('Request ID was already used for another pick');
      }
      return { entryId: entry.id, cost: previous.cost };
    }

    const now = clock();
    const startMs = Date.parse(roundId.split('_')[0] + 'T00:00:00+05:30');
    if (now < startMs || roundPhase(now, publishMs) !== 'entries-open' ||
        !roundSnapshot.exists || roundSnapshot.get('status') !== 'open') {
      throw new Error('Round entries are closed');
    }
    const balance = walletSnapshot.get('principalCoins');
    if (!walletSnapshot.exists || walletSnapshot.get('active') !== true ||
        !Number.isSafeInteger(balance) || balance < cost) {
      throw new Error('Wallet is inactive or has insufficient Mool Coins');
    }

    const createdAt = new Date(now);
    transaction.update(wallet, { principalCoins: balance - cost, lastTransactionId: history.id });
    transaction.create(entry, { uid, category, pick, position, roundId, cost, createdAt, status: 'pending' });
    transaction.create(history, {
      type: 'principal_deduct', amount: cost, createdAt,
      reason: 'round_entry', roundId, entryId: entry.id,
    });
    return { entryId: entry.id, cost };
  });
}
