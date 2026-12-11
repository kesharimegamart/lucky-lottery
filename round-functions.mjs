import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { configureRound, lockRoundSchedule, publishRound } from './round-admin.mjs';
import { placeRoundEntry, roundTimeMs } from './round-wallet.mjs';

initializeApp();
const db = getFirestore();
const adminUid = 'G88cofmUeuMxAU8zXVOeoKyjx8n1';
const options = { region: 'asia-south1', maxInstances: 5 };

function requireUser(request, admin = false) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first');
  if (admin && uid !== adminUid) throw new HttpsError('permission-denied', 'Admin access required');
  return uid;
}

async function execute(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) {
      throw new HttpsError('invalid-argument', error.message);
    }
    if (['Round entries are closed', 'Wallet is inactive or has insufficient Mool Coins',
      'Request ID was already used for another pick', 'The round has ended',
      'The result is already locked', 'Entry time has ended'].includes(error.message)) {
      throw new HttpsError('failed-precondition', error.message);
    }
    console.error(error);
    throw new HttpsError('internal', 'The server could not complete the request');
  }
}

export const enterFunRound = onCall(options, request => {
  const uid = requireUser(request);
  return execute(() => placeRoundEntry(db, { ...request.data, uid }));
});

export const configureFunRound = onCall(options, request => {
  requireUser(request, true);
  return execute(() => configureRound(db, request.data));
});

export const saveFunRoundSchedule = onCall(options, request => {
  requireUser(request, true);
  return execute(() => lockRoundSchedule(db, request.data?.day, request.data?.slots));
});

export const getFunRoundActivity = onCall(options, request => {
  requireUser(request, true);
  return execute(async () => {
    const { roundId } = request.data;
    roundTimeMs(roundId);
    const round = db.collection('coinRounds').doc(roundId);
    const [snapshot, entries] = await Promise.all([
      round.get(), round.collection('customerEntries').orderBy('createdAt', 'desc').get(),
    ]);
    return {
      status: snapshot.get('status') || 'unconfigured',
      locked: Boolean(snapshot.get('lockedResult')),
      entries: entries.docs.map(doc => {
        const { createdAt, ...data } = doc.data();
        return { id: doc.id, ...data, createdAt: createdAt.toMillis() };
      }),
    };
  });
});

export const settleFunRounds = onSchedule({
  region: options.region, schedule: '*/5 * * * *', timeZone: 'Asia/Kolkata',
  maxInstances: 1, timeoutSeconds: 240,
}, async () => {
  const due = await db.collection('coinRounds').where('publishAt', '<=', new Date()).get();
  const outcomes = await Promise.allSettled(
    due.docs.filter(doc => doc.get('status') !== 'complete').map(doc => publishRound(db, doc.id)),
  );
  for (const outcome of outcomes) {
    if (outcome.status === 'rejected') console.error(outcome.reason);
  }
});
