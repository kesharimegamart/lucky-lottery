import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js';
import { categories, entryRule } from './round-rules.mjs';

function todayIst() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

function prepare(container) {
  container.querySelector('[name=day]').value = todayIst();
  const slot = container.querySelector('[name=slot]');
  for (let minute = 600; minute <= 1260; minute += 30) {
    const label = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
    slot.add(new Option(label, label.replace(':', '-')));
  }
  const now = new Date(Date.now() + 330 * 60000);
  const next = Math.ceil((now.getUTCHours() * 60 + now.getUTCMinutes() + 5) / 30) * 30;
  slot.selectedIndex = Math.max(0, Math.min(slot.length - 1, (next - 600) / 30));
}

function roundId(form) {
  return form.elements.day.value + '_' + form.elements.slot.value;
}

export function mountClientRounds(app) {
  const form = document.getElementById('clientRoundEntry');
  prepare(form);
  const { category, pick, position, message, confirm } = form.elements;
  const functions = getFunctions(app, 'asia-south1');
  const enter = httpsCallable(functions, 'enterFunRound');
  let requestId;
  let lastSelection;
  const positions = { 1: 'पहला', 2: 'बीच', 3: 'आखिरी', 12: 'पहले दो', 23: 'आखिरी दो', 13: 'पहला और आखिरी', 123: 'पूरा नंबर' };

  for (const option of Object.keys(categories)) {
    category.add(new Option(option[0].toUpperCase() + option.slice(1), option));
  }
  function update() {
    const rule = categories[category.value];
    position.replaceChildren(...(rule.positions || []).map(key => new Option(positions[key], key)));
    position.disabled = pick.disabled = !rule.positions;
    pick.required = Boolean(rule.positions);
    pick.value = '';
    pick.maxLength = rule.positions?.[0].length || 3;
    pick.closest('label').hidden = position.closest('label').hidden = !rule.positions;
    confirm.textContent = 'Confirm · ' + rule.cost + ' Mool Coins';
    message.textContent = 'मैच पर ' + rule.credit.toLocaleString('en-IN') + ' Mool Coins';
  }
  const selected = new URLSearchParams(location.search).get('pick');
  if (Object.hasOwn(categories, selected)) category.value = selected;
  category.onchange = update;
  update();
  form.onsubmit = async event => {
    event.preventDefault();
    const selection = {
      roundId: roundId(form), category: category.value,
      pick: pick.disabled ? '' : pick.value, position: position.disabled ? '' : position.value,
    };
    const key = JSON.stringify(selection);
    confirm.disabled = true;
    try {
      entryRule(selection.category, selection.pick, selection.position);
      if (key !== lastSelection) {
        requestId = crypto.randomUUID();
        lastSelection = key;
      }
      await enter({ ...selection, requestId });
      lastSelection = undefined;
      message.textContent = 'एंट्री कन्फर्म हो गई।';
    } catch (error) {
      message.textContent = error.message;
    } finally {
      confirm.disabled = false;
    }
  };
  return () => httpsCallable(functions, 'recordWalletLogin')().catch(error => {
    console.warn('Could not record wallet login activity', error);
  });
}

export function mountAdminRounds(app) {
  const form = document.getElementById('adminRoundActivity');
  prepare(form);
  const functions = getFunctions(app, 'asia-south1');
  const configure = httpsCallable(functions, 'configureFunRound');
  const activity = httpsCallable(functions, 'getFunRoundActivity');
  const saveSchedule = httpsCallable(functions, 'saveFunRoundSchedule');
  const { message, number, filter } = form.elements;
  const list = form.querySelector('tbody');
  const total = form.querySelector('[data-round-totals]');
  let entries = [];

  function render() {
    const query = filter.value.toLowerCase().trim();
    const visible = entries.filter(entry =>
      [entry.customerId, entry.uid, entry.category, entry.pick, entry.position]
        .some(value => String(value ?? '').toLowerCase().includes(query)));
    list.replaceChildren(...visible.map(entry => {
      const row = document.createElement('tr');
      for (const value of [entry.customerId || entry.uid, entry.category, entry.pick || '—',
        entry.position || '—', entry.cost, entry.status, entry.creditedCoins ?? '—']) {
        const cell = row.insertCell();
        cell.textContent = value;
      }
      return row;
    }));
    const summary = new Map();
    for (const { category, cost } of entries) {
      const group = summary.get(category) || { entries: 0, coins: 0 };
      group.entries++;
      group.coins += cost;
      summary.set(category, group);
    }
    form.querySelector('[data-category-totals]').textContent =
      [...summary].map(([category, group]) => category + ': ' + group.entries + ' / ' + group.coins + ' Coins').join(' · ');
    total.textContent = new Set(entries.map(entry => entry.uid)).size + ' ग्राहक · ' +
      entries.length + ' एंट्री · ' + entries.reduce((sum, entry) => sum + entry.cost, 0) + ' Mool Coins';
  }
  filter.oninput = render;
  form.onsubmit = async event => {
    event.preventDefault();
    const action = event.submitter.value;
    for (const button of form.querySelectorAll('button')) button.disabled = true;
    try {
      if (action === 'schedule') {
        const lines = form.elements.schedule.value.trim().split(/\r?\n/);
        const slots = lines.map(line => {
          const match = line.trim().match(/^(\d{2}:\d{2})\s+(\d{3})$/);
          if (!match) throw new Error('हर लाइन में समय और तीन अंक डालें, जैसे 20:00 008');
          return { time: match[1], number: match[2] };
        });
        const { data } = await saveSchedule({ day: form.elements.day.value, slots });
        form.elements.schedule.value = '';
        message.textContent = data.count + ' स्लॉट लॉक हो गए।';
        return;
      }
      if (action !== 'view') await configure({ roundId: roundId(form), action, number: number.value });
      const { data } = await activity({ roundId: roundId(form) });
      entries = data.entries;
      message.textContent = data.status + (data.locked ? ' · Result locked' : '');
      render();
    } catch (error) {
      message.textContent = error.message;
    } finally {
      for (const button of form.querySelectorAll('button')) button.disabled = false;
    }
  };
}
