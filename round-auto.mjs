import { randomInt } from 'node:crypto';
import { closestRoundOutcome, roundPhase, summarizeRoundEntries } from './round-rules.mjs';
import { roundTimeMs } from './round-wallet.mjs';

const companyTargets = [90, 60, 40, 20, 0, -90, -60, -40, -20, -10];

export function roundInLockWindow(nowMs) {
  const india = new Date(nowMs + 330 * 60000);
  const minutes = india.getUTCHours() * 60 + india.getUTCMinutes();
  if (minutes < 595 || minutes > 1259 || minutes % 30 < 25) return null;
  const slot = minutes + (30 - minutes % 30);
  const hour = String(Math.floor(slot / 60)).padStart(2, '0');
  const minute = String(slot % 60).padStart(2, '0');
  return india.toISOString().slice(0, 10) + '_' + hour + '-' + minute;
}

export async function manageDailyAutoTarget(db, { day, action, target }) {
  if (typeof day !== 'string') throw new RangeError('Invalid day');
  roundTimeMs(day + '_10-00');
  if (!['get', 'save', 'off'].includes(action)) throw new RangeError('Invalid action');
  const config = db.collection('coinRoundAutoDays').doc(day);
  if (action === 'get') {
    const stored = (await config.get()).data();
    return { target: stored?.enabled ? stored.target : null };
  }
  if (action === 'save' && !companyTargets.includes(target)) throw new RangeError('Invalid percentage');
  if (Date.now() >= roundTimeMs(day + '_21-00')) throw new RangeError('This day has ended');
  await config.set({ enabled: action === 'save', target: action === 'save' ? target : null, updatedAt: new Date() });
  return { target: action === 'save' ? target : null };
}

export async function autoLockUpcomingRound(db, clock = Date.now) {
  const roundId = roundInLockWindow(clock());
  if (!roundId) return null;
  const publishMs = roundTimeMs(roundId);
  const day = db.collection('coinRoundAutoDays').doc(roundId.split('_')[0]);
  const round = db.collection('coinRounds').doc(roundId);
  const result = db.collection('results').doc(roundId);

  return db.runTransaction(async tx => {
    const [currentPlan, currentRound, currentResult] = await tx.getAll(day, round, result);
    const target = currentPlan.get('target');
    if (roundPhase(clock(), publishMs) !== 'entries-closed' || !currentPlan.get('enabled') ||
        !companyTargets.includes(target) || currentRound.get('lockedResult') !== undefined ||
        currentResult.exists) return null;
    const snapshot = await tx.get(round.collection('customerEntries'));
    const summary = summarizeRoundEntries(snapshot.docs.map(doc => doc.data()));
    const estimate = summary.coins
      ? closestRoundOutcome(summary, target, { sameSide: true, chooseTie: count => randomInt(count) === 0 })
      : { number: String(randomInt(1000)).padStart(3, '0') };
    const now = clock();
    if (!estimate || roundPhase(now, publishMs) !== 'entries-closed') return null;
    tx.set(round, {
      status: 'closed', publishAt: new Date(publishMs), lockedResult: estimate.number,
      lockedAt: new Date(now), resultMode: 'auto-target', companyTarget: target,
    }, { merge: true });
    return { roundId, number: estimate.number };
  });
}
