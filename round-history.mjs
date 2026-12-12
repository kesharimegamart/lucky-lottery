const titles = {
  principal_add: 'Mool Coins Added', principal_deduct: 'Mool Coins Deducted',
  commission_add: 'Commission Coins Added', commission_deduct: 'Commission Coins Deducted',
  daily_commission: 'Daily Commission', round_entry: 'Round Entry',
  round_win: 'Round Win', round_refund: 'Round Refund',
};
const names = ['पहला','बीच','आखिरी'];
const positions = {'1':names[0],'2':names[1],'3':names[2],'12':'पहले दो','13':'पहला और आखिरी','23':'आखिरी दो'};
const format = value => Number(value).toLocaleString('en-IN');

export function ledgerTransactionTitle(tx) {
  return titles[tx.reason] || titles[tx.type] || 'Transaction';
}

export function ledgerEntryOutcome(entry) {
  if (entry.status === 'won') return 'WIN · +' + format(entry.creditedCoins) + ' Coins';
  if (entry.status === 'lost') return 'LOSS · −' + format(entry.cost) + ' Coins';
  if (entry.status === 'refunded') return 'REFUNDED · +' + format(entry.creditedCoins) + ' Coins';
  return 'PENDING';
}

export function entriesForTransaction(tx, entries) {
  if (tx.entryId) return entries.filter(entry => entry.id === tx.entryId);
  const prefix = 'cart_' + tx.roundId + '_';
  if (tx.reason !== 'round_entry' || !tx.id?.startsWith(prefix)) return [];
  const orderId = tx.id.slice(prefix.length);
  return entries.filter(entry => {
    const id = entry.id || '';
    const lastSeparator = id.lastIndexOf('_');
    return id.slice(0, lastSeparator).endsWith('_' + orderId) && /^\d+$/.test(id.slice(lastSeparator + 1));
  });
}

export function roundLedgerDetails(tx, row, loadEntries) {
  const details = document.createElement('details');
  details.className = 'ledger-details';
  const button = document.createElement('summary');
  button.append(row);
  const content = document.createElement('div');
  content.className = 'ledger-content';
  details.append(button, content);
  let loaded = false;
  details.ontoggle = async () => {
    if (!details.open || loaded) return;
    loaded = true;
    if (!tx.roundId) {
      const account = tx.type?.startsWith('commission') || tx.type === 'daily_commission' ? 'Commission' : 'Mool';
      content.textContent = ledgerTransactionTitle(tx) + ' · ' + account + ' · ' + format(tx.amount) + ' Coins';
      return;
    }
    const [day, slot] = tx.roundId.split('_');
    const heading = document.createElement('strong');
    heading.textContent = day + ' · ' + (slot || '').replace('-', ':') + ' का राउंड';
    const body = document.createElement('div');
    body.textContent = 'एंट्री लोड हो रही है…';
    content.replaceChildren(heading, body);
    try {
      const entries = entriesForTransaction(tx, await loadEntries(tx.roundId));
      body.replaceChildren();
      if (!entries.length) body.textContent = 'इस लेन-देन की अलग एंट्री उपलब्ध नहीं है।';
      for (const entry of entries) {
        const line = document.createElement('p');
        const label = document.createElement('strong');
        const category = entry.category?.[0].toUpperCase() + entry.category?.slice(1);
        label.textContent = category + (entry.pick ? ' · ' + entry.pick : '');
        const info = document.createElement('small');
        const position = entry.pick ? positions[entry.position] : '';
        info.textContent = (position ? position + ' · ' : '') + format(entry.quantity ?? 1) +
          ' एंट्री · ' + format(entry.cost) + ' लगे · ' + ledgerEntryOutcome(entry);
        line.append(label, info);
        body.append(line);
      }
    } catch {
      loaded = false;
      body.textContent = 'हिसाब लोड नहीं हुआ। बॉक्स फिर खोलें।';
    }
  };
  return details;
}
