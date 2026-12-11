export const entryCutoffMs = 5 * 60 * 1000;
export const exactEntryPositions = Object.freeze({ single: '3', double: '23', triple: '123' });

export function validateEntryPosition(category, position) {
  if (Object.hasOwn(exactEntryPositions, category) && exactEntryPositions[category] !== position) {
    throw new RangeError('This category matches the final digits only');
  }
}

export const categories = Object.freeze({
  red: Object.freeze({ cost: 110, credit: 200, range: [1, 500] }),
  green: Object.freeze({ cost: 110, credit: 200, range: [501, 1000] }),
  small: Object.freeze({ cost: 110, credit: 400, range: [1, 250] }),
  medium: Object.freeze({ cost: 110, credit: 400, range: [251, 500] }),
  big: Object.freeze({ cost: 110, credit: 400, range: [501, 750] }),
  bigger: Object.freeze({ cost: 110, credit: 400, range: [751, 1000] }),
  single: Object.freeze({ cost: 100, credit: 900, positions: ['1', '2', '3'] }),
  double: Object.freeze({ cost: 100, credit: 9000, positions: ['12', '23', '13'] }),
  triple: Object.freeze({ cost: 100, credit: 90000, positions: ['123'] }),
});

export function roundPhase(nowMs, publishMs) {
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(publishMs)) {
    throw new TypeError('Round times must be epoch milliseconds');
  }
  if (nowMs >= publishMs) return 'due';
  if (nowMs >= publishMs - entryCutoffMs) return 'entries-closed';
  return 'entries-open';
}

export function entryRule(category, pick = '', position = '') {
  if (!Object.hasOwn(categories, category)) throw new RangeError('Unknown category');
  const { cost, credit, positions } = categories[category];
  if (positions) {
    if (!positions.includes(position) || typeof pick !== 'string' ||
        !/^\d+$/.test(pick) || pick.length !== position.length) {
      throw new RangeError('Invalid number or position');
    }
  } else if (pick !== '' || position !== '') {
    throw new RangeError('Category entry does not take a number or position');
  }
  return { cost, credit };
}

export function roundCredit({ category, pick = '', position = '' }, result) {
  const { credit } = entryRule(category, pick, position);
  if (typeof result !== 'string' || !/^\d{3}$/.test(result)) {
    throw new RangeError('Result must be three digits');
  }
  const { range } = categories[category];
  if (range) {
    const number = Number(result) || 1000;
    return number >= range[0] && number <= range[1] ? credit : 0;
  }
  const matchedDigits = Array.from(position, digit => result[Number(digit) - 1]).join('');
  return matchedDigits === pick ? credit : 0;
}

export function summarizeRoundEntries(entries) {
  const totals = new Map(Object.keys(categories).map(category => [
    category, { category, quantity: 0, coins: 0, credited: 0 },
  ]));
  const exact = new Map();
  const customers = new Set();
  let quantity = 0;
  let coins = 0;
  for (const entry of entries) {
    const { category, pick, position, uid, cost } = entry;
    if (!totals.has(category)) continue;
    const count = entry.quantity ?? 1;
    const credited = entry.creditedCoins ?? 0;
    const subtotal = totals.get(category);
    subtotal.quantity += count;
    subtotal.coins += cost;
    subtotal.credited += credited;
    quantity += count;
    coins += cost;
    customers.add(uid);
    if (categories[category].positions) {
      const key = JSON.stringify([category, position, pick]);
      const group = exact.get(key) || { category, position, pick, quantity: 0, coins: 0, credited: 0 };
      group.quantity += count;
      group.coins += cost;
      group.credited += credited;
      exact.set(key, group);
    }
  }
  return {
    customers: customers.size, quantity, coins, categories: [...totals.values()],
    exact: [...exact.values()].sort((a, b) =>
      Object.keys(categories).indexOf(a.category) - Object.keys(categories).indexOf(b.category) ||
      a.position.localeCompare(b.position) || a.pick.localeCompare(b.pick)),
  };
}
