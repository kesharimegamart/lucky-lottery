import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js';
import { categories } from './round-rules.mjs';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, callback) {
  const node = element('button', text);
  node.type = 'button';
  node.onclick = callback;
  return node;
}

const coins = value => Number(value ?? 0).toLocaleString('en-IN');
const moneyFields = [{ name: 'amount', label: 'Mool Coins', type: 'number' }];
const passwordField = { name: 'password', label: 'Password', type: 'password' };
const accountFields = [{ name: 'name', label: 'Name' }, { name: 'code', label: 'ID' }, passwordField];

export function mountAgentPanel(app, root, admin) {
  const functions = getFunctions(app, 'asia-south1');
  const call = httpsCallable(functions, 'agentWallet');
  const lockCall = httpsCallable(functions, 'roundCategoryLocks');
  const title = element('h2', admin ? 'Agents' : 'My Clients');
  const search = element('input');
  search.type = 'search';
  search.placeholder = 'Search by name or ID';
  search.setAttribute('aria-label', search.placeholder);
  const status = element('p');
  status.setAttribute('role', 'status');
  const list = element('div', '', admin ? 'agent-list agent-directory team-list' : 'agent-list agent-directory my-list');
  const filter = element('select');
  filter.setAttribute('aria-label', 'Agent status');
  for (const [value, label] of [['all', 'All statuses'], ['active', 'Active'], ['locked', 'Locked']]) {
    const option = element('option', label);
    option.value = value;
    filter.append(option);
  }
  const filters = element('div', '', 'agent-filters');
  filters.append(search);
  if (admin) filters.append(filter);

  async function loadClients(agentUid, panel) {
    panel.replaceChildren(element('p', 'Loading clients…'));
    try {
      const { clients } = await request({ action: 'clients', agentUid });
      if (!clients.length) {
        panel.replaceChildren(element('p', 'No clients yet'));
        return;
      }
      const table = element('table');
      const header = table.createTHead().insertRow();
      for (const label of ['Client / ID', 'Mool Coins', 'Status']) {
        const cell = element('th', label);
        cell.scope = 'col';
        header.append(cell);
      }
      const body = table.createTBody();
      for (const client of clients) {
        const row = body.insertRow();
        row.insertCell().append(element('strong', client.name), element('small', client.code));
        if(admin && typeof client.individual==='boolean'){
          const enabled=!client.individual;
          const toggle=button('Comm. '+(client.individual?'ON':'OFF'),()=>form(client.code+' · Commission '+(enabled?'ON':'OFF'),[],
            ()=>httpsCallable(functions,'walletCommissionPreference')({action:'save',uid:client.uid,enabled})));
          toggle.className='team-switch '+(client.individual?'yes':'no');
          toggle.disabled=client.groupOff && enabled;
          row.cells[0].append(toggle);
          if(client.groupOff)row.cells[0].append(element('small','Agent OFF'));
        }
        row.insertCell().textContent = coins(client.principalCoins);
        row.insertCell().append(element('span', client.active && !panel.dataset.agentLocked ? 'Active' : 'Locked',
          client.active && !panel.dataset.agentLocked ? 'agent-active' : 'agent-locked'));
      }
      panel.replaceChildren(table);
    } catch (error) {
      panel.replaceChildren(element('p', error.message),
        button('Retry', () => loadClients(agentUid, panel)));
    }
  }
  const dialog = element('dialog');
  const body = element('div');
  const close = button('Close', () => dialog.close());
  const control = element('section', '', 'agent-locks');
  let accounts = [];
  let openUid;
  let generation = 0;

  async function request(data) {
    return (await call(data)).data;
  }

  function show(title, content) {
    body.replaceChildren(element('h3', title), content);
    if (!dialog.open) dialog.showModal();
  }

  function form(title, fields, submit) {
    const view = element('form');
    const feedback = element('p');
    feedback.setAttribute('role', 'status');
    for (const field of fields) {
      const label = element('label', field.label);
      const input = element('input');
      input.name = field.name;
      input.type = field.type || 'text';
      input.required = true;
      if (input.type === 'number') input.min = '1';
      if (input.type === 'password') {
        input.minLength = 8;
        input.autocomplete = 'new-password';
      }
      label.append(input);
      view.append(label);
    }
    const save = element('button', 'Confirm');
    save.type = 'submit';
    view.append(save, feedback);
    view.onsubmit = async event => {
      event.preventDefault();
      save.disabled = true;
      try {
        await submit(Object.fromEntries(new FormData(view)));
        dialog.close();
        await refresh();
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    };
    show(title, view);
  }

  function render() {
    const needle = search.value.trim().toLowerCase();
    list.replaceChildren();
    {
      const headers = element('div', '', 'agent-directory-header');
      for (const label of (admin?['Agent / ID','Mool','Status','Comm.']:['Client / ID','Mool','Status'])) headers.append(element('span', label));
      list.append(headers);
    }
    let visible = 0;
    for (const account of accounts) {
      if (admin && filter.value !== 'all' && account.active !== (filter.value === 'active')) continue;
      if (!(account.name + ' ' + account.code).toLowerCase().includes(needle)) continue;
      const card = element('details', '', 'agent-row');
      card.open = openUid === account.uid;
      const summary = element('summary');
      const name = element('strong', account.name);
      name.append(element('small', account.code));
      const balance = element('strong', coins(account.principalCoins));
      if(admin)name.lastChild.append(' · '+account.clients+' clients');
      summary.append(name,balance,element('span',account.active?'Active':'Locked',account.active?'agent-active':'agent-locked'));
      if(admin){
        const current=account.commissionEnabled;
        const label=current===undefined?'—':current===null?'Mixed':current?'ON':'OFF';
        const toggle=button(label,event=>{
          event.preventDefault();
          event.stopPropagation();
          const view=element('div'),options=element('div','','agent-actions');
          view.append(element('p','Agent OFF से सभी का कमीशन रुकेगा। ON करने पर नई ID के लिए अलग से मंज़ूरी ज़रूरी है।'),options);
          for(const enabled of [true,false]){
            const choice=button(enabled?'ON करें':'OFF करें',()=>{
              form(account.code+' · Commission '+(enabled?'ON':'OFF'),[],()=>request({action:'agentCommission',agentUid:account.uid,enabled}));
            });
            options.append(choice);
          }
          show(account.name+' · '+account.code,view);
        });
        toggle.className='team-switch '+(current===true?'yes':current===false?'no':'mixed');
        toggle.disabled=current===undefined;
        toggle.setAttribute('aria-label',account.code+' Commission '+label);
        summary.append(toggle);
      }
      const clientsPanel = element('div', '', 'agent-linked-clients');
      if (!account.active) clientsPanel.dataset.agentLocked = 'true';
      let loaded = false;
      const showClients = () => {
        if (admin && !loaded) {
          loaded = true;
          void loadClients(account.uid, clientsPanel);
        }
      };
      card.ontoggle = () => {
        if (card.open) {
          openUid = account.uid;
          showClients();
        } else if (openUid === account.uid) openUid = undefined;
      };
      const target = admin ? { agentUid: account.uid } : { clientUid: account.uid };
      const actions = element('div', '', 'agent-actions');
      for (const [direction, label] of [['deposit', 'Add Coins'], ['withdraw', 'Withdraw']]) {
        actions.append(button(label, () => {
          const requestId = crypto.randomUUID();
          form(label + ' · ' + account.name, moneyFields, values => request({
            action: 'transfer', ...target, direction, requestId, amount: Number(values.amount),
          }));
        }));
      }
      actions.append(
        button('History', () => history(target, account.name)),
        button('Reset Password', () => form('Reset Password · ' + account.name, [passwordField],
          values => request({ action: 'resetPassword', ...target, ...values }))),
        button(account.active ? 'Lock' : 'Unlock', () => form(
          (account.active ? 'Lock ' : 'Unlock ') + account.name + (admin ? ' and linked Clients' : ''),
          [], () => request({ action: 'lock', ...target, active: !account.active }),
        )),
      );
      card.append(summary, actions);
      if (admin) card.append(clientsPanel);
      if (card.open) showClients();
      list.append(card);
      visible++;
    }
    if (!visible) list.append(element('p', accounts.length ? 'No matching accounts' : admin ? 'No Agents yet' : 'No Clients yet'));
  }

  async function history(target, name) {
    try {
      const { rows } = await request({ action: 'history', ...target });
      const view = element('ol');
      for (const row of rows) {
        const time = new Date(row.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
        view.append(element('li', time + ' · ' + row.label.replaceAll('_', ' ') + ' · ' + coins(row.amount) + ' Coins' +
          (row.roundId ? ' · Round ' + row.roundId : '') +
          (row.clientCode ? ' · ' + row.clientCode : '')));
      }
      show(name + ' · History', rows.length ? view : element('p', 'No transfers yet'));
    } catch (error) { status.textContent = error.message; }
  }

  async function categoriesPanel() {
    const { data } = await lockCall({ action: 'get' });
    const active = new Set(data.locked);
    const options = element('div', '', 'agent-actions');
    for (const category of Object.keys(categories)) {
      const label = category[0].toUpperCase() + category.slice(1);
      const toggle = button(label + (active.has(category) ? ' · Locked' : ' · Open'), async () => {
        toggle.disabled = true;
        try {
          await lockCall({ action: 'set', category, locked: !active.has(category) });
          await categoriesPanel();
        } catch (error) {
          status.textContent = error.message;
          toggle.disabled = false;
        }
      });
      toggle.setAttribute('aria-pressed', String(active.has(category)));
      options.append(toggle);
    }
    control.replaceChildren(element('h3', 'Category Locks'), options);
  }

  async function refresh() {
    const version = ++generation;
    status.textContent = 'Loading…';
    try {
      const data = await request({ action: admin ? 'list' : 'clients' });
      if (version !== generation) return false;
      accounts = admin ? data.agents : data.clients;
      if (!admin) title.textContent = data.agent.name + ' · ' + coins(data.agent.principalCoins) + ' Mool Coins';
      render();
      if (admin) await categoriesPanel();
      status.textContent = '';
      return true;
    } catch (error) {
      if (version === generation) {
        if (error.code === 'functions/permission-denied') {
          accounts = [];
          list.replaceChildren();
          if (dialog.open) dialog.close();
        }
        status.textContent = error.message;
      }
      return false;
    }
  }

  search.oninput = filter.onchange = render;
  const heading = element('div', '', 'directory-heading');
  heading.append(title,button('↻',()=>refresh()), button(admin ? '+ Add Agent' : '+ Add Client', () =>
    form(admin ? 'Create Agent' : 'Create Client', accountFields, values =>
      request({ action: admin ? 'createAgent' : 'createClient', ...values }))));
  dialog.append(close, body);
  root.append(heading, filters, status, list, dialog);
  if (admin) root.append(control);
  return refresh;
}
