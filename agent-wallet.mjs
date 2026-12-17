import { gameReport } from './game-report.mjs';
import { randomUUID } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { categories } from './round-rules.mjs';

const denied = () => new HttpsError('permission-denied', 'This account cannot perform that action');
const publicAgent = snapshot => {
  const { name, code, active, principalCoins } = snapshot.data();
  return { uid: snapshot.id, name, code, active, principalCoins };
};

export function initialCommission() {
  const now=new Date();
  const date=new Date(now.getTime()+330*60000).toISOString().slice(0,10);
  return {optInOnly:true,enabled:false,changes:[{date,enabled:false}],updatedAt:now};
}
export function commissionStatus(pref,agent) {
  const group=agent?.get('commissionEnabled');
  if(pref.get('optInOnly')===true)return group!==false && pref.get('enabled')===true;
  return group ?? (pref.get('enabled')!==false);
}
export function agentRefs(db) {
  return {
    agents: db.collection('walletAgents'),
    owners: db.collection('walletAgentOwners'),
    wallets: db.collection('walletClients'),
    locks: db.collection('roundEntryConfig').doc('categories'),
  };
}

export async function checkEntryAccess(db, tx, uid, picks) {
  const { owners, agents, locks } = agentRefs(db);
  const [owner, config] = await tx.getAll(owners.doc(uid), locks);
  if (owner.exists && (await tx.get(agents.doc(owner.get('agentUid')))).get('active') !== true) {
    throw new HttpsError('permission-denied', 'Your Agent is locked');
  }
  for (const category of picks) {
    if (config.get(category) === true) {
      throw new HttpsError('failed-precondition', category + ' is locked');
    }
  }
}

function accountId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9]{20,128}$/.test(value)) throw new RangeError('Invalid account');
  return value;
}

