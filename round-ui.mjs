import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js';
import { categories, entryRule, entryCutoffMs } from './round-rules.mjs';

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
  const { day, slot, pick, position, quantity, message, openSlot, addPick, confirm } = form.elements;
  const panel = form.querySelector('[data-slot-panel]');
  const editor = form.querySelector('[data-pick-editor]');
  const cards = form.querySelector('[data-picks]');
  const list = form.querySelector('[data-cart]');
  const heading = form.querySelector('[data-pick-heading]');
  const estimate = form.querySelector('[data-pick-total]');
  const functions = getFunctions(app, 'asia-south1');
  const enter = httpsCallable(functions, 'enterFunRoundCart');
  const positions = {1:'पहला', 2:'बीच', 3:'आखिरी', 12:'पहले दो', 23:'आखिरी दो', 13:'पहला और आखिरी', 123:'पूरा नंबर'};
  const colors = ['#8a171c','#096233','#05664d','#104078','#854100','#5c2581','#086658','#174b8f','#682b86'];
  const names = Object.fromEntries(Object.keys(categories).map(key => [key, key[0].toUpperCase() + key.slice(1)]));
  const format = value => value.toLocaleString('en-IN');
  let activeSlot;
  let category;
  let requestId;
  let lastOrder;
  let busy = false;
  const cart = [];

  function isOpen() {
    const openTime = Date.parse(day.value + 'T' + slot.value.replace('-', ':') + ':00+05:30') - entryCutoffMs;
    return day.value === todayIst() && Date.now() < openTime;
  }

  function availability() {
    const today = todayIst();
    for (const option of slot.options) {
      const cutoff = Date.parse(day.value + 'T' + option.value.replace('-', ':') + ':00+05:30') - entryCutoffMs;
      option.disabled = today !== day.value || Date.now() >= cutoff;
    }
    const open = isOpen();
    openSlot.disabled = busy || !slot.value || day.value !== today;
    openSlot.textContent = open ? 'स्लॉट खोलें' : 'स्लॉट देखें';
    addPick.disabled = busy || !open;
    confirm.disabled = busy || !open || !cart.length;
    if (!isOpen() && !busy) {
      message.textContent = today !== day.value ? 'एंट्री सिर्फ़ आज के राउंड के लिए खुलती है।' :
        [...slot.options].some(option => !option.disabled) ? 'इस राउंड की एंट्री बंद है। अगला राउंड चुनें।' : 'आज की एंट्री बंद हो गई है।';
    }
    return isOpen();
  }

  function updateEstimate() {
    const count = Number(quantity.value);
    const rule = categories[category];
    const valid = Number.isSafeInteger(count) && count > 0 && Number.isSafeInteger(count * rule.credit);
    estimate.textContent = valid
      ? format(count * rule.cost) + ' Mool Coins कटेंगे · मैच पर ' + format(count * rule.credit) + ' जुड़ेंगे'
      : 'एंट्री की संख्या सही डालें।';
  }

  function selectCategory(key) {
    category = key;
    const rule = categories[key];
    heading.textContent = names[key];
    pick.closest('label').hidden = position.closest('label').hidden = !rule.positions;
    pick.value = '';
    pick.maxLength = rule.positions?.[0].length || 3;
    pick.placeholder = rule.positions ? '0'.repeat(pick.maxLength) : '';
    position.replaceChildren(...(rule.positions || []).map(value => new Option(positions[value], value)));
    quantity.value = '1';
    editor.hidden = false;
    for (const button of cards.children) button.setAttribute('aria-pressed', String(button.dataset.key === key));
    updateEstimate();
  }

  for (const [index, [key, rule]] of Object.entries(categories).entries()) {
    const button = document.createElement('button');
    const label = document.createElement('strong');
    const rate = document.createElement('small');
    button.type = 'button';
    button.dataset.key = key;
    button.style.setProperty('--card-color', colors[index]);
    button.setAttribute('aria-pressed', 'false');
    label.textContent = names[key];
    rate.textContent = format(rule.cost) + ' → ' + format(rule.credit);
    button.append(label, rate);
    button.onclick = () => { if (!busy) selectCategory(key); };
    cards.append(button);
  }

  function renderCart() {
    list.replaceChildren(...cart.map((row, index) => {
      const item = document.createElement('li');
      const text = document.createElement('span');
      const remove = document.createElement('button');
      text.textContent = names[row.category] + (row.pick ? ' · ' + row.pick + ' (' + positions[row.position] + ')' : '') +
        ' × ' + format(row.quantity) + ' · ' + format(row.quantity * categories[row.category].cost) + ' Coins';
      remove.type = 'button';
      remove.textContent = 'हटाएँ';
      remove.onclick = () => { if (!busy) { cart.splice(index, 1); renderCart(); } };
      item.append(text, remove);
      return item;
    }));
    const total = cart.reduce((sum, row) => sum + row.quantity * categories[row.category].cost, 0);
    confirm.textContent = cart.length ? 'कन्फर्म · ' + format(total) + ' Mool Coins' : 'कन्फर्म करें';
    availability();
  }

  function changeSlot() {
    if (cart.length && !window.confirm('स्लॉट बदलने पर चुनी हुई एंट्री हट जाएँगी। बदलें?')) {
      const [date, time] = activeSlot.split('_');
      day.value = date;
      slot.value = time;
      return;
    }
    activeSlot = undefined;
    cart.length = 0;
    panel.hidden = editor.hidden = true;
    message.textContent = '';
    renderCart();
  }
  day.onchange = slot.onchange = changeSlot;
  openSlot.onclick = () => {
    availability();
    if (openSlot.disabled) return;
    activeSlot = roundId(form);
    panel.hidden = false;
    form.querySelector('[data-slot-heading]').textContent = slot.selectedOptions[0].text + ' का राउंड';
    const selected = new URLSearchParams(location.search).get('pick');
    if (!category && Object.hasOwn(categories, selected)) selectCategory(selected);
    if (isOpen()) message.textContent = '';
  };
  quantity.oninput = updateEstimate;
  pick.oninput = () => { pick.value = pick.value.replace(/[^0-9]/g, '').slice(0, pick.maxLength); };
  addPick.onclick = () => {
    if (busy || !availability() || !category) return;
    const rule = categories[category];
    const row = {
      category, pick: rule.positions ? pick.value : '', position: rule.positions ? position.value : '',
      quantity: Number(quantity.value),
    };
    try {
      entryRule(row.category, row.pick, row.position);
      if (!Number.isSafeInteger(row.quantity) || row.quantity < 1 ||
          !Number.isSafeInteger(row.quantity * rule.credit)) throw new Error('एंट्री की संख्या सही डालें।');
      const match = cart.find(item => item.category === row.category && item.pick === row.pick && item.position === row.position);
      if (match) {
        if (!Number.isSafeInteger((match.quantity + row.quantity) * rule.credit)) throw new Error('एंट्री की संख्या सही डालें।');
        match.quantity += row.quantity;
      } else {
        if (cart.length >= 50) throw new Error('एक बार में अधिकतम 50 अलग विकल्प जोड़ सकते हैं।');
        cart.push(row);
      }
      message.textContent = 'एंट्री सूची में जुड़ गई।';
      renderCart();
    } catch (error) {
      message.textContent = error instanceof RangeError ? 'चुनी हुई कैटेगरी के लिए पूरा नंबर डालें।' : error.message;
    }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !cart.length || !availability()) return;
    const order = { roundId: activeSlot, picks: cart.map(row => ({ ...row })) };
    const key = JSON.stringify(order);
    if (key !== lastOrder) {
      requestId = crypto.randomUUID();
      lastOrder = key;
    }
    busy = day.disabled = slot.disabled = true;
    availability();
    try {
      await enter({ ...order, requestId });
      lastOrder = undefined;
      cart.length = 0;
      message.textContent = 'सभी एंट्री कन्फर्म हो गईं।';
    } catch (error) {
      message.textContent = error.message;
    } finally {
      busy = day.disabled = slot.disabled = false;
      renderCart();
    }
  };
  availability();
  window.setInterval(availability, 1000);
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
        entry.position || '—', entry.quantity ?? 1, entry.cost, entry.status, entry.creditedCoins ?? '—']) {
        const cell = row.insertCell();
        cell.textContent = value;
      }
      return row;
    }));
    const summary = new Map();
    for (const { category, cost, quantity: entryQuantity = 1 } of entries) {
      const group = summary.get(category) || { entries: 0, coins: 0 };
      group.entries += entryQuantity;
      group.coins += cost;
      summary.set(category, group);
    }
    form.querySelector('[data-category-totals]').textContent =
      [...summary].map(([category, group]) => category + ': ' + group.entries + ' / ' + group.coins + ' Coins').join(' · ');
    total.textContent = new Set(entries.map(entry => entry.uid)).size + ' ग्राहक · ' +
      entries.reduce((sum, entry) => sum + (entry.quantity ?? 1), 0) + ' एंट्री · ' + entries.reduce((sum, entry) => sum + entry.cost, 0) + ' Mool Coins';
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
