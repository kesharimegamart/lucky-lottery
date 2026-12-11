import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { configureRound } from './round-admin.mjs';
import { placeRoundEntry, roundTimeMs } from './round-wallet.mjs';
import { settleRoundEntry } from './round-settlement.mjs';

const projectId = 'lucky-lottery-1d174';
const db = getFirestore(initializeApp({ projectId, credential: applicationDefault() }));
const uid = 'SmokeTest' + randomUUID().replaceAll('-', '');
const wallet = db.collection('walletClients').doc(uid);
let now = Date.now();
const clock = () => now;
const startDay = 210 + Math.floor(Math.random() * 10000);
const date = new Date(Date.UTC(2090, 0, 1 + startDay % 3000)).toISOString().slice(0, 10);
const roundIds = [date + '_20-00', date + '_20-30'];
const rounds = roundIds.map(id => db.collection('coinRounds').doc(id));
const ownedRounds = [];

try {
  await wallet.create({ principalCoins: 500, commissionCoins: 25, active: true, lastTransactionId: '' });
  for (const [index, roundId] of roundIds.entries()) {
    const publishMs = roundTimeMs(roundId);
    await rounds[index].create({ status: 'open', publishAt: new Date(publishMs) });
    ownedRounds.push(rounds[index]);
    const entry = { uid, roundId, requestId: randomUUID(), category: 'single', position: '3', pick: '7' };
    now = publishMs - 300001;
    const result = await placeRoundEntry(db, entry, clock);
    assert.deepEqual(await placeRoundEntry(db, entry, clock), result);
    now = publishMs - 300000;
    await assert.rejects(placeRoundEntry(db, { ...entry, requestId: randomUUID() }, clock), /closed/);
    if (index === 0) await configureRound(db, { roundId, action: 'lock', number: '007' }, clock);
    now = publishMs;
    const expected = index === 0 ? 'won' : 'refunded';
    assert.equal(await settleRoundEntry(db, roundId, result.entryId, clock), expected);
    assert.equal(await settleRoundEntry(db, roundId, result.entryId, clock), expected);
  }
  const final = await wallet.get();
  assert.equal(final.get('principalCoins'), 1300);
  assert.equal(final.get('commissionCoins'), 25);
  assert.equal((await wallet.collection('transactions').get()).size, 4);
  console.log('PASS: cutoff, one-time debit, one-time win, refund, wallet history, and commission preservation');
} finally {
  for (const round of ownedRounds) await db.recursiveDelete(round);
  await db.recursiveDelete(wallet);
  await db.collection('walletActivity').doc(uid).delete();
  await db.terminate();
}
