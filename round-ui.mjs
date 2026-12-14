import { ledgerEntryOutcome } from './round-history.mjs?v=ledger-detail-1';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js';
import { categories, entryRule, entryCutoffMs, summarizeRoundEntries, exactEntryPositions, estimateRoundOutcome, closestRoundOutcome } from './round-rules.mjs?v=ledger-detail-1';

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
  const { day, slot, message, openSlot, confirm } = form.elements;
  const panel = form.querySelector('[data-slot-panel]');
  const cards = form.querySelector('[data-picks]');
  const checkout = form.querySelector('[data-checkout]');
  const checkoutBar = form.querySelector('[data-checkout-bar]');
  const slotStatus = form.querySelector('[data-slot-status]');
  const dateLabel = form.querySelector('[data-round-date]');
  dateLabel.dateTime = day.value;
  dateLabel.textContent = new Date(day.value + 'T00:00:00+05:30')
    .toLocaleDateString('hi-IN', {day:'numeric', month:'long', timeZone:'Asia/Kolkata'});
  const list = form.querySelector('[data-cart]');
  const checkoutTotal = form.querySelector('[data-checkout-total]');
  const functions = getFunctions(app, 'asia-south1');
  const enter = httpsCallable(functions, 'enterFunRoundCart');
  const myEntries = httpsCallable(functions, 'getMyFunRoundEntries');
  const categoryLocks = httpsCallable(functions, 'roundCategoryLocks');
  let lockedCategories = new Set();

  async function loadCategoryLocks() {
    try {
      const { data } = await categoryLocks({ action: 'get' });
      lockedCategories = new Set(data.locked);
      renderCart();
    } catch (error) {
      console.warn('Could not refresh category locks', error);
    }
  }
  const historyDay = document.getElementById('entryHistoryDay');
  const historyStatus = document.getElementById('entryHistoryStatus');
  const historyList = document.getElementById('entryHistoryList');
  historyDay.value = historyDay.max = todayIst();
  let historyRequest = 0;
  const positions = {1:'पहला', 2:'बीच', 3:'आखिरी', 12:'पहले दो', 23:'आखिरी दो', 13:'पहला और आखिरी', 123:'पूरा नंबर'};
  const colors = ['#8a171c','#096233','#05664d','#104078','#854100','#5c2581','#086658','#174b8f','#682b86'];
  const names = Object.fromEntries(Object.keys(categories).map(key => [key, key[0].toUpperCase() + key.slice(1)]));
  const format = value => value.toLocaleString('en-IN');
  let activeSlot;
  const addButtons = [];
  const orderRequests = new Map();
  let busy = false;
  let cart = [];
  const slotCarts = new Map();

  async function loadMyEntries() {
    if (!historyDay.value) return;
    const selectedDay = historyDay.value;
    const request = ++historyRequest;
    historyStatus.textContent = 'एंट्री लोड हो रही हैं…';
    const expanded = new Set([...historyList.querySelectorAll('details[open]')].map(round => round.dataset.round));
    historyList.replaceChildren();
    try {
      const { data } = await myEntries({ day: selectedDay });
      if (request !== historyRequest) return;
      if (selectedDay === todayIst()) {
        const pending = data.entries.filter(entry => entry.status === 'pending').reduce((sum, entry) => sum + entry.cost, 0);
        document.getElementById('pinExposure').textContent = format(pending);
      }
      historyStatus.textContent = data.entries.length ? 'कन्फर्म एंट्री में बदलाव नहीं हो सकता।' : 'इस तारीख की कोई एंट्री नहीं है।';
      const rounds = new Map();
      for (const entry of data.entries) {
        if (!rounds.has(entry.roundId)) rounds.set(entry.roundId, []);
        rounds.get(entry.roundId).push(entry);
      }
      for (const [id, entries] of [...rounds].sort(([a], [b]) => a.localeCompare(b))) {
        const round = document.createElement('details');
        round.className = 'round-entry-box';
        round.dataset.round = id;
        round.open = expanded.has(id);
        const heading = document.createElement('summary');
        const totals = document.createElement('small');
        const slotTime = id.split('_')[1].replace('-', ':');
        const units = entries.reduce((total, entry) => total + entry.quantity, 0);
        const coins = entries.reduce((total, entry) => total + entry.cost, 0);
        const pending = entries.some(entry => entry.status === 'pending');
        const time = document.createElement('strong');
        const status = document.createElement('span');
        time.textContent = slotTime + ' का राउंड';
        status.className = 'round-status';
        status.textContent = pending ? 'रिज़ल्ट बाकी' : 'हिसाब पूरा';
        totals.textContent = format(units) + ' एंट्री · ' + format(coins) + ' Mool Coins';
        heading.append(time, status, totals);
        const table = document.createElement('table');
        const header = table.createTHead().insertRow();
        for (const label of ['एंट्री', 'Qty', 'लगे Coins']) {
          const th = document.createElement('th');
          th.scope = 'col';
          th.textContent = label;
          header.append(th);
        }
        const rows = table.createTBody();
        for (const entry of entries) {
          const row = rows.insertRow();
          const name = row.insertCell();
          const position = entry.position !== exactEntryPositions[entry.category] ? positions[entry.position] : '';
          name.textContent = names[entry.category] + (entry.pick ? ' · ' + (position ? position + ' ' : '') + entry.pick : '');
          if (entry.status !== 'pending') {
            const detail = document.createElement('small');
            detail.textContent = ledgerEntryOutcome(entry);
            name.append(detail);
          }
          row.insertCell().textContent = format(entry.quantity);
          row.insertCell().textContent = format(entry.cost);
        }
        round.append(heading, table);
        historyList.append(round);
      }
    } catch (error) {
      if (request === historyRequest) historyStatus.textContent = error.message;
    }
  }
  historyDay.onchange = loadMyEntries;
  form.querySelector('a[href="#myRoundEntries"]').addEventListener('click', loadMyEntries);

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
    for (const button of addButtons) {
      const locked = lockedCategories.has(button.dataset.category);
      button.disabled = busy || !open || locked;
      button.textContent = locked ? 'बंद' : 'जोड़ें';
    }
    confirm.disabled = busy || !open || !cart.length;
    if (!isOpen() && !busy) {
      slotStatus.textContent = today !== day.value ? 'एंट्री सिर्फ़ आज के राउंड के लिए खुलती है।' :
        [...slot.options].some(option => !option.disabled) ? 'इस राउंड की एंट्री बंद है। अगला राउंड चुनें।' : 'आज की एंट्री बंद हो गई है।';
    }
    return isOpen();
  }

  const groups = [
    ['Colour Categories', ['red', 'green']],
    ['Number Categories', ['small', 'medium', 'big', 'bigger']],
    ['Single, Double & Triple', ['single', 'double', 'triple']],
  ];
  const labels = {
    red: '001–500', green: '501–999 + 000', small: '001–250', medium: '251–500',
    big: '501–750', bigger: '751–999 + 000', single: 'आखिरी अंक', double: 'आखिरी दो अंक', triple: 'पूरा नंबर',
  };
  function field(parent, caption, input) {
    const label = document.createElement('label');
    label.append(caption, input);
    parent.append(label);
    return input;
  }

  let colorIndex = 0;
  for (const [title, keys] of groups) {
    const group = document.createElement('section');
    const heading = document.createElement('h3');
    const options = document.createElement('div');
    group.className = 'entry-group';
    heading.textContent = title;
    options.className = 'entry-options' + (keys.length === 3 ? ' exact' : '');
    group.append(heading, options);
    cards.append(group);
    for (const category of keys) {
      const rule = categories[category];
      const card = document.createElement('section');
      const title = document.createElement('h4');
      const fields = document.createElement('div');
      const estimate = document.createElement(rule.positions ? 'span' : 'p');
      const add = document.createElement('button');
      card.className = 'entry-option';
      card.id = 'round-pick-' + category;
      card.style.setProperty('--card-color', colors[colorIndex++]);
      title.className = 'option-heading';
      title.textContent = names[category];
      const range = document.createElement('small');
      range.textContent = labels[category];
      title.append(range);
      fields.className = 'option-fields';
      estimate.className = rule.positions ? 'exact-rate' : 'row-return';
      estimate.setAttribute('aria-live', 'polite');
      const estimateLabel = document.createElement('small');
      estimateLabel.textContent = 'कटेंगे → मैच पर';
      let number;
      if (rule.positions) {
        number = field(fields, '', document.createElement('input'));
        number.setAttribute('aria-label', names[category] + ' नंबर');
        number.inputMode = 'numeric';
        number.autocomplete = 'off';
        number.maxLength = rule.positions[0].length;
        number.placeholder = '0'.repeat(number.maxLength);
        number.oninput = () => { number.value = number.value.replace(/[^0-9]/g, '').slice(0, number.maxLength); };
      }
      const quantity = document.createElement('input');
      const quantityLabel = document.createElement('div');
      const quantityControl = document.createElement('span');
      quantityLabel.className = 'quantity-label';
      quantityControl.className = 'quantity-control';
      const less = document.createElement('button');
      const more = document.createElement('button');
      for (const [button, mark, delta, label] of [[less, '−', -1, 'घटाएँ'], [more, '+', 1, 'बढ़ाएँ']]) {
        button.type = 'button';
        button.textContent = mark;
        button.setAttribute('aria-label', names[category] + ' की क्वांटिटी ' + label);
        button.onclick = event => {
          event.preventDefault();
          const current = Number(quantity.value);
          quantity.value = String(Math.max(1, (Number.isSafeInteger(current) ? current : 1) + delta));
          quantity.oninput();
        };
      }
      quantity.setAttribute('aria-label', names[category] + ' की क्वांटिटी');
      quantityControl.append(less, quantity, more);
      quantityLabel.append(quantityControl);
      fields.append(quantityLabel);
      quantity.type = 'number';
      quantity.inputMode = 'numeric';
      quantity.min = quantity.step = quantity.value = '1';
      quantity.oninput = () => {
        const count = Number(quantity.value);
        const valid = Number.isSafeInteger(count) && count > 0 && Number.isSafeInteger(count * rule.credit);
        const debit = valid ? format(count * rule.cost) : '—';
        const credit = valid ? format(count * rule.credit) : '—';
        estimate.textContent = debit + ' → ' + credit;
        estimate.title = valid ? debit + ' Coins कटेंगे, मैच पर ' + credit + ' जुड़ेंगे' : 'एंट्री की संख्या सही डालें।';
        estimate.setAttribute('aria-label', estimate.title);
        if (!rule.positions) estimate.append(estimateLabel);
      };
      quantity.oninput();
      add.type = 'button';
      add.textContent = 'जोड़ें';
      add.setAttribute('aria-label', names[category] + ' एंट्री जोड़ें');
      add.onclick = () => addSelection({
        category, pick: number?.value || '',
        position: exactEntryPositions[category] || '', quantity: Number(quantity.value),
      });
      if (rule.positions) title.append(estimate);
      else fields.append(estimate);
      fields.append(add);
      card.append(title, fields);
      options.append(card);
      add.dataset.category = category;
      addButtons.push(add);
    }
  }

  function renderCart() {
    list.replaceChildren();
    for (const [title, keys] of groups) {
      const entries = cart.filter(row => keys.includes(row.category));
      if (!entries.length) continue;
      const section = document.createElement('section');
      section.className = 'cart-group';
      const heading = document.createElement('h4');
      heading.textContent = title;
      const table = document.createElement('table');
      table.setAttribute('aria-label', title);
      const header = table.createTHead().insertRow();
      for (const caption of ['एंट्री', 'Qty', 'Mool Coins']) {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = caption;
        header.append(cell);
      }
      const body = table.createTBody();
      for (const entry of entries) {
        const rule = categories[entry.category];
        const row = body.insertRow();
        const name = names[entry.category] + (entry.pick ? ' · ' + entry.pick : '');
        const label = row.insertCell();
        const credit = document.createElement('small');
        credit.className = 'cart-credit';
        credit.textContent = 'मैच पर ' + format(entry.quantity * rule.credit);
        label.append(name, credit);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'हटाएँ';
        remove.disabled = busy;
        remove.setAttribute('aria-label', name + ' हटाएँ');
        remove.onclick = () => {
          cart.splice(cart.indexOf(entry), 1);
          renderCart();
        };
        label.append(remove);
        row.insertCell().textContent = format(entry.quantity);
        row.insertCell().textContent = format(entry.quantity * rule.cost);

      }
      section.append(heading, table);
      list.append(section);
    }
    const total = cart.reduce((sum, row) => sum + row.quantity * categories[row.category].cost, 0);
    const units = cart.reduce((sum, row) => sum + row.quantity, 0);
    checkout.hidden = !cart.length;
    checkoutBar.hidden = !activeSlot;
    checkoutTotal.textContent = format(units) + ' एंट्री · ' + format(total) + ' Mool Coins';
    availability();
  }

  function changeSlot() {
    activeSlot = undefined;
    cart = [];
    panel.hidden = true;
    message.textContent = '';
    renderCart();
  }
  day.onchange = slot.onchange = changeSlot;
  openSlot.onclick = () => {
    availability();
    if (openSlot.disabled) return;
    activeSlot = roundId(form);
    if (!slotCarts.has(activeSlot)) slotCarts.set(activeSlot, []);
    cart = slotCarts.get(activeSlot);
    panel.hidden = false;
    form.querySelector('[data-slot-heading]').textContent = slot.selectedOptions[0].text + ' का राउंड';
    const selected = new URLSearchParams(location.search).get('pick');
    if (Object.hasOwn(categories, selected)) {
      document.getElementById('round-pick-' + selected).scrollIntoView({block:'nearest'});
    }
    if (isOpen()) { message.textContent = ''; slotStatus.textContent = ''; }
    renderCart();
    void loadCategoryLocks();
  };
  function addSelection(row) {
    if (busy || !availability() || lockedCategories.has(row.category)) return;
    const rule = categories[row.category];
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
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !cart.length || !availability()) return;
    const order = { roundId: activeSlot, picks: cart.map(row => ({ ...row })) };
    const key = JSON.stringify(order);
    if (!orderRequests.has(key)) orderRequests.set(key, crypto.randomUUID());
    const requestId = orderRequests.get(key);
    busy = day.disabled = slot.disabled = true;
    availability();
    try {
      await enter({ ...order, requestId });
      orderRequests.delete(key);
      cart.length = 0;
      message.textContent = 'सभी एंट्री कन्फर्म हो गईं।';
      historyDay.value = activeSlot.split('_')[0];
      void loadMyEntries();
    } catch (error) {
      message.textContent = error.message;
      void loadCategoryLocks();
    } finally {
      busy = day.disabled = slot.disabled = false;
      renderCart();
    }
  };
  const view = new URLSearchParams(location.search);
  if (view.get('view') === 'round') document.body.classList.add('round-page');
  availability();
  window.setInterval(availability, 1000);
  window.setInterval(() => { if (activeSlot) void loadCategoryLocks(); }, 60000);
  return () => {
    slotCarts.clear();
    orderRequests.clear();
    cart = [];
    activeSlot = undefined;
    panel.hidden = true;
    historyDay.value = historyDay.max = todayIst();
    renderCart();
    void loadMyEntries();
    return httpsCallable(functions, 'recordWalletLogin')().catch(error => {
      console.warn('Could not record wallet login activity', error);
    });
  };
}

