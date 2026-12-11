import { roundPhase } from './round-rules.mjs';
import { roundTimeMs } from './round-wallet.mjs';
import { settleRoundEntry } from './round-settlement.mjs';

export async function configureRound(db, { roundId, action, number }, clock = Date.now) {
  const publishMs = roundTimeMs(roundId);
  const round = db.collection('coinRounds').doc(roundId);
  if (!['open', 'lock'].includes(action)) throw new RangeError('Invalid admin action');
  if (action === 'lock' && (typeof number !== 'string' || !/^\d{3}$/.test(number))) {
    throw new RangeError('Enter a three-digit number');
  }

  return db.runTransaction(async tx => {
    const snapshot = await tx.get(round);
    const now = clock();
    const phase = roundPhase(now, publishMs);
    if (phase === 'due') throw new Error('The round has ended');
    if (snapshot.get('lockedResult') !== undefined) throw new Error('The result is already locked');
    if (action === 'open' && phase !== 'entries-open') throw new Error('Entry time has ended');

    const update = { status: phase === 'entries-open' ? 'open' : 'closed', publishAt: new Date(publishMs) };
    if (action === 'lock') {
      update.lockedResult = number;
      update.lockedAt = new Date(now);
    }
    tx.set(round, update, { merge: true });
    return { roundId, status: update.status, locked: action === 'lock' };
  });
}

export async function publishRound(db, roundId) {
  const publishMs = roundTimeMs(roundId);
  const round = db.collection('coinRounds').doc(roundId);
  const resultDoc = db.collection('results').doc(roundId);
  const [date, slot] = roundId.split('_');
  await db.runTransaction(async tx => {
    const [snapshot, existing] = await tx.getAll(round, resultDoc);
    if (!snapshot.exists || snapshot.get('status') === 'complete') return;
    if (Date.now() < publishMs) throw new Error('The round has not ended');

    const result = snapshot.get('lockedResult');
    const lockedAt = snapshot.get('lockedAt')?.toMillis();
    if (typeof result === 'string' && /^\d{3}$/.test(result) && lockedAt < publishMs) {
      if (existing.exists && existing.get('number') !== result) {
        throw new Error('Published result conflicts with locked result');
      }
      if (!existing.exists) {
        tx.create(resultDoc, {
          date, time: slot.replace('-', ':'), number: result,
          publishAt: new Date(publishMs),
        });
      }
    }
    tx.update(round, { status: 'settling' });
  });

  const snapshot = await round.get();
  if (snapshot.get('status') !== 'settling') return;
  for (;;) {
    const pending = await round.collection('customerEntries').where('status', '==', 'pending').limit(40).get();
    if (pending.empty) break;
    await Promise.all(pending.docs.map(entry => settleRoundEntry(db, roundId, entry.id)));
  }
  await round.update({ status: 'complete' });
}

export async function lockRoundSchedule(db, day, slots) {
  if (typeof day !== 'string' || !Array.isArray(slots) || slots.length < 1 || slots.length > 23) {
    throw new RangeError('Enter between 1 and 23 slots');
  }
  const schedule = slots.map(({ time, number }) => {
    if (typeof time !== 'string' || typeof number !== 'string' || !/^\d{3}$/.test(number)) {
      throw new RangeError('Each slot needs a time and a three-digit number');
    }
    const id = day + '_' + time.replace(':', '-');
    return { id, number, publishMs: roundTimeMs(id), ref: db.collection('coinRounds').doc(id) };
  });
  if (new Set(schedule.map(slot => slot.id)).size !== schedule.length) {
    throw new RangeError('A slot was entered twice');
  }
  return db.runTransaction(async tx => {
    const existing = await tx.getAll(...schedule.map(slot => slot.ref));
    const now = Date.now();
    for (const [index, slot] of schedule.entries()) {
      if (slot.publishMs <= now) throw new Error('The round has ended');
      if (existing[index].get('lockedResult') !== undefined) throw new Error('The result is already locked');
    }
    for (const slot of schedule) {
      tx.set(slot.ref, {
        status: roundPhase(now, slot.publishMs) === 'entries-open' ? 'open' : 'closed',
        publishAt: new Date(slot.publishMs),
        lockedResult: slot.number,
        lockedAt: new Date(now),
      }, { merge: true });
    }
    return { count: schedule.length };
  });
}