export async function manageAgentWallet(db, auth, actor, admin, data) {
  const { agents, owners, wallets } = agentRefs(db);
  const { action } = data;
  if(action==='gameReport')return gameReport(db,actor,admin);
  if (action === 'list') {
    if (!admin) throw denied();
    const docs = (await agents.orderBy('code').get()).docs;
    return {agents:await Promise.all(docs.map(async doc=>{
      const linked=await owners.where('agentUid','==',doc.id).get();
      let enabled=doc.get('commissionEnabled');
      if(typeof enabled!=='boolean'){
        const flags=new Set();
        for(let i=0;i<linked.size;i+=100){
          const prefs=await db.getAll(...linked.docs.slice(i,i+100).map(c=>db.collection('walletCommissionPreferences').doc(c.id)));
          for(const pref of prefs)if(!pref.get('optInOnly'))flags.add(pref.get('enabled')!==false);
        }
        enabled=flags.size>1?null:!flags.has(false);
      }
      return {...publicAgent(doc),clients:linked.size,commissionEnabled:enabled};
    }))};
  }
  if(action==='agentCommission'){
    if(!admin)throw denied();
    if(typeof data.enabled!=='boolean')throw new RangeError('Invalid commission setting');
    const ref=agents.doc(accountId(data.agentUid));
    return db.runTransaction(async tx=>{
      const agent=await tx.get(ref);
      if(!agent.exists)throw denied();
      const date=new Date(Date.now()+330*60000).toISOString().slice(0,10);
      const changes=(agent.get('commissionChanges')||[]).filter(c=>c.date!==date);
      changes.push({date,enabled:data.enabled});
      tx.update(ref,{commissionEnabled:data.enabled,commissionChanges:changes,commissionUpdatedBy:actor,commissionUpdatedAt:new Date()});
      return {enabled:data.enabled,date};
    });
  }

  if (action === 'createAgent' || action === 'createClient') {
    const client = action === 'createClient';
    if (!client && !admin) throw denied();
    const code = typeof data.code === 'string' ? data.code.trim().toUpperCase() : '';
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !name || name.length > 40 ||
        typeof data.password !== 'string' || data.password.length < 8 || data.password.length > 128) {
      throw new RangeError('Enter a name, ID and password of at least 8 characters');
    }
    const actorRef = agents.doc(actor);
    if (client && (await actorRef.get()).get('active') !== true) throw denied();
    const login = db.collection(client ? 'walletLoginIds' : 'walletAgentLoginIds').doc(code);
    if ((await login.get()).exists) throw new RangeError('ID already exists');
    const uid = randomUUID().replaceAll('-', '');
    const email = client ? uid + '@clients.lucky-lottery.invalid' : code.toLowerCase() + '@agents.lucky-lottery.invalid';
    await auth.createUser({ uid, email, password: data.password, displayName: name });
    try {
      await db.runTransaction(async tx => {
        const [current, owner] = await tx.getAll(login, actorRef);
        if (current.exists) throw new RangeError('ID already exists');
        if (client && owner.get('active') !== true) throw denied();
        tx.create(login, { email, uid });
        if (client) {
          tx.create(db.collection('walletCommissionPreferences').doc(uid),initialCommission());
          tx.create(owners.doc(uid), { agentUid: actor, code, name });
          tx.create(wallets.doc(uid), { principalCoins: 0, commissionCoins: 0, active: true, lastTransactionId: '' });
        } else tx.create(agents.doc(uid), { code, name, principalCoins: 0, active: true });
      });
    } catch (error) {
      const saved = await login.get();
      if (saved.get('uid') !== uid) {
        await auth.deleteUser(uid);
        throw error;
      }
    }
    return { uid };
  }

  const agentUid = admin ? accountId(data.agentUid) : actor;
  const agent = agents.doc(agentUid);
  if (action === 'transfer') {
    const clientUid = admin ? null : accountId(data.clientUid);
    const client = clientUid ? wallets.doc(clientUid) : null;
    const amount = data.amount;
    const direction = data.direction;
    if (!Number.isSafeInteger(amount) || amount <= 0 ||
        !['deposit', 'withdraw'].includes(direction) ||
        typeof data.requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(data.requestId)) throw new RangeError('Invalid transfer');
    const history = agent.collection('transactions').doc(data.requestId);
    return db.runTransaction(async tx => {
      const [agentWallet, previous] = await tx.getAll(agent, history);
      if (!agentWallet.exists || (!admin && agentWallet.get('active') !== true)) throw denied();
      const details = { actor, clientUid, amount, direction };
      let clientCode = null;
      if (previous.exists) {
        if (Object.keys(details).some(key => previous.get(key) !== details[key])) throw new RangeError('Request ID already used');
        return { agentBalance: previous.get('agentBalance'), clientBalance: previous.get('clientBalance') };
      }
      let clientBalance = null;
      const signedAmount = direction === 'deposit' ? amount : -amount;
      const agentBalance = agentWallet.get('principalCoins') + (client ? -signedAmount : signedAmount);
      const createdAt = new Date();
      if (client) {
        const [wallet, owner] = await tx.getAll(client, owners.doc(clientUid));
        if (owner.get('agentUid') !== agentUid || !wallet.exists) throw denied();
        clientCode = owner.get('code');
        clientBalance = wallet.get('principalCoins') + signedAmount;
        if (!Number.isSafeInteger(clientBalance) || clientBalance < 0) throw new RangeError('Insufficient Client Mool Coins');
      }
      if (!Number.isSafeInteger(agentBalance) || agentBalance < 0) throw new RangeError('Insufficient Agent Mool Coins');
      tx.update(agent, { principalCoins: agentBalance });
      tx.create(history, { ...details, clientCode, createdAt, agentBalance, clientBalance });
      if (client) {
        const entry = client.collection('transactions').doc('agent_' + history.id);
        tx.create(entry, {
          type: signedAmount > 0 ? 'principal_add' : 'principal_deduct',
          reason: signedAmount > 0 ? 'Agent deposit' : 'Agent withdrawal',
          amount, createdAt, actor, agentUid, principalAfter: clientBalance,
        });
        tx.update(client, { principalCoins: clientBalance, lastTransactionId: entry.id });
      }
      return { agentBalance, clientBalance };
    });
  }

  const snapshot = await agent.get();
  if (!snapshot.exists || (!admin && snapshot.get('active') !== true)) throw denied();
  if (action === 'clients') {
    const linked = await owners.where('agentUid', '==', agentUid).get();
    const refs = linked.docs.map(doc => wallets.doc(doc.id));
    const accounts = refs.length ? await db.getAll(...refs) : [];
    const prefs=admin && refs.length ? await db.getAll(...linked.docs.map(doc=>db.collection('walletCommissionPreferences').doc(doc.id))) : [];
    return { agent: publicAgent(snapshot), clients: linked.docs.map((doc, index) => ({
      uid: doc.id, name: doc.get('name'), code: doc.get('code'), active: accounts[index].get('active') === true,
      ...(admin && prefs[index].get('optInOnly')===true ? {individual:prefs[index].get('enabled')===true,groupOff:snapshot.get('commissionEnabled')===false}:{}),
      principalCoins: accounts[index].get('principalCoins'),
    })) };
  }
  if (action === 'history') {
    let query = agent.collection('transactions');
    if (!admin && data.clientUid) {
      const uid = accountId(data.clientUid);
      if ((await owners.doc(uid).get()).get('agentUid') !== agentUid) throw denied();
      query = wallets.doc(uid).collection('transactions');
    }
    const rows = await query.orderBy('createdAt', 'desc').limit(50).get();
    return { rows: rows.docs.map(doc => {
      const { createdAt, amount, direction, reason, type, roundId, clientCode } = doc.data();
      return { amount, label: reason || type || direction, direction: direction || null,
        roundId: roundId || null, clientCode: clientCode || null, createdAt: createdAt.toMillis() };
    }) };
  }
  if (action === 'lock') {
    if (typeof data.active !== 'boolean') throw new RangeError('Invalid lock status');
    if (admin) {
      await agent.update({ active: data.active, lockUpdatedAt: new Date(), lockUpdatedBy: actor });
      return {};
    }
    const uid = accountId(data.clientUid);
    await db.runTransaction(async tx => {
      const [current, owner] = await tx.getAll(agent, owners.doc(uid));
      if (current.get('active') !== true || owner.get('agentUid') !== agentUid) throw denied();
      tx.update(wallets.doc(uid), { active: data.active });
    });
    return {};
  }
  if (action === 'resetPassword') {
    if (typeof data.password !== 'string' || data.password.length < 8 || data.password.length > 128) {
      throw new RangeError('Enter a password of at least 8 characters');
    }
    const uid = admin ? agentUid : accountId(data.clientUid);
    if (!admin && (await owners.doc(uid).get()).get('agentUid') !== agentUid) throw denied();
    await auth.updateUser(uid, { password: data.password });
    await auth.revokeRefreshTokens(uid);
    return {};
  }
  throw new RangeError('Unknown Agent action');
}

export async function manageCategoryLocks(db, data, admin) {
  const { locks } = agentRefs(db);
  if (data.action === 'set') {
    if (!admin) throw denied();
    if (!Object.hasOwn(categories, data.category) || typeof data.locked !== 'boolean') {
      throw new RangeError('Invalid category lock');
    }
    await locks.set({ [data.category]: data.locked }, { merge: true });
  } else if (data.action !== 'get') throw new RangeError('Invalid action');
  const snapshot = await locks.get();
  return { locked: Object.keys(categories).filter(category => snapshot.get(category) === true) };
}
