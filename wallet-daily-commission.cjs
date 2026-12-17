'use strict';

const DAY_MS = 86_400_000;
const IST_MS = 19_800_000;
const MONTH_DAY_LCM = 377580n;
const FRACTION_DENOMINATOR = 10000n * MONTH_DAY_LCM;

function istDate(time) {
  return new Date(time + IST_MS).toISOString().slice(0, 10);
}

function midnight(date) {
  const utc = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== date) {
    throw Error('Invalid IST date: ' + date);
  }
  return utc - IST_MS;
}

function wholeCoins(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid coin value');
  return BigInt(value);
}

function rateForDate(schedule, date) {
  let rate = 600;
  for (const change of schedule) {
    if (change.date > date) break;
    rate = change.basisPoints;
  }
  return rate;
}

function dailyCredit(principal, date, carry, basisPoints = 600) {
  const [year, month] = date.split('-').map(Number);
  const days = BigInt(new Date(Date.UTC(year, month, 0)).getUTCDate());
  const units = wholeCoins(principal) * wholeCoins(basisPoints)
    * (MONTH_DAY_LCM / days) + wholeCoins(carry);

  return {
    amount: Number(units / FRACTION_DENOMINATOR),
    carry: Number(units % FRACTION_DENOMINATOR)
  };
}

function commissionEnabledForDate(changes, date, enabled = true) {
  for (const change of changes || []) {
    if (change.date > date) break;
    enabled = change.enabled;
  }
  return enabled;
}

async function settleWallet(db, walletRef, startDate, today, serverTimestamp, schedule = []) {
  const stateRef = walletRef.collection('commissionState').doc('daily');

  for (;;) {
    const advanced = await db.runTransaction(async tx => {
      const wallet = await tx.get(walletRef);
      if (!wallet.exists) return false;

      const state = await tx.get(stateRef);
      const current = state.data();
      if (current && current.startDate !== startDate) {
        throw Error('Commission start date differs from stored state');
      }

      const date = current?.nextDate ?? startDate;
      if (date >= today) return false;

      const cutoff = midnight(date) + DAY_MS;
      const nextDate = istDate(cutoff);
      const preferences = await tx.get(db.collection('walletCommissionPreferences').doc(walletRef.id));
      const carryForward = (current?.carry ?? 0) * (current?.carryVersion === 2 ? 1 : 200);
      const owner=await tx.get(db.collection('walletAgentOwners').doc(walletRef.id));
      const agent=owner.exists?await tx.get(db.collection('walletAgents').doc(owner.get('agentUid'))):null;
      const policy=agent?.get('commissionChanges')||[];
      const effective=policy.some(c=>c.date<=date)?policy:preferences.get('changes');
      const allowed = preferences.get('optInOnly') === true
        ? commissionEnabledForDate(preferences.get('changes'), date, false) && commissionEnabledForDate(policy, date)
        : commissionEnabledForDate(effective, date);
      if (!allowed) {
        tx.set(stateRef, {startDate, nextDate, carry:carryForward, carryVersion:2});
        return true;
      }
      const history = walletRef.collection('transactions');
      const creditRef = history.doc('daily_commission_' + date);

      const existing = await tx.get(creditRef);
      if (existing.exists) {
        throw Error('Commission transaction exists without matching cursor: ' + date);
      }

      // Reverse principal changes made after this IST day ended.
      const changes = await tx.get(history
        .where('createdAt', '>=', new Date(cutoff))
        .select('type', 'amount'));
      let principal = wholeCoins(wallet.get('principalCoins'));

      for (const entry of changes.docs) {
        const type = entry.get('type');
        if (type === 'principal_add') principal -= wholeCoins(entry.get('amount'));
        if (type === 'principal_deduct') principal += wholeCoins(entry.get('amount'));
      }

      const {amount, carry} = dailyCredit(
        Number(principal), date, carryForward, rateForDate(schedule, date)
      );

      if (amount > 0) {
        const newBalance = wholeCoins(wallet.get('commissionCoins')) + BigInt(amount);
        wholeCoins(Number(newBalance));
        tx.update(walletRef, {
          commissionCoins: Number(newBalance),
          lastTransactionId: creditRef.id
        });
        tx.create(creditRef, {
          type: 'daily_commission',
          amount,
          createdAt: serverTimestamp()
        });
      }

      tx.set(stateRef, {startDate, nextDate, carry, carryVersion: 2});
      return true;
    });
    if (!advanced) return;
  }
}

async function main() {
  const startDate = process.env.COMMISSION_START_IST;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate ?? '')) {
    throw Error('Set COMMISSION_START_IST before running.');
  }
  midnight(startDate);

  const {Firestore, FieldPath, FieldValue} = require('@google-cloud/firestore');
  const db = new Firestore({projectId: 'lucky-lottery-1d174'});
  const today = istDate(Date.now());

  // Read the rate schedule once for the whole run.
  const config = await db.collection('settings').doc('walletCommissionRates').get();
  const schedule = config.exists ? config.get('schedule') : [];
  if (!Array.isArray(schedule) || schedule.some((change, index) =>
    !change || !/^\d{4}-\d{2}-\d{2}$/.test(change.date) ||
    !Number.isSafeInteger(change.basisPoints) ||
    change.basisPoints < 0 || change.basisPoints > 10000 ||
    (index > 0 && schedule[index - 1].date >= change.date)
  )) {
    throw Error('Invalid wallet commission rate schedule');
  }
  for (const change of schedule) midnight(change.date);

  const wallets = db.collection('walletClients')
    .orderBy(FieldPath.documentId()).select().limit(100);
  let page = await wallets.get();
  let failed = 0;

  while (!page.empty) {
    for (const wallet of page.docs) {
      try {
        await settleWallet(db, wallet.ref, startDate, today, FieldValue.serverTimestamp, schedule);
      } catch (error) {
        failed++;
        console.error('Wallet settlement failed for %s: %s', wallet.id, error.message);
      }
    }
    page = await wallets.startAfter(page.docs.at(-1)).get();
  }

  if (failed) throw Error(failed + ' wallet(s) failed settlement.');
}

module.exports = {commissionEnabledForDate, rateForDate, dailyCredit, istDate, midnight, settleWallet};

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
