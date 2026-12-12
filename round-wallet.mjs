import { checkEntryAccess } from './agent-wallet.mjs';
import { entryRule, roundPhase, validateEntryPosition } from './round-rules.mjs';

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

    await checkEntryAccess(db, transaction, uid, [category]);
    validateEntryPosition(category, position);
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

// Store all picks from one confirmation or leave the balance untouched.
export async function placeRoundCart(db, { uid, roundId, requestId, picks }, clock = Date.now) {
  if (!/^[A-Za-z0-9]{20,128}$/.test(uid || '') || !/^[a-f0-9-]{36}$/.test(requestId || '') ||
      !Array.isArray(picks) || !picks.length || picks.length > 50) {
    throw new RangeError('Invalid order');
  }
  const publishMs = roundTimeMs(roundId);
  const rows = picks.map(({ category, pick = '', position = '', quantity }) => {
    const { cost } = entryRule(category, pick, position);
    if (!Number.isSafeInteger(quantity) || quantity < 1 ||
        !Number.isSafeInteger(quantity * 90000)) throw new RangeError('Invalid quantity');
    return { category, pick, position, quantity, cost: cost * quantity };
  });
  const total = rows.reduce((sum, row) => sum + row.cost, 0);
  if (!Number.isSafeInteger(total)) throw new RangeError('Invalid order total');

  const wallet = db.collection('walletClients').doc(uid);
  const round = db.collection('coinRounds').doc(roundId);
  const order = round.collection('orders').doc(uid + '_' + requestId);
  const result = db.collection('results').doc(roundId);
  const history = wallet.collection('transactions').doc('cart_' + roundId + '_' + requestId);
  const signature = JSON.stringify(rows);
  return db.runTransaction(async tx => {
    const [current, slot, existing, published] = await tx.getAll(wallet, round, order, result);
    if (existing.exists) {
      if (existing.get('signature') !== signature) throw new Error('Request ID was already used for another pick');
      return { orderId: order.id, cost: existing.get('cost') };
    }
    await checkEntryAccess(db, tx, uid, new Set(rows.map(row => row.category)));
    for (const row of rows) validateEntryPosition(row.category, row.position);
    const now = clock();
    const startMs = Date.parse(roundId.split('_')[0] + 'T00:00:00+05:30');
    if (now < startMs || roundPhase(now, publishMs) !== 'entries-open' || published.exists ||
        (slot.exists && slot.get('status') !== 'open')) {
      throw new Error('Round entries are closed');
    }
    const balance = current.get('principalCoins');
    if (current.get('active') !== true || !Number.isSafeInteger(balance) || balance < total) {
      throw new Error('Wallet is inactive or has insufficient Mool Coins');
    }
    const createdAt = new Date(now);
    if (!slot.exists) tx.create(round, { status: 'open', publishAt: new Date(publishMs) });
    tx.update(wallet, { principalCoins: balance - total, lastTransactionId: history.id });
    tx.create(order, { signature, cost: total, createdAt });
    tx.create(history, { type: 'principal_deduct', amount: total, createdAt, reason: 'round_entry', roundId });
    rows.forEach((row, index) => tx.create(round.collection('customerEntries').doc(order.id + '_' + index), {
      ...row, uid, roundId, createdAt, status: 'pending',
    }));
    return { orderId: order.id, cost: total };
  });
}