export function mountAdminRounds(app, lookupClientName = async () => '') {
  const form = document.getElementById('adminRoundActivity');
  prepare(form);
  const functions = getFunctions(app, 'asia-south1');
  const configure = httpsCallable(functions, 'configureFunRound');
  const activity = httpsCallable(functions, 'getFunRoundActivity');
  const saveSchedule = httpsCallable(functions, 'saveFunRoundSchedule');
  const dailyAuto = httpsCallable(functions, 'dailyFunRoundTarget');
  const autoStatus = form.querySelector('[data-auto-status]');
  const { message, number, filter, numberCategory } = form.elements;
  const categoryTable = form.querySelector('[data-category-totals]');
  const exactTable = form.querySelector('[data-number-totals]');
  const total = form.querySelector('[data-round-totals]');
  const clientBox = form.querySelector('[data-client-entry-box]');
  const clientRows = form.querySelector('[data-client-entry-rows]');
  const clientEmpty = form.querySelector('[data-client-entry-empty]');
  const clientLineCount = form.querySelector('[data-client-line-count]');
  const clientSearch = form.elements.clientEntryFilter;
  const clientNames = new Map();
  const namesLoading = new Set();
  const topCategory = form.querySelector('[data-top-category]');
  const topNumber = form.querySelector('[data-top-number]');
  const labels = {1:'पहला', 2:'बीच', 3:'आखिरी', 12:'पहले दो', 23:'आखिरी दो', 13:'पहला और आखिरी', 123:'पूरा नंबर'};
  const format = value => value.toLocaleString('en-IN');
  const title = value => value[0].toUpperCase() + value.slice(1);
  let entries = [];
  let activityRequest = 0;
  let autoDay = '';
  let autoRequest = 0;
  let loadedRound = '';
  let loadedLocked = false;
  let loadedAt = 0;
  let preview;
  const estimate = form.querySelector('[data-estimate]');
  const targets = Array.from(form.querySelectorAll('[data-target]'));
  const lock = form.querySelector('[value=lock]');
  const feedback=document.createElement('div');
  feedback.setAttribute('role','status');
  feedback.style.cssText='color:#164d62;font-size:14px;font-weight:600;margin:6px 0';
  lock.after(feedback);
  const expired=id=>Date.now()>=Date.parse(id.replace('_','T').replace(/-(\d{2})$/,':$1')+':00+05:30');
  function hint(){
    const id=roundId(form);
    feedback.textContent=expired(id)?'समय बीत गया है। अब इस स्लॉट में नंबर नहीं बदल सकते।':
      loadedRound===id&&loadedLocked?'नंबर पहले ही लॉक है।':'तीन अंक भरें और हिसाब देखें। फिर नंबर लॉक करें।';
  }

  function clearPreview() {
    preview = undefined;
    estimate.textContent = '';
    for (const button of targets) button.setAttribute('aria-pressed', 'false');
    lock.disabled = true;
  }
  clearPreview();

  function displayOutcome(outcome, target) {
    const percent = outcome.companyPercent;
    const side = percent === null ? 'कोई Coins नहीं लगे' : percent === 0 ? 'हिसाब बराबर' :
      (percent > 0 ? 'Company +' : 'Client +') +
      Math.abs(percent).toLocaleString('en-IN', {maximumFractionDigits:2}) + '%';
    const heading = target === undefined ? 'Manual' : target < 0 ? 'Client +' + -target + '% लक्ष्य' : 'Company ' + target + '% लक्ष्य';
    const equalCount = outcome.equivalent > 1 ? ' · इसी दूरी पर ' + outcome.equivalent + ' नंबर' : '';
    const net = outcome.difference ? ' · अंतर ' + format(Math.abs(outcome.difference)) + ' Coins' : '';
    estimate.textContent = heading + ' · नंबर ' + outcome.number + equalCount + '\n' +
      'लगे ' + format(outcome.coins) + ' · मैच पर जुड़ेंगे ' + format(outcome.credited) + ' · ' + side + net;
    preview = { roundId: loadedRound, number: outcome.number };
    lock.disabled = loadedLocked || Date.now() >= Date.parse(loadedRound.replace('_', 'T').replace(/-(\d{2})$/, ':$1') + ':00+05:30');
  }

  async function calculate(targetButton) {
    const id = roundId(form);
    const publishAt = Date.parse(id.replace('_', 'T').replace(/-(\d{2})$/, ':$1') + ':00+05:30');
    const cutoff = publishAt - entryCutoffMs;
    const target = targetButton ? Number(targetButton.dataset.target) : undefined;
    const manualNumber = number.value.trim();
    clearPreview();
    hint();
    if (Date.now()>=publishAt) return;
    if(target===undefined&&!/^\d{3}$/.test(manualNumber)){feedback.textContent='तीन अंक भरें, जैसे 047।';return}
    if (target !== undefined && Date.now() < cutoff) {
      estimate.textContent = 'प्रतिशत का अंतिम हिसाब एंट्री बंद होने पर उपलब्ध होगा। Manual नंबर पहले से सेट कर सकते हैं।';
      return;
    }
    if (id !== loadedRound || (Date.now() >= cutoff && loadedAt < cutoff)) await loadActivity();
    if(id!==roundId(form)||manualNumber!==number.value.trim())return;
    if(id!==loadedRound){feedback.textContent=message.textContent||'हिसाब रिफ्रेश करें।';return}
    if(loadedLocked||expired(id)){hint();return}
    try {
      const summary = summarizeRoundEntries(entries);
      const outcome = target === undefined ? estimateRoundOutcome(summary, manualNumber) : closestRoundOutcome(summary, target, { sameSide: true });
      if (!outcome) { estimate.textContent = summary.coins ? 'चुनी हुई तरफ़ कोई संभव रिज़ल्ट नहीं है। Manual से हिसाब देखें।' : 'इस स्लॉट में अभी कोई एंट्री नहीं है।'; return; }
      if (targetButton) targetButton.setAttribute('aria-pressed', 'true');
      number.value = outcome.number;
      displayOutcome(outcome, target);
      feedback.textContent='नंबर '+outcome.number+' अभी सेव नहीं हुआ। पुष्टि के लिए नंबर लॉक करें।';
    } catch (error) {
      estimate.textContent = error instanceof RangeError ? 'Manual में 000 से 999 तक तीन अंक डालें।' : error.message;
    }
  }
  for (const button of targets) button.onclick = () => calculate(button);
  form.querySelector('[data-manual-preview]').onclick = () => calculate();
  number.oninput = ()=>{clearPreview();hint()};
  number.onkeydown = event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void calculate();
    }
  };

  function writeRows(table, values) {
    table.replaceChildren(...values.map(columns => {
      const row = document.createElement('tr');
      for (const value of columns) row.insertCell().textContent = value;
      return row;
    }));
  }
  function renderClientEntries() {
    if (!clientBox.open) return;
    const query = clientSearch.value.toLowerCase().trim();
    const matching = entries.filter(entry => [clientNames.get(entry.uid), entry.customerId || entry.uid]
      .some(value => String(value || '').toLowerCase().includes(query)));
    clientRows.replaceChildren(...matching.map(entry => {
      const row = document.createElement('tr');
      const client = row.insertCell();
      const id = entry.customerId || entry.uid;
      const label = clientNames.get(entry.uid);
      client.textContent = label || id;
      if (label && label !== id) {
        const idLine = document.createElement('small');
        idLine.textContent = id;
        client.append(idLine);
      }
      const selection = row.insertCell();
      selection.textContent = title(entry.category) + (entry.pick ? ' · ' + entry.pick : '');
      if (entry.pick && entry.position && entry.position !== exactEntryPositions[entry.category]) {
        const position = document.createElement('small');
        position.textContent = labels[entry.position] || entry.position;
        selection.append(position);
      }
      row.insertCell().textContent = format(entry.quantity ?? 1);
      row.insertCell().textContent = format(entry.cost);
      row.insertCell().textContent = format((entry.quantity ?? 1) * categories[entry.category].credit);
      const outcome = row.insertCell();
      outcome.textContent = ledgerEntryOutcome(entry);
      return row;
    }));
    clientEmpty.hidden = matching.length > 0;
  }

  async function loadClientNames() {
    if (!clientBox.open) return;
    const missing = [...new Set(entries.map(entry => entry.uid))].filter(uid =>
      uid && !clientNames.has(uid) && !namesLoading.has(uid));
    for (const uid of missing) namesLoading.add(uid);
    await Promise.all(missing.map(async uid => {
      try { clientNames.set(uid, String(await lookupClientName(uid) || '').trim()); }
      catch { /* Client ID remains visible if the wallet name cannot be read. */ }
      finally { namesLoading.delete(uid); }
    }));
    renderClientEntries();
  }
  clientBox.ontoggle = () => { renderClientEntries(); void loadClientNames(); };
  clientSearch.oninput = renderClientEntries;

  function render() {
    const summary = summarizeRoundEntries(entries);
    clientLineCount.textContent = entries.length ? format(entries.length) + ' लाइन' : '';
    renderClientEntries();
    void loadClientNames();
    const query = filter.value.toLowerCase().trim();
    total.textContent = format(summary.customers) + ' ग्राहक · ' +
      format(summary.quantity) + ' एंट्री · ' + format(summary.coins) + ' Mool Coins';
    const byCoins = (a, b) => b.coins - a.coins || b.quantity - a.quantity;
    const rankedCategories = summary.categories.sort(byCoins);
    const rankedNumbers = summary.exact.sort(byCoins);
    function leaderText(rows, describe, filterCategory = '') {
      const candidates = filterCategory ? rows.filter(row => row.category === filterCategory) : rows;
      if (!candidates.length || !candidates[0].coins) return 'कोई एंट्री नहीं';
      const best = candidates[0].coins;
      const equal = candidates.filter(row => row.coins === best);
      const names = equal.slice(0, 2).map(describe).join(' / ') + (equal.length > 2 ? ' +' + (equal.length - 2) : '');
      return names + ' · ' + format(best) + ' Coins' + (equal.length > 1 ? ' प्रति विकल्प' : '');
    }
    topCategory.textContent = leaderText(rankedCategories, row => title(row.category));
    topNumber.textContent = leaderText(rankedNumbers,
      row => title(row.category) + ' ' + row.pick + (row.position && row.position !== '123' ? ' · ' + labels[row.position] : ''),
      numberCategory.value);
    writeRows(categoryTable, rankedCategories.map(row => [
      title(row.category), format(row.quantity), format(row.coins),
      categories[row.category].range ? format(row.quantity * categories[row.category].credit) : 'नीचे देखें',
      format(row.credited),
    ]));
    const matches = rankedNumbers.filter(row =>
      (!numberCategory.value || row.category === numberCategory.value) &&
      [row.category, row.pick, labels[row.position]].some(value => String(value ?? '').toLowerCase().includes(query)));
    writeRows(exactTable, matches.map(row => [
      title(row.category), labels[row.position] || '—', row.pick,
      format(row.quantity), format(row.coins), format(row.quantity * categories[row.category].credit), format(row.credited),
    ]));
    form.querySelector('[data-no-number-totals]').hidden = matches.length > 0;
  }
  async function loadDailyAuto(action = 'get') {
    const day = form.elements.day.value;
    if (!day || (action === 'get' && autoDay === day)) return;
    const request = ++autoRequest;
    autoDay = day;
    autoStatus.textContent = 'Auto स्थिति लोड हो रही है…';
    try {
      const { data } = await dailyAuto({ day, action, target: Number(form.elements.dailyTarget.value) });
      if (request !== autoRequest || day !== form.elements.day.value) return;
      if (data.target === null) autoStatus.textContent = 'इस तारीख के लिए Auto बंद है। हर दिन की सेटिंग अलग है।';
      else {
        form.elements.dailyTarget.value = String(data.target);
        autoStatus.textContent = 'लागू: ' + (data.target < 0 ? 'Client +' + -data.target : 'Company ' + data.target) + '%';
      }
    } catch (error) {
      if (request !== autoRequest) return;
      autoDay = '';
      autoStatus.textContent = error.message;
    }
  }

  async function loadActivity() {
    const id = roundId(form);
    void loadDailyAuto();
    const request = ++activityRequest;
    clearPreview();
    loadedRound = '';
    feedback.textContent='स्लॉट जाँच रहे हैं…';
    const started = Date.now();
    total.textContent = 'स्लॉट का हिसाब लोड हो रहा है…';
    entries = [];
    clientRows.replaceChildren();
    clientLineCount.textContent = '';
    clientEmpty.hidden = true;
    topCategory.textContent = topNumber.textContent = '—';
    categoryTable.replaceChildren();
    exactTable.replaceChildren();
    form.querySelector('[data-no-number-totals]').hidden = true;
    try {
      const { data } = await activity({ roundId: id });
      if (request !== activityRequest) return;
      entries = data.entries;
      loadedRound = id;
      loadedLocked = data.locked;
      loadedAt = started;
      const statuses = { unconfigured: 'इस स्लॉट में अभी कोई एंट्री नहीं है।', open: 'एंट्री चालू', closed: 'एंट्री बंद',
        settling: 'हिसाब चल रहा है', complete: 'राउंड पूरा' };
      message.textContent = (statuses[data.status] || data.status) + (data.locked ? ' · रिज़ल्ट लॉक' : '');
      if(expired(id)&&!data.locked)message.textContent+=' · समय पर नंबर लॉक नहीं हुआ।';
      if(!expired(id)&&!data.locked)message.textContent+=' · अभी नंबर लॉक नहीं है। '+form.elements.slot.selectedOptions[0].text+' से पहले लॉक करें।';
      if(entries.some(e=>e.status==='refunded'))message.textContent+=' · रिफंड दर्ज है।';
      hint();
      render();
    } catch (error) {
      if (request !== activityRequest) return;
      total.textContent = 'स्लॉट का हिसाब लोड नहीं हुआ।';
      feedback.textContent=error.message;
      message.textContent = error.message;
    }
  }

  form.elements.day.onchange = form.elements.slot.onchange = loadActivity;
  filter.oninput = numberCategory.onchange = render;
  form.onsubmit = async event => {
    event.preventDefault();
    const action = event.submitter?.value;
    if (!action) return;
    if(action==='lock'&&expired(roundId(form))){clearPreview();hint();return}
    if (action === 'lock' && (preview?.roundId !== roundId(form) || preview.number !== number.value.trim())) {
      estimate.textContent = 'लॉक करने से पहले नंबर का हिसाब देखें।';
      return;
    }
    for (const button of form.querySelectorAll('button')) button.disabled = true;
    try {
      if (action === 'auto-day' || action === 'auto-off') {
        await loadDailyAuto(action === 'auto-day' ? 'save' : 'off');
        return;
      }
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
      const saving=roundId(form);
      if(action==='lock')feedback.textContent='लॉक कर रहे हैं…';
      if (action !== 'view') await configure({ roundId: roundId(form), action, number: number.value });
      await loadActivity();
      if(action==='lock'&&saving===loadedRound&&loadedLocked)feedback.textContent='नंबर लॉक हो गया। रिज़ल्ट स्लॉट के समय प्रकाशित होगा।';
    } catch (error) {
      if(action==='lock')feedback.textContent='लॉक की पुष्टि नहीं हुई। हिसाब रिफ्रेश करें। '+error.message;
      message.textContent = error.message;
    } finally {
      for (const button of form.querySelectorAll('button')) button.disabled = false;
      lock.disabled = !preview || loadedLocked || expired(roundId(form));
    }
  };
  return loadActivity;
}
