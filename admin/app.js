/* global supabase */
// The admin website. Everything it shows and does goes through the admin_ functions in
// supabase/migrations (20261225000000 and later), which check the key from a founder's private link.
(() => {
  const config = window.LAUNDRY_DASH;
  const key = localStorage.getItem('admin-key');
  const db = supabase.createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: key ? { 'x-admin-key': key } : {} },
  });
  /** Saves the key from a private link in this browser, takes it out of the address bar, and starts again. */
  function keep(link) {
    const found = link.match(/#key=([0-9a-f]{64})\s*$/)?.[1];
    if (!found) return false;
    localStorage.setItem('admin-key', found);
    window.history.replaceState(null, '', '#/');
    location.reload();
    return true;
  }

  // ── Small helpers ──

  /** Makes an element. Text is always added as text, so a name can never run as code. */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
    return el;
  }
  const $ = (id) => document.getElementById(id);
  const cedi = (p) => `GH₵${(Number(p ?? 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const kg = (n) => `${Number(n)} kg`;
  const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
  const phone = (p) => (p ?? '').replace(/^\+?233(\d{2})(\d{3})(\d{4})$/, '0$1 $2 $3');
  const words = (key) => { const t = String(key).replaceAll('_', ' '); return t[0].toUpperCase() + t.slice(1); };
  const when = (iso) => {
    if (!iso) return '–';
    const d = new Date(iso);
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? `Today ${time}` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })} ${time}`;
  };
  const dateOnly = (iso, options) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', options);
  const clock = (t) => (t ? t.slice(0, 5) : '–');

  let toastTimer;
  function toast(message) {
    $('toast').textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 6000);
  }
  async function call(fn, args) {
    const { data, error } = await db.rpc(fn, args);
    if (!error) return data;
    if (['PGRST202', '42501'].includes(error.code)) throw new Error('The database does not have the latest admin update yet. Run: npx supabase db push --remote');
    if (/fetch|network/i.test(error.message)) throw new Error('No connection. Check your internet and try again.');
    if (/violates check constraint/.test(error.message)) throw new Error('That number is outside what is allowed.');
    throw new Error(error.message);
  }

  /** Which Paystack key is saved: live, test, off, or null when it can't be checked. */
  const payMode = () => fetch(`${config.url}/functions/v1/paystack?mode`).then((r) => r.json()).then((r) => r.mode ?? null, () => null);
  const PAY_MODE = {
    live: 'The live Paystack key is saved: customers pay with real money.',
    test: 'The test Paystack key is saved: no real money is taken. To take real money, save the live secret key (sk_live_…) in Supabase.',
    off: 'No Paystack secret key is saved, or it is the wrong one. It has to start with sk_live_ or sk_test_.',
  };

  /** Asks the paystack function to do something with a laundry's share. It passes on this founder's key. */
  async function pay(action, args) {
    const r = await fetch(`${config.url}/functions/v1/paystack`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-key': key ?? '' }, body: JSON.stringify({ action, ...args }) })
      .catch(() => { throw new Error('Could not reach the payment code. Check your internet. If that is fine, run: npx supabase functions deploy paystack --use-api --no-verify-jwt'); });
    const body = await r.json().catch(() => ({}));
    if (r.ok) return body;
    throw new Error(body.error && body.error !== 'Sign in again to do this' ? body.error : 'The payment code online is too old. Run: npx supabase functions deploy paystack --use-api --no-verify-jwt');
  }

  /** Links to private files work for ten minutes. */
  const links = new Map();
  async function fileUrl(bucket, path) {
    if (bucket === 'laundry-photos') return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    const id = `${bucket}/${path}`;
    const kept = links.get(id);
    if (kept && kept.until > Date.now()) return kept.url;
    const { data, error } = await db.storage.from(bucket).createSignedUrl(path, 600);
    if (error) throw error;
    links.set(id, { url: data.signedUrl, until: Date.now() + 480000 });
    return data.signedUrl;
  }

  // ── Pieces of a page ──

  const STATUS = {
    requested: 'Finding a rider', no_rider: 'No rider found', placed: 'Rider on the way', picked_up: 'Picked up', at_laundry: 'At the laundry',
    weight_check: 'Customer checks the weight', reweigh: 'Weighing again', disputed: 'You decide the weight', priced: 'Waiting for payment', washing: 'Washing',
    ready: 'Ready to return', returning: 'On the way back', delivered: 'Delivered', cancelled: 'Cancelled',
    draft: 'Still setting up', pending: 'Waiting for you', active: 'Approved', rejected: 'Asked to change', closed: 'Closed for good', incomplete: 'No ID sent', approved: 'Approved',
    paid: 'Paid', failed: 'Failed', duplicate: 'Extra payment', offering: 'Asking riders', accepted: 'Accepted', collected: 'Has the clothes', done: 'Finished',
  };
  const HOT = ['pending', 'disputed', 'duplicate'];
  const GOOD = ['delivered', 'active', 'approved', 'paid', 'done'];
  const BAD = ['cancelled', 'no_rider', 'rejected', 'closed', 'failed'];
  const pill = (s, text) => h('span', { class: `pill ${HOT.includes(s) ? 'hot' : GOOD.includes(s) ? 'good' : BAD.includes(s) ? 'bad' : ''}` }, text ?? STATUS[s] ?? words(s));
  const orderPill = (o) => (o.status === 'priced' && o.paid_at ? pill('washing', 'Paid, not washing yet') : pill(o.status));

  const head = (title, ...right) => h('div', { class: 'head' }, h('h1', null, title), right);
  const back = (to, text) => h('a', { class: 'back', href: `#/${to}` }, `← ${text}`);
  const card = (title, ...body) => h('section', { class: 'card' }, title && h('h2', null, title), body);
  const facts = (...rows) => h('dl', null, rows.filter(Boolean).map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v === null || v === undefined || v === false || v === '' ? '–' : v))));
  const ID_NAME = (v) => (v.id_type === 'ghana_card' ? 'Ghana Card' : 'Student ID');
  const MAIL = (v, isStudent) => (!isStudent ? '–' : v.email_verified_at ? `Confirmed: ${v.email}` : v.email ? 'Not confirmed' : 'None');
  const link = (to, text) => h('a', { href: `#/${to}` }, text || '–');
  const mapLink = (p, text) => (p && p.lat !== null ? h('a', { href: `https://www.google.com/maps/search/?api=1&query=${Number(p.lat)},${Number(p.lng)}`, target: '_blank', rel: 'noopener noreferrer' }, text) : '–');
  const callLink = (p) => (p ? h('a', { href: `tel:+${p.replace(/\D/g, '').replace(/^0/, '233')}` }, phone(p)) : '–');

  /** columns: [title, row => cell, 'num'?] */
  function table(rows, columns, empty) {
    if (!rows.length) return h('p', { class: 'empty' }, empty);
    return h('div', { class: 'wide' }, h('table', null,
      h('thead', null, h('tr', null, columns.map(([title, , kind]) => h('th', { class: kind, scope: 'col' }, title)))),
      h('tbody', null, rows.map((r) => h('tr', null, columns.map(([, cell, kind]) => h('td', { class: kind }, cell(r))))))));
  }
  const orderTable = (rows, empty, hide = []) => table(rows, [
    ['Order', (o) => link(`orders/${o.id}`, o.order_number)],
    ['Status', (o) => [orderPill(o), o.is_stuck && [' ', pill('pending', 'Stuck')]]],
    ['Customer', (o) => (o.student_id ? link(`students/${o.student_id}`, o.student) : 'Account deleted')],
    ['Place', (o) => o.hall],
    ['Laundry', (o) => link(`laundries/${o.laundry_id}`, o.laundry)],
    ['Rider', (o) => (o.rider_id ? link(`riders/${o.rider_id}`, o.rider) : '–')],
    ['Price', (o) => (o.final_price !== null ? cedi(o.final_price) : h('span', { class: 'muted' }, `${cedi(o.estimated_low)} to ${cedi(o.estimated_high)}`)), 'num'],
    ['Ordered', (o) => when(o.created_at), 'num'],
  ].filter(([title]) => !hide.includes(title)), empty);

  /** Money to send back. Paystack does the sending, this only keeps track of it. */
  const refund = (p) => (p.refund_due ? h('button', { class: 'button', onclick: (e) => { if (window.confirm(`Have you sent ${cedi(p.amount)} back in the Paystack dashboard? The customer is told it is on its way.`)) act(e.target, 'Refund saved', () => call('admin_refunded', { p_payment: p.id })); } }, 'I sent it back') : p.refunded_at ? `Sent back ${when(p.refunded_at)}` : '');
  const payPill = (p) => [p.status === 'pending' ? pill('started', 'Not finished') : pill(p.status), p.refund_due && [' ', pill('duplicate', 'Refund this')], p.reference.startsWith('test-') && [' ', pill('test', 'Test')]];
  const KIND = { missing: 'Missing item', damaged: 'Damaged item', late: 'Late', count: 'Wrong count or weight', payment: 'Payment', behaviour: 'How someone behaved', chat: 'Messages', account: 'Their account', other: 'Something else' };
  const ROLE = { student: 'Customer', rider: 'Rider', laundry: 'Laundry' };
  const stars = (r) => (r?.count ? `★ ${Number(r.stars).toFixed(1)} from ${plural(r.count, 'rating')}` : 'No ratings yet');

  /** Putting an account on hold, and a password code for someone who can't get in. */
  function account(a) {
    if (!a) return null;
    const why = h('textarea', { maxlength: 300, placeholder: 'For example: the name does not match the ID.' });
    const hold = (on) => (e) => {
      if (on && !why.value.trim()) { toast('Write why first. They will see it'); why.focus(); return; }
      act(e.target, on ? 'Account put on hold' : 'The account works again', () => call('admin_hold_account', { p_user: a.id, p_on: on, p_reason: why.value }));
    };
    const code = h('div', { 'aria-live': 'polite' });
    const make = async (e) => {
      e.target.disabled = true;
      try {
        const made = await call('admin_password_code', { p_user: a.id });
        code.replaceChildren(h('p', { class: 'code' }, made), h('p', { class: 'muted small' }, 'Works for 1 hour. In the app: Forgot your password, their phone number, I already have a code.'));
      } catch (error) { toast(error.message); }
      e.target.disabled = false;
    };
    return h('div', { class: 'cols' },
      a.on_hold_at ? h('section', { class: 'card peach' }, h('h2', null, 'This account is on hold'), h('p', null, `“${a.on_hold_note}”`), h('p', { class: 'muted small' }, `Since ${when(a.on_hold_at)}`), h('div', { class: 'actions' }, h('button', { class: 'button main', onclick: hold(false) }, 'Let it work again')))
        : card('Put on hold', h('p', { class: 'muted' }, 'Stops new orders for a customer, a rider or a laundry. Orders already going on carry on.'), h('label', null, 'Why? They will see this', why), h('div', { class: 'actions' }, h('button', { class: 'button', onclick: hold(true) }, 'Put on hold'))),
      card('Forgot their password?', h('p', { class: 'muted' }, a.can_reset_by_email ? 'They can do it alone in the app: a code goes to their email. If they can’t open that email, make a code here.' : 'They have no confirmed email, so they need a code from you.'),
        h('p', null, 'First call the number on this account, so you know it is them.'), h('div', { class: 'actions' }, h('button', { class: 'button', onclick: make }, 'Make a code')), code));
  }

  /** Turns on Paystack's automatic split for one laundry: its share of each payment then goes straight to its payout account. */
  function splitCard(id, l, p, mode, splits) {
    const now = splits.find((s) => s.mode === mode);
    const box = h('div', { 'aria-live': 'polite' });
    const to = [p.payout_provider, p.payout_number, p.payout_name].filter(Boolean).join(', ');
    const setUp = async (e) => {
      const start = e.target;
      start.disabled = true;
      try {
        const d = await pay('split-banks', { laundry: id });
        const same = (b) => d.provider && (b.name.toLowerCase().includes(d.provider.toLowerCase()) || (d.provider === 'Telecel' && /voda/i.test(b.name)) || (d.provider === 'AT' && /airtel|tigo/i.test(b.name)));
        const pick = h('select', { required: true }, h('option', { value: '' }, 'Choose'), d.banks.map((b) => h('option', { value: b.code }, b.name)));
        pick.value = d.banks.filter(same).length === 1 ? d.banks.find(same).code : '';
        const save = (ev) => {
          ev.preventDefault();
          act(ev.submitter, 'The automatic split is on', async () => {
            const { name } = await pay('split-check', { laundry: id, bank: pick.value });
            const ask = name ? `Paystack says ${d.number} belongs to: ${name}\n\nThe laundry wrote: ${d.account_name}\n\nSend this laundry's share there from now on?`
              : `Paystack could not show the name on ${d.number}. Call ${l.name} and check the number first, because money sent to a wrong number is hard to get back.\n\nThe laundry wrote: ${d.account_name}\n\nSend this laundry's share there from now on?`;
            if (!window.confirm(ask)) throw new Error('Nothing changed');
            await pay('split-on', { laundry: id, bank: pick.value });
          });
        };
        box.replaceChildren(h('form', { onsubmit: save }, h('label', null, d.channel === 'mobile_money' ? 'Network' : 'Bank', pick), h('div', { class: 'actions' }, h('button', { class: 'button main' }, 'Check the account and turn it on'))));
        start.hidden = true;
      } catch (error) { toast(error.message); start.disabled = false; }
    };
    const stop = (e) => { if (window.confirm(`Turn off the automatic split for ${l.name}? New payments then come to you, and you pay the laundry yourself.`)) act(e.target, 'The automatic split is off', () => call('admin_stop_split', { p_laundry: id })); };
    const on = (title) => h('div', { class: 'actions' }, h('button', { class: 'button main', onclick: setUp }, title));
    const off = h('div', { class: 'actions' }, h('button', { class: 'button', onclick: stop }, 'Turn it off'));
    const test = mode === 'test' && h('p', { class: 'muted small' }, 'The test Paystack key is saved, so this is only for trying it out. Turn it on again after you save the live key.');
    if (l.status !== 'active') return card('Automatic split', h('p', { class: 'muted' }, 'You can turn this on once the laundry is approved.'));
    if (mode !== 'live' && mode !== 'test') return card('Automatic split', h('p', { class: 'muted' }, 'Save the Paystack secret key in Supabase first. The Rules page says if it is there.'));
    if (now?.is_current) return card('Automatic split', h('p', null, pill('done', 'On')), h('p', null, `Paystack sends this laundry’s share of each new payment to ${to}. Your commission stays with you.`), test, off);
    return h('section', { class: `card ${now ? 'peach' : ''}` }, h('h2', null, 'Automatic split'),
      h('p', null, now ? 'Paused, because the payout details changed. Payments come to you until you turn it on again.' : 'Off. Payments come to you, and you pay the laundry yourself.'),
      h('p', { class: 'muted' }, `When it is on, Paystack sends the laundry’s share of each payment to ${to}. That can be before the clothes are washed.`), test, on(now ? 'Turn it on again' : 'Set it up'), box, now && off);
  }

  /** A picture, or a page icon for a PDF. Opens in a new tab. */
  function photo(bucket, path, label) {
    const box = h('span', { class: 'box' }, 'Loading');
    const a = h('a', { class: 'photo', target: '_blank', rel: 'noopener noreferrer' }, box, label);
    if (!path) { box.textContent = 'Not added'; return a; }
    fileUrl(bucket, path).then((url) => {
      a.href = url;
      if (/\.pdf$/i.test(path)) box.textContent = 'Open the PDF';
      else box.replaceChildren(h('img', { src: url, alt: label, loading: 'lazy', onerror: () => { box.textContent = 'This file is damaged. Ask for a new one'; } }));
    }, () => { box.textContent = 'Could not open'; });
    return a;
  }

  /** Runs one change at a time, then loads the page again. */
  let working = false;
  async function act(button, message, change) {
    if (working) return;
    working = true;
    button.disabled = true;
    try {
      await change();
      toast(message);
      dirty = false;
      badges().catch(() => {});
      await show();
    } catch (e) {
      toast(e.message);
      button.disabled = false;
    }
    working = false;
  }

  /** Approve, or say what must change. Used for laundries and customers. */
  function review({ title, hint, approve, reject, onApprove, onReject }) {
    const note = h('textarea', { maxlength: 500, placeholder: 'For example: the tax paper is blurred. Take a new photo.' });
    return h('section', { class: `card ${approve ? 'peach' : ''}` }, h('h2', null, title), hint && h('p', null, hint),
      approve && h('div', { class: 'actions' }, h('button', { class: 'button main', onclick: (e) => act(e.target, 'Approved', onApprove) }, approve)),
      reject && [h('label', null, 'Something to change? They will see this message', note),
        h('div', { class: 'actions' }, h('button', { class: 'button', onclick: (e) => { if (!note.value.trim()) { toast('Write what they should change first'); note.focus(); return; } act(e.target, 'Message sent', () => onReject(note.value)); } }, reject))]);
  }

  // ── Pages. Each one loads its data, then draws it. ──

  function dayChart(days) {
    const top = Math.max(1, ...days.map((d) => d.orders));
    const peak = days.findLastIndex((d) => d.orders === top);
    const name = (d) => dateOnly(d.day, { weekday: 'short', day: 'numeric', month: 'short' });
    return [
      h('div', { class: 'chart' }, days.map((d, i) => {
        const bar = h('i');
        bar.style.height = `${(d.orders / top) * 140}px`;
        return h('button', { class: 'day', type: 'button', 'aria-label': `${name(d)}: ${plural(d.orders, 'order')}` }, i === peak && d.orders ? d.orders : null, bar, h('span', { class: 'tip' }, `${name(d)}: ${plural(d.orders, 'order')}`));
      })),
      h('div', { class: 'axis' }, h('span', null, dateOnly(days[0].day, { day: 'numeric', month: 'short' })), h('span', null, 'Today')),
      h('details', null, h('summary', null, 'Show as a table'), table([...days].reverse(), [['Day', name], ['Orders', (d) => d.orders, 'num']], '')),
    ];
  }

  const PAGES = {
    '': {
      live: true, load: () => call('admin_home'),
      draw(d) {
        const w = d.waiting;
        const todo = [[w.laundries, 'laundry to approve', 'laundries to approve', 'laundries'], [w.students, 'ID to check', 'IDs to check', 'students?filter=pending'],
          [w.disputes, 'weight to decide', 'weights to decide', 'orders?filter=disputed'], [w.stuck, 'order not moving', 'orders not moving', 'orders?filter=stuck'],
          [w.refunds, 'payment to refund', 'payments to refund', 'money'], [w.problems, 'report to answer', 'reports to answer', 'problems?filter=open']].filter(([n]) => n > 0);
        const tile = (label, value, sub) => h('div', { class: 'tile' }, h('span', { class: 'muted' }, label), h('b', null, value), sub && h('span', { class: 'small muted' }, sub));
        return [
          head('Today'),
          d.test_payments && h('p', { class: 'card peach' }, 'Test payments are on: people can mark orders as paid without paying. Turn this off under Rules before real customers use the app.'),
          h('section', { class: 'tiles', 'aria-label': 'Waiting for you' }, todo.length ? todo.map(([n, one, many, to]) => h('a', { class: 'tile', href: `#/${to}` }, h('b', null, n), n === 1 ? one : many)) : h('p', { class: 'muted' }, 'Nothing is waiting for you.')),
          h('section', { class: 'tiles', 'aria-label': 'Today' },
            tile('Orders today', d.today.orders, `${d.today.active} going on now`), tile('Delivered today', d.today.delivered), tile('Paid today', cedi(d.today.paid)), tile('Your commission today', cedi(d.today.commission))),
          h('div', { class: 'cols' }, card('Orders per day, last 14 days', dayChart(d.days)),
            card('Who is here', facts(['Students', d.people.students], ['Not students', d.people.non_students], ['Approved laundries', d.people.laundries], ['Open right now', d.people.laundries_open], ['Riders', d.people.riders], ['Riders online now', d.people.riders_online]))),
          h('section', null, h('div', { class: 'head' }, h('h2', null, 'Latest orders'), h('a', { class: 'back', href: '#/orders' }, 'All orders')), orderTable(d.orders, 'No orders yet.')),
        ];
      },
    },

    orders: {
      live: true, load: (_, q) => call('admin_orders', { p_filter: q.filter, p_search: q.search, p_limit: q.limit }),
      draw: (d, _, q) => [
        head('Orders'), filters(q, [['all', 'All'], ['active', 'Going on'], ['disputed', 'You decide'], ['stuck', 'Not moving'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']], 'Number, name, phone, place'),
        orderTable(d.rows, 'No orders here.'), more(d, q),
      ],
    },

    'orders/:id': {
      live: true, load: (id) => call('admin_order', { p_order: id }),
      draw(o) {
        const steps = [[o.created_at, 'Ordered', `${o.student?.name ?? 'Customer'}, ${o.hall.name}`]];
        const add = (at, title, sub) => { if (at) steps.push([at, title, sub]); };
        for (const t of o.trips) {
          const name = t.kind === 'pickup' ? 'Pickup' : 'Return';
          const asked = t.offers.map((f) => `${f.rider ?? 'Rider'}: ${{ pending: 'no answer yet', accepted: 'accepted', declined: 'declined', expired: 'did not answer', closed: 'too late' }[f.answer]}`).join(', ');
          add(t.created_at, `${name}: riders asked`, asked || 'No rider was online');
          add(t.accepted_at, `${name}: rider accepted`, t.rider);
          add(t.arrived_at, `${name}: rider arrived`);
          add(t.collected_at, t.kind === 'pickup' ? 'Clothes picked up' : 'Clean clothes picked up', t.rider);
          add(t.done_at, t.kind === 'pickup' ? 'Dropped at the laundry' : 'Back with the customer', t.rider);
        }
        add(o.count_sent_at, 'Rider sent the count');
        add(o.count_confirmed_at, 'Customer agreed with the count');
        for (const w of o.weighings) add(w.at, w.attempt > 1 ? 'Weighed again' : 'Weighed', kg(w.kg));
        for (const p of o.payments) if (p.status !== 'pending') add(p.paid_at, p.status === 'duplicate' ? 'Extra payment' : 'Paid', `${cedi(p.amount)}, ${words(p.channel)}`);
        for (const p of o.payments) add(p.refunded_at, 'Money sent back', cedi(p.amount));
        add(o.wash_started_at, 'Washing started');
        const why = h('textarea', { maxlength: 300, placeholder: 'For example: the machine broke, so the laundry can’t finish it.' });
        const stop = (e) => {
          if (!why.value.trim()) { toast('Write why first. The customer will see it'); why.focus(); return; }
          if (window.confirm(`Cancel order ${o.order_number}? This can’t be undone.`)) act(e.target, 'Order cancelled', () => call('admin_cancel_order', { p_order: o.id, p_reason: why.value }));
        };
        steps.sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
        const riding = o.trips.find((t) => t.place);
        const weight = h('input', { type: 'number', step: '0.01', min: '0.1', max: '100', required: true, value: o.weighings.at(-1)?.kg ?? '' });
        const price = h('p', null);
        const showPrice = () => { const n = Number(weight.value); price.textContent = n > 0 ? `The customer pays ${cedi(Math.round(n * o.price_per_kg) + o.transport_fee)}.` : ''; };
        weight.addEventListener('input', showPrice);
        showPrice();
        return [
          back('orders', 'All orders'), head(`Order ${o.order_number}`, orderPill(o)),
          o.cancel_note && h('p', { class: 'card' }, `You cancelled this order: ${o.cancel_note}`),
          o.status === 'disputed' && h('form', { class: 'card peach', onsubmit: (e) => { e.preventDefault(); act(e.submitter, 'Weight decided', () => call('admin_settle', { p_order: o.id, p_kg: Number(weight.value) })); } },
            h('h2', null, 'You decide the weight'), h('p', null, `Our estimate was ${kg(o.estimated_kg)}, and the customer saw ${cedi(o.estimated_low)} to ${cedi(o.estimated_high)}. Look at the scale photos below.`),
            h('label', null, 'Weight to charge for, in kg', weight), price, h('div', { class: 'actions' }, h('button', { class: 'button main' }, 'Use this weight'))),
          h('div', { class: 'cols' },
            card('What happened', h('ol', { class: 'steps' }, steps.map(([at, title, sub]) => h('li', null, h('b', null, title), h('span', { class: 'muted small' }, when(at)), sub && h('small', null, sub))))),
            h('div', { class: 'card' }, h('h2', null, 'People'), facts(
              ['Customer', o.student ? link(`students/${o.student.id}`, o.student.name) : 'Account deleted'], o.student && ['Customer’s phone', callLink(o.student.phone)],
              ['Laundry', link(`laundries/${o.laundry.id}`, o.laundry.name)], ['Laundry’s phone', callLink(o.laundry.phone)],
              ...o.trips.filter((t) => t.rider_id && t.status !== 'cancelled').flatMap((t) => [[t.kind === 'pickup' ? 'Pickup rider' : 'Return rider', link(`riders/${t.rider_id}`, t.rider)], ['Rider’s phone', callLink(t.rider_phone)]]),
              riding && ['Rider is now', mapLink(riding.place, `On the map, ${when(riding.place.at)}`)],
              ['Pickup place', mapLink(o.hall, o.hall.name)]),
              h('h2', null, 'Price'), facts(
                ['Service', `${o.package_name}, ${cedi(o.price_per_kg)} per kg`], ['Discount', o.discount_percent > 0 && `${o.discount_percent}%, already taken off`], ['Estimate', `${kg(o.estimated_kg)}, ${cedi(o.estimated_low)} to ${cedi(o.estimated_high)}`],
                ['Weight', o.final_kg && kg(o.final_kg)], ['Washing', o.service_amount !== null && cedi(o.service_amount)], ['Transport', cedi(o.transport_fee)],
                ['Customer pays', o.final_price !== null && cedi(o.final_price)], ['Your commission', o.commission_amount !== null && `${cedi(o.commission_amount)} (${Number(o.commission_percent)}%)`],
                ['Laundry gets', o.laundry_amount !== null && cedi(o.laundry_amount)], ['Paid', o.paid_at ? when(o.paid_at) : 'Not yet'])),
            o.note && card('Note from the customer', h('p', null, o.note)),
            o.payments.length > 0 && card('Payments', table(o.payments, [['Status', payPill], ['Amount', (p) => cedi(p.amount), 'num'], ['', refund, 'num']], '')),
            o.rating && card('Rating', facts(['Laundry', `★ ${o.rating.laundry_stars}`], o.rating.rider_stars && ['Rider', `★ ${o.rating.rider_stars}`]), o.rating.comment && h('p', null, `“${o.rating.comment}”`)),
            o.problems.length > 0 && card('Reports', table(o.problems, [['About', (p) => link(`problems/${p.id}`, KIND[p.kind])], ['', (p) => (p.answered_at ? pill('done', 'Answered') : pill('pending', 'To answer'))]], '')),
            // Riders counted the clothes until 30 December 2026.
            card('Clothes', table(o.items, [['Item', (i) => i.name], ['Customer listed', (i) => i.ordered_quantity, 'num'], ...(o.count_sent_at ? [['Rider counted', (i) => i.quantity, 'num']] : [])], 'No items.')),
            o.weighings.length > 0 && card('Scale photos', h('div', { class: 'photos' }, o.weighings.map((w) => photo('scale-photos', w.photo, `${kg(w.kg)}, ${when(w.at)}`))))),
          !['delivered', 'cancelled', 'no_rider'].includes(o.status) && card('Cancel this order', h('p', { class: 'muted' }, 'For an order that can’t go on. The customer, the rider and the laundry are told. If it was paid, you send the money back.'),
            h('label', null, 'Why? The customer and the laundry will see this', why), h('div', { class: 'actions' }, h('button', { class: 'button', onclick: stop }, 'Cancel the order'))),
        ];
      },
    },

    laundries: {
      live: true, load: () => call('admin_laundries'),
      draw: (rows) => [
        head('Laundries'),
        table(rows, [
          ['Laundry', (l) => link(`laundries/${l.id}`, l.name || 'No name yet')], ['Status', (l) => [pill(l.status), l.is_open && [' ', pill('open', 'Open now')]]],
          ['Owner', (l) => l.owner_name || '–'], ['Signs in with', (l) => phone(l.sign_in_phone) || 'Account deleted'], ['Sent for a check', (l) => when(l.submitted_at)],
          ['Riders online', (l) => `${l.riders_online} of ${l.riders}`, 'num'], ['Orders', (l) => l.orders, 'num'],
          ['Weighs above estimate', (l) => (l.percent_above_estimate === null ? '–' : `${l.percent_above_estimate > 0 ? '+' : ''}${l.percent_above_estimate}%`), 'num'],
        ], 'No laundry has signed up yet.'),
        rows.length > 0 && h('p', { class: 'muted small' }, 'A laundry that weighs far above the others may have a wrong scale.'),
      ],
    },

    'laundries/:id': {
      load: async (id) => { const [d, splits, mode] = await Promise.all([call('admin_laundry', { p_laundry: id }), call('admin_splits', { p_laundry: id }), payMode()]); return { ...d, splits, mode }; },
      draw(d, id) {
        const l = d.laundry;
        const p = d.private ?? {};
        const send = (yes, note) => call('admin_review_laundry', { p_laundry: id, p_approve: yes, p_note: note, p_submitted_at: p.submitted_at ?? null });
        const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const place = (x) => (d.required_documents.indexOf(x.kind) + 100) % 100; // the ones we ask for first
        const extra = d.required_documents.filter((k) => !d.documents.some((x) => x.kind === k));
        const box = {
          pending: { title: 'Waiting for your check', hint: 'Look at the documents and photos below. Once approved, the laundry can open and take orders.', approve: 'Approve this laundry', reject: 'Ask for a change' },
          active: { title: 'Approved', hint: 'You can close it until something is fixed. It takes no new orders, and the orders it already has carry on.', reject: 'Close and ask for a change' },
          rejected: { title: 'You asked for a change', hint: `“${p.note ?? ''}”`, approve: d.missing.length ? null : 'Approve this laundry' },
          draft: { title: 'Still setting up', hint: d.missing.length ? `Not finished yet: ${d.missing.map(words).join(', ')}. You can approve it once the laundry sends it for a check.` : 'Everything is filled in, but the laundry has not sent it for a check yet.' },
          closed: { title: 'The owner deleted this account' },
        }[l.status];
        return [
          back('laundries', 'All laundries'), head(l.name || 'No name yet', pill(l.status), l.is_open && pill('open', 'Open now')),
          review({ ...box, onApprove: () => send(true, ''), onReject: (note) => send(false, note) }),
          card('Documents', h('div', { class: 'photos' }, [...d.documents].sort((a, b) => place(a) - place(b)).map((x) => photo('laundry-documents', x.file, words(x.kind))), extra.map((k) => photo('laundry-documents', null, words(k))))),
          card('Photos of the laundry', d.photos.length ? h('div', { class: 'photos' }, d.photos.map((x, i) => photo('laundry-photos', x, `Photo ${i + 1}`))) : h('p', { class: 'muted' }, 'None yet.')),
          h('div', { class: 'cols' },
            card('Business', facts(['Address', l.address], ['GhanaPost GPS', l.gps_address], ['On the map', mapLink(l, 'Open the map')], ['Phone', callLink(l.phone)], ['Signs in with', callLink(d.sign_in_phone)],
              ['Open', `${clock(l.opens_at)} to ${clock(l.closes_at)}`], ['Days', l.open_days.map((x) => DAYS[x]).join(', ')], ['Sent for a check', when(p.submitted_at)], ['Last checked', when(p.reviewed_at)])),
            card('Owner and payout', facts(['Owner, as on the Ghana Card', p.owner_name], ['Tax number', p.tax_number], ['Paid by', p.payout_channel && words(p.payout_channel)], ['Provider', p.payout_provider], ['Account name', p.payout_name], ['Account number', p.payout_number])),
            splitCard(id, l, p, d.mode, d.splits),
            card('Prices', facts(['Wash and fold', l.price_per_kg !== null && `${cedi(l.price_per_kg)} per kg`], ...d.packages.map((x) => [x.name, `${cedi(x.price_per_kg)} per kg`]), ['Transport, both ways', cedi(l.transport_fee)])),
            card('Money so far', facts(['Paid orders', d.money.paid_orders], ['Customers paid', cedi(d.money.students_paid)], ['Your commission', cedi(d.money.commission)], ['Laundry gets', cedi(d.money.laundry_gets)], ['Sent by Paystack', cedi(d.balance.by_paystack)], ['You sent', cedi(d.balance.sent - d.balance.by_paystack)], d.balance.owed < 0 ? ['They owe you', link('money', cedi(-d.balance.owed))] : ['You still owe', link('money', cedi(d.balance.owed))])),
            card('Discounts', table(d.discounts, [['Off', (x) => [`${x.percent}%`, x.is_on && [' ', pill('done', 'Now')]]], ['Started', (x) => when(x.starts_at)], ['Ends', (x) => when(x.ends_at)], ['Customers told', (x) => x.told, 'num']], 'None yet.')),
            card('Ratings', h('p', null, stars(d.rating)), d.ratings.length > 0 && table(d.ratings, [['Order', (r) => link(`orders/${r.order_id}`, r.order_number)], ['Stars', (r) => `★ ${r.laundry_stars}`], ['Comment', (r) => r.comment || '–']], '')),
            card('Riders', table(d.riders, [['Name', (r) => link(`riders/${r.id}`, r.name)], ['Now', (r) => (r.is_paused ? 'Paused' : r.is_online ? 'Online' : 'Offline')]], 'No riders yet.'))),
          h('section', null, h('h2', null, 'Latest orders'), orderTable(d.orders, 'No orders yet.', ['Laundry'])),
          account(d.account),
        ];
      },
    },

    riders: {
      live: true, load: () => call('admin_riders'),
      draw: (rows) => [head('Riders'), table(rows, [
        ['Rider', (r) => link(`riders/${r.id}`, r.name || 'No name yet')], ['Now', (r) => (r.is_paused ? pill('rejected', 'Paused') : r.is_online ? pill('done', 'Online') : pill('offline', 'Offline'))],
        ['Laundry', (r) => r.laundry ?? 'No laundry'], ['Phone', (r) => phone(r.phone)], ['Travels by', (r) => (r.vehicle ? words(r.vehicle) : '–')], ['Setup', (r) => (r.setup_done ? 'Complete' : 'Not finished')],
        ['Orders now', (r) => r.current_trips, 'num'], ['Trips today', (r) => r.trips_today, 'num'], ['Trips in all', (r) => r.trips_done, 'num'],
      ], 'No riders yet. Laundries add their own riders in the app.')],
    },

    'riders/:id': {
      live: true, load: (id) => call('admin_rider', { p_rider: id }),
      draw(r) {
        const d = r.details ?? {};
        return [
          back('riders', 'All riders'), head(r.name || 'No name yet', r.is_paused ? pill('rejected', 'Paused') : r.is_online ? pill('done', 'Online') : pill('offline', 'Offline')),
          h('div', { class: 'cols' },
            card('Rider', facts(['Phone', callLink(r.phone)], ['Laundry', r.laundry ? link(`laundries/${r.laundry.id}`, r.laundry.name) : 'No laundry'], ['Joined', when(r.joined_at)], ['Ratings', stars(r.rating)], ['Travels by', r.vehicle && words(r.vehicle)], ['Plate number', d.plate_number], ['Ghana Card', d.ghana_card_number],
              ['Last place', r.place ? mapLink(r.place, `On the map, ${when(r.place.at)}`) : '–'])),
            card('Emergency contact', facts(['Name', d.emergency_name], ['Phone', callLink(d.emergency_phone)], ['Is their', d.emergency_relation]))),
          card('Photo and documents', h('div', { class: 'photos' }, photo('rider-photos', d.photo, 'Face'), ['ghana_card_front', 'ghana_card_back', 'licence', 'insurance', 'courier_licence'].filter((k) => d[k] || k.startsWith('ghana')).map((k) => photo('rider-documents', d[k], words(k))))),
          h('section', null, h('h2', null, 'Latest trips'), table(r.trips, [['Order', (t) => link(`orders/${t.order_id}`, t.order_number)], ['Trip', (t) => (t.kind === 'pickup' ? 'Pickup' : 'Return')], ['Status', (t) => pill(t.status)], ['Place', (t) => t.hall], ['Accepted', (t) => when(t.accepted_at), 'num'], ['Finished', (t) => when(t.done_at), 'num']], 'No trips yet.')),
          account(r.account),
        ];
      },
    },

    students: {
      live: true, load: (_, q) => call('admin_students', { p_filter: q.filter, p_search: q.search, p_limit: q.limit }),
      draw: (d, _, q) => [
        head('Customers'), filters(q, [['all', 'All'], ['pending', 'To check'], ['approved', 'Approved'], ['rejected', 'Asked to change'], ['incomplete', 'No ID sent'], ['non_student', 'Not students']], 'Name, phone, ID number, email, place'),
        table(d.rows, [['Customer', (s) => link(`students/${s.id}`, s.name || 'No name')], ['Is a', (s) => (s.is_student ? 'Student' : 'Non-student')], ['ID check', (s) => pill(s.status)], ['ID', (s) => ID_NAME(s)], ['Number on it', (s) => s.student_number || '–'], ['Student email', (s) => MAIL(s, s.is_student)], ['Place', (s) => s.hall ?? '–'], ['Phone', (s) => phone(s.phone)], ['Orders', (s) => s.orders, 'num'], ['Joined', (s) => when(s.created_at), 'num']], 'Nobody here.'),
        more(d, q),
      ],
    },

    'students/:id': {
      load: (id) => call('admin_student', { p_student: id }),
      draw(s, id) {
        const v = s.verification ?? { status: 'incomplete' };
        const send = (yes, note) => call('admin_review_student', { p_student: id, p_approve: yes, p_note: note, p_updated_at: v.updated_at });
        return [
          back('students', 'All customers'), head(s.name || 'No name', pill(v.status), pill('kind', s.is_student ? 'Student' : 'Not a student')),
          v.status === 'pending' && review({ title: 'Check this ID', hint: !s.is_student ? 'This person is not a student. The name and number on the Ghana Card should match what they typed.' : v.id_type === 'ghana_card' ? 'They have no student ID, so they sent a Ghana Card. The name and number on it should match what they typed. It shows who they are, not that they study here.' : 'The name and number on the card should match what they typed.', approve: s.is_student ? 'Approve this student' : 'Approve this customer', reject: 'Ask for a change', onApprove: () => send(true, ''), onReject: (note) => send(false, note) }),
          h('div', { class: 'cols' },
            card(s.is_student ? 'Student' : 'Customer', facts([`${ID_NAME(v)} number`, v.student_number], s.is_student && ['Student email', MAIL(v, true)], [s.is_student ? 'Hall' : 'Pickup place', s.hall && mapLink(s.place, s.hall)], ['Phone', callLink(s.phone)], ['Joined', when(s.created_at)], v.note && ['You asked for', v.note])),
            card(`${ID_NAME(v)} photos`, h('div', { class: 'photos' }, photo('student-ids', v.front_photo, 'Front'), photo('student-ids', v.back_photo, 'Back')))),
          h('section', null, h('h2', null, 'Orders'), orderTable(s.orders, 'No orders yet.', ['Customer'])),
          account(s.account),
        ];
      },
    },

    problems: {
      live: true, load: (_, q) => call('admin_problems', { p_filter: q.filter, p_search: q.search, p_limit: q.limit }),
      draw: (d, _, q) => [
        head('Reports'), filters(q, [['all', 'All'], ['open', 'To answer'], ['answered', 'Answered']], 'Name, words, order number'),
        table(d.rows, [['About', (p) => link(`problems/${p.id}`, KIND[p.kind])], ['', (p) => (p.answered_at ? pill('done', 'Answered') : pill('pending', 'To answer'))], ['What happened', (p) => (p.message.length > 90 ? `${p.message.slice(0, 90)}…` : p.message)],
          ['From', (p) => `${p.name || 'No name'}, ${ROLE[p.role].toLowerCase()}`], ['Order', (p) => (p.order_id ? link(`orders/${p.order_id}`, p.order_number) : '–')], ['Sent', (p) => when(p.created_at), 'num']], 'No reports here.'),
        more(d, q),
      ],
    },

    'problems/:id': {
      live: true, load: (id) => call('admin_problem', { p_problem: id }),
      draw(p, id) {
        const u = p.person;
        const page = u.role === 'laundry' ? u.laundry_id && `laundries/${u.laundry_id}` : `${u.role === 'rider' ? 'riders' : 'students'}/${u.id}`;
        const answer = h('textarea', { maxlength: 1000, required: true });
        return [
          back('problems', 'All reports'), head(KIND[p.kind], p.answered_at ? pill('done', 'Answered') : pill('pending', 'To answer')),
          card('What happened', h('p', { class: 'said' }, p.message), p.photo && h('div', { class: 'photos' }, photo('problem-photos', p.photo, 'Their photo'))),
          p.answered_at ? card('Your answer', h('p', { class: 'said' }, p.answer), h('p', { class: 'muted small' }, `${p.answered_by || 'Admin'}, ${when(p.answered_at)}`))
            : h('form', { class: 'card peach', onsubmit: (e) => { e.preventDefault(); act(e.submitter, 'Answer sent', () => call('admin_answer_problem', { p_problem: id, p_answer: answer.value })); } },
              h('h2', null, 'Answer'), h('p', null, 'They see it in the app and get an alert. You can answer once, so call them first if you need to ask something.'), h('label', null, 'Your answer', answer), h('div', { class: 'actions' }, h('button', { class: 'button main' }, 'Send the answer'))),
          h('div', { class: 'cols' }, card('From', facts([ROLE[u.role], page ? link(page, u.name || 'No name') : u.name], ['Phone', callLink(u.phone)], ['Sent', when(p.created_at)], p.order && ['Order', link(`orders/${p.order.id}`, p.order.order_number)], p.order && ['Laundry', link(`laundries/${p.order.laundry_id}`, p.order.laundry)])),
            p.messages && card('Messages on this trip', table(p.messages, [['Who', (m) => `${m.name}, ${ROLE[m.role].toLowerCase()}`], ['Message', (m) => m.body], ['When', (m) => when(m.at), 'num']], 'No messages left.'))),
        ];
      },
    },

    money: {
      load: () => call('admin_money'),
      draw(d, _, q) {
        const to = (m) => (m.payout_number ? `${m.payout_provider} ${m.payout_number}, ${m.payout_name}` : 'No payout details');
        const pay = d.balances.find((b) => b.laundry_id === q.edit);
        const theirs = pay?.owed < 0; // after a refund, a laundry can owe you
        const amount = h('input', { type: 'number', step: '0.01', min: '0.01', max: pay && (Math.abs(pay.owed) / 100).toFixed(2), required: true, value: pay ? (Math.abs(pay.owed) / 100).toFixed(2) : '' });
        const note = h('input', { maxlength: 200, placeholder: 'For example: the MoMo transaction number' });
        const close = () => { q.edit = null; dirty = false; show(); };
        const sent = (e) => { e.preventDefault(); act(e.submitter, 'Payment saved', async () => { await call('admin_add_payout', { p_laundry: pay.laundry_id, p_amount: Math.round(Number(amount.value) * 100) * (theirs ? -1 : 1), p_note: note.value }); q.edit = null; }); };
        const undo = (p) => (e) => { if (window.confirm(`Remove ${cedi(Math.abs(p.amount))} ${p.amount < 0 ? 'from' : 'to'} ${p.laundry}? Do this only if you wrote it down by mistake.`)) act(e.target, 'Removed', () => call('admin_remove_payout', { p_payout: p.id })); };
        const sum = (k) => d.months.reduce((n, m) => n + Number(m[k]), 0);
        return [
          head('Money'),
          h('section', { class: 'tiles' }, [['Customers paid', sum('students_paid')], ['Your commission', sum('commission')], ['For the laundries', sum('laundry_gets')]].map(([k, v]) => h('div', { class: 'tile' }, h('span', { class: 'muted' }, `${k}, in all`), h('b', null, cedi(v))))),
          h('section', null, h('h2', null, 'What you owe each laundry'), h('p', { class: 'muted small' }, 'With the automatic split on, Paystack sends the laundry its share. You turn that on from the laundry’s page. Anything else you owe, send yourself by mobile money or bank, then save it here so the laundry sees it. Test payments don’t count.'),
            table(d.balances, [['Laundry', (b) => link(`laundries/${b.laundry_id}`, b.laundry)], ['Earned', (b) => cedi(b.earned), 'num'], ['Sent by Paystack', (b) => cedi(b.by_paystack), 'num'], ['You sent', (b) => cedi(b.sent - b.by_paystack), 'num'], ['You owe', (b) => h('b', null, b.owed < 0 ? `They owe you ${cedi(-b.owed)}` : cedi(b.owed)), 'num'], ['Pay it to', to],
              ['', (b) => b.owed !== 0 && h('button', { class: 'button', 'aria-label': `Save a payment ${b.owed < 0 ? 'from' : 'to'} ${b.laundry}`, onclick: () => { q.edit = b.laundry_id; dirty = false; show().then(() => document.getElementById('pay')?.scrollIntoView({ block: 'center' })); } }, b.owed < 0 ? 'They paid me back' : 'I paid them'), 'num']], 'Nothing yet.')),
          pay && h('form', { class: 'card peach', id: 'pay', onsubmit: sent }, h('h2', null, theirs ? `Money ${pay.laundry} gave back` : `Money you sent to ${pay.laundry}`), h('p', null, theirs ? 'Paystack sent them their share of a payment that was refunded or paid twice.' : to(pay)), h('label', null, 'How much, in GH₵', amount), h('label', null, 'Note. The laundry sees it', note),
            h('div', { class: 'actions' }, h('button', { class: 'button main' }, 'Save'), h('button', { class: 'button', type: 'button', onclick: close }, 'Close'))),
          d.payouts.length > 0 && h('section', null, h('h2', null, 'Money you sent or got back'), table(d.payouts, [['Laundry', (p) => link(`laundries/${p.laundry_id}`, p.laundry)], ['Amount', (p) => (p.amount < 0 ? `Got back ${cedi(-p.amount)}` : cedi(p.amount)), 'num'], ['Note', (p) => p.note || '–'], ['Saved by', (p) => p.admin_name || 'Admin'], ['When', (p) => when(p.created_at), 'num'], ['', (p) => h('button', { class: 'button', 'aria-label': `Remove ${cedi(p.amount)} to ${p.laundry}`, onclick: undo(p) }, 'Remove'), 'num']], '')),
          h('section', null, h('h2', null, 'By month and laundry'), h('p', { class: 'muted small' }, 'Paystack keeps its fee before it pays you, so what reaches your bank is a little less than what customers paid.'),
            table(d.months, [['Month', (m) => dateOnly(m.month, { month: 'long', year: 'numeric' })], ['Laundry', (m) => link(`laundries/${m.laundry_id}`, m.laundry)], ['Paid orders', (m) => m.paid_orders, 'num'], ['Customers paid', (m) => cedi(m.students_paid), 'num'], ['Your commission', (m) => cedi(m.commission), 'num'], ['Laundry gets', (m) => h('b', null, cedi(m.laundry_gets)), 'num']], 'Nothing has been paid yet.')),
          h('section', null, h('h2', null, 'Latest payments'), d.payments.some((p) => p.refund_due) && h('p', null, 'To refund: open the payment in your Paystack dashboard with its reference, send the money back, then tap “I sent it back” here.'), table(d.payments, [['Order', (p) => link(`orders/${p.order_id}`, p.order_number)], ['Customer', (p) => p.student ?? 'Account deleted'], ['Status', payPill], ['By', (p) => words(p.channel)], ['Reference', (p) => h('span', { class: 'small muted' }, p.reference)], ['Amount', (p) => cedi(p.amount), 'num'], ['When', (p) => when(p.paid_at ?? p.created_at), 'num'], ['', refund, 'num']], 'No payments yet.')),
        ];
      },
    },

    halls: {
      load: () => call('admin_halls'),
      draw(rows, _, q) {
        const old = rows.find((r) => r.id === q.edit);
        const name = h('input', { required: true, maxlength: 80, value: old?.name ?? '' });
        const place = h('input', { required: true, placeholder: '6.6800, -1.5745', value: old ? `${old.lat}, ${old.lng}` : '' });
        const campus = h('input', { required: true, maxlength: 60, list: 'campuses', value: old?.campus ?? '' });
        const active = h('input', { type: 'checkbox', checked: old ? old.is_active : true });
        const save = (e) => {
          e.preventDefault();
          const m = place.value.trim().match(/^(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)$/);
          if (!m) { toast('Write the place as two numbers, like 6.6800, -1.5745'); place.focus(); return; }
          act(e.submitter, 'Hall saved', async () => { await call('admin_save_hall', { p_id: old?.id ?? null, p_name: name.value, p_lat: Number(m[1]), p_lng: Number(m[2]), p_active: active.checked, p_campus: campus.value }); q.edit = null; });
        };
        return [
          head('Halls'),
          table(rows, [['Hall', (r) => r.name], ['Campus', (r) => r.campus], ['Students choose it', (r) => (r.is_active ? 'Yes' : 'Hidden')], ['Place', (r) => mapLink(r, 'Open the map')], ['Students', (r) => r.students, 'num'], ['Orders', (r) => r.orders, 'num'], ['', (r) => h('button', { class: 'button', 'aria-label': `Change ${r.name}`, onclick: () => { q.edit = r.id; dirty = false; show(); } }, 'Change'), 'num']], 'No halls yet. Students need at least one to sign up.'),
          h('form', { class: 'card', onsubmit: save }, h('h2', null, old ? `Change ${old.name}` : 'Add a hall'), h('label', null, 'Name', name),
            h('label', null, 'Campus', campus, h('datalist', { id: 'campuses' }, [...new Set(rows.map((r) => r.campus))].map((c) => h('option', { value: c }))), h('span', { class: 'muted small' }, 'Pick one from the list. A new name adds a new campus.')),
            h('label', null, 'Place on the map', place, h('span', { class: 'muted small' }, 'In Google Maps, right-click the hall. Click the two numbers at the top to copy them, then paste them here.')),
            h('label', { class: 'check' }, active, 'Students can choose this hall'),
            h('div', { class: 'actions' }, h('button', { class: 'button main' }, old ? 'Save' : 'Add the hall'), old && h('button', { class: 'button', type: 'button', onclick: () => { q.edit = null; dirty = false; show(); } }, 'Cancel'))),
        ];
      },
    },

    rules: {
      load: async () => { const [d, mode] = await Promise.all([call('admin_settings'), payMode()]); return { ...d, mode }; },
      draw(d) {
        const s = d.settings;
        const inputs = {};
        const number = (key, label, hint, props) => { inputs[key] = h('input', { type: 'number', required: true, value: s[key], ...props }); return h('label', null, label, inputs[key], h('span', { class: 'muted small' }, hint)); };
        const text = (key, label, hint, props) => { inputs[key] = h('input', { value: key === 'support_email' ? s[key] : phone(s[key]), ...props }); return h('label', null, label, inputs[key], h('span', { class: 'muted small' }, hint)); };
        const check = (key, label) => { inputs[key] = h('input', { type: 'checkbox', checked: s[key] }); return h('label', { class: 'check' }, inputs[key], label); };
        const save = (e) => {
          e.preventDefault();
          const p = {};
          for (const [k, el] of Object.entries(inputs)) {
            const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
            if (v !== (typeof s[k] === 'boolean' ? s[k] : el.type === 'number' ? Number(s[k]) : k === 'support_email' ? s[k] : phone(s[k]))) p[k] = v;
          }
          if (!Object.keys(p).length) { toast('Nothing changed'); return; }
          act(e.submitter, 'Rules saved', () => call('admin_save_settings', { p }));
        };
        const kgs = d.items.map((i) => [i, h('input', { type: 'number', step: '0.001', min: '0.01', max: '20', required: true, value: i.estimated_kg })]);
        const saveItems = (e) => {
          e.preventDefault();
          const changed = kgs.filter(([i, el]) => Number(el.value) !== Number(i.estimated_kg));
          if (!changed.length) { toast('Nothing changed'); return; }
          act(e.submitter, 'Weights saved', async () => { for (const [i, el] of changed) await call('admin_save_item', { p_item: i.id, p_kg: Number(el.value) }); });
        };
        const groups = [...new Set(d.items.map((i) => i.category))];
        return [
          head('Rules'), h('p', { class: 'muted' }, 'Changes start right away. Orders already placed keep their commission.'),
          h('section', { class: `card${d.mode === 'live' ? '' : ' peach'}` }, h('h2', null, 'Payments'), h('p', null, PAY_MODE[d.mode] ?? 'Could not check Paystack. Run: npx supabase functions deploy paystack --use-api --no-verify-jwt', d.mode === 'live' && !s.online_payments && ' But “Take payments with Paystack” is off below, so nobody can pay yet.')),
          h('form', { class: 'card', onsubmit: save },
            h('div', { class: 'cols' },
              number('commission_percent', 'Your commission, in %', 'Taken from every order.', { step: '0.01', min: 0, max: 50 }),
              number('weight_limit_percent', 'Price range, in %', 'How far the price may go below and above the estimate.', { min: 0, max: 200 }),
              number('offer_seconds', 'Seconds to answer a request', 'After this, a rider’s request closes.', { min: 10, max: 600 }),
              number('max_trips_per_rider', 'Orders a rider can carry', 'At the same time.', { min: 1, max: 10 }),
              number('max_pickup_km', 'Farthest own address, in km', 'From the laundry, in a straight line. Halls have no limit.', { min: 1, max: 100 })),
            h('div', null, check('commission_on_transport', 'Take commission from the transport fee too'), check('require_verified_student', 'Everyone needs an approved ID before they order'), check('require_student_email', 'Students confirm their student email before they send their ID. Set up the email first, see README.md'), check('require_approved_laundry', 'Laundries need your approval before they open'),
              check('require_courier_licence', 'New riders with a motorbike or car need a courier licence'), check('online_payments', 'Take payments with Paystack. Save the Paystack key in Supabase first, see README.md'), check('test_payments', 'Test payments: people can mark orders as paid without paying. Works only while Paystack is off. Never use this with real customers')),
            h('h2', null, 'How people reach you'), h('p', { class: 'muted' }, 'Everyone sees these on the Help page in the app. Leave one empty to hide it.'),
            h('div', { class: 'cols' }, text('support_phone', 'Phone number', 'For calls.', { type: 'tel' }), text('support_whatsapp', 'WhatsApp number', 'Opens a chat with you.', { type: 'tel' }), text('support_email', 'Email address', 'Use one for the business, not your own.', { type: 'email' })),
            h('div', { class: 'actions' }, h('button', { class: 'button main' }, 'Save the rules'))),
          h('form', { class: 'card', onsubmit: saveItems }, h('h2', null, 'What each item weighs, in kg'), h('p', { class: 'muted' }, 'The price range before weighing comes from these. Weigh a few real items and correct them.'),
            groups.map((g) => [h('h3', null, g), h('div', { class: 'weights' }, kgs.filter(([i]) => i.category === g).map(([i, el]) => h('label', null, i.name, el)))]),
            h('div', { class: 'actions' }, h('button', { class: 'button main' }, 'Save the weights'))),
          card('Who has a link', table(d.admins, [['Name', (a) => a.name], ['Made', (a) => when(a.created_at), 'num']], ''), h('p', { class: 'muted small' }, 'Make or stop a link in the Supabase SQL Editor, with new_admin_link and remove_admin_link.')),
        ];
      },
    },

    history: {
      load: () => call('admin_history'),
      draw: (rows) => [head('History'), h('p', { class: 'muted' }, 'Every change made on this website.'), table(rows, [['When', (r) => when(r.created_at)], ['Who', (r) => r.admin_name || 'Admin'], ['What', (r) => r.action], ['About', (r) => r.about]], 'Nothing yet.')],
    },
  };

  function filters(q, options, hint) {
    let wait;
    const search = h('input', { type: 'search', placeholder: hint, 'aria-label': 'Search', value: q.search, id: 'search' });
    search.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => { q.search = search.value; q.limit = 100; show(); }, 350); });
    return h('div', { class: 'filters' }, options.map(([v, text]) => h('button', { type: 'button', 'aria-pressed': String(q.filter === v), onclick: () => { q.filter = v; q.limit = 100; show(); } }, text)), search);
  }
  const more = (d, q) => (d.total > d.rows.length && d.rows.length < 1000 ? h('div', { class: 'actions' }, h('button', { class: 'button', onclick: () => { q.limit += 200; show(); } }, `Show more (${d.rows.length} of ${d.total})`)) : h('p', { class: 'muted small' }, plural(d.total, 'result')));

  // ── Frame and moving between pages ──

  const MENU = [['', 'Today'], ['orders', 'Orders'], ['laundries', 'Laundries'], ['riders', 'Riders'], ['students', 'Customers'], ['problems', 'Reports'], ['money', 'Money'], ['halls', 'Halls'], ['rules', 'Rules'], ['history', 'History']];
  const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(6 0) skewX(-7)"><path d="M42 18H50Q58 29 66 18H74L93 34L84 47L76 42V84H40V42L32 47L23 34Z" fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/><path d="M14 58H29M20 70H29M8 82H29" stroke="#FF5A1F" stroke-width="7" stroke-linecap="round" fill="none"/></g></svg>';
  const logo = () => h('div', { class: 'logo' }, document.importNode(new DOMParser().parseFromString(LOGO, 'image/svg+xml').documentElement, true), 'Laundry Express');

  let state = null; // which page is open, and its filter and search
  let drawn = ''; // the data now on the screen
  let dirty = false; // something is typed and not saved
  let turn = 0;

  function open() {
    const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
    const [page, id] = path.split('/');
    const key = id ? `${page}/:id` : page;
    state = { key: PAGES[key] ? key : '', id, q: { filter: new URLSearchParams(query).get('filter') ?? 'all', search: '', limit: 100, edit: null } };
    drawn = '';
    dirty = false;
    $('main')?.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    window.scrollTo(0, 0);
    for (const a of document.querySelectorAll('nav a')) { if (a.dataset.page === state.key.split('/')[0]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
    show();
  }
  /** Loads and draws the open page. When `quiet`, it only changes the screen if there is something new. */
  async function show(quiet) {
    const now = ++turn;
    const { key, id, q } = state;
    const page = PAGES[key];
    try {
      const data = await page.load(id, q);
      if (now !== turn || (quiet && dirty)) return;
      const text = JSON.stringify([data, q]);
      if (quiet && text === drawn) return;
      drawn = text;
      const focus = document.activeElement?.id === 'search' ? document.activeElement : null;
      $('main').replaceChildren(...page.draw(data, id, q).flat().filter(Boolean));
      if (focus && $('search')) { $('search').value = focus.value; $('search').focus(); }
    } catch (e) {
      if (now !== turn) return;
      if (quiet) return;
      $('main').replaceChildren(h('h1', null, 'That did not load'), h('p', null, e.message), h('div', { class: 'actions' }, h('button', { class: 'button main', onclick: () => show() }, 'Try again')));
    }
  }

  /** The orange numbers in the menu. */
  async function badges() {
    const { waiting } = await call('admin_home');
    const n = { laundries: waiting.laundries, students: waiting.students, orders: waiting.disputes + waiting.stuck, money: waiting.refunds, problems: waiting.problems };
    for (const a of document.querySelectorAll('nav a')) { a.querySelector('.count')?.remove(); if (n[a.dataset.page]) a.append(h('span', { class: 'count' }, n[a.dataset.page])); }
  }
  let timer;
  const refresh = () => { if (document.hidden) return; badges().catch(() => {}); if (PAGES[state.key].live && !dirty) show(true); };

  function theme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('dark-mode', dark ? 'on' : 'off');
  }

  function start() {
    const dark = h('button', { class: 'link', onclick: () => { theme(document.documentElement.dataset.theme !== 'dark'); dark.textContent = document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'; } }, document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode');
    $('app').replaceChildren(h('div', { class: 'frame' },
      h('nav', { 'aria-label': 'Pages' }, logo(), MENU.map(([page, text]) => h('a', { href: `#/${page}`, 'data-page': page }, text)), h('div', { class: 'end' }, dark, h('button', { class: 'link', onclick: forget }, 'Forget this browser'))),
      h('main', { id: 'main', oninput: (e) => { if (e.target.id !== 'search') dirty = true; } })));
    window.addEventListener('hashchange', open);
    document.addEventListener('visibilitychange', refresh);
    clearInterval(timer);
    timer = setInterval(refresh, 15000);
    badges().catch(() => {});
    open();
  }
  function forget() {
    if (!window.confirm('Remove your key from this browser? You need your private link to open the website here again.')) return;
    localStorage.removeItem('admin-key');
    location.reload();
  }

  /** Shown when this browser has no working key yet. */
  function askForLink(title, message) {
    const link = h('input', { type: 'text', required: true, autocomplete: 'off', placeholder: 'http://localhost:4000/#key=…' });
    const problem = h('p', { role: 'alert' });
    const go = (e) => {
      e.preventDefault();
      if (!keep(link.value)) problem.textContent = 'That is not a full link. Copy all of it, from http to the end.';
    };
    $('app').replaceChildren(h('div', { class: 'sign' }, logo(), h('h1', null, title), h('p', { class: 'muted' }, message),
      h('form', { onsubmit: go }, h('label', null, 'Your private link', link), problem, h('button', { class: 'button main' }, 'Open')),
      h('p', { class: 'muted small' }, 'No link yet? In the Supabase SQL Editor, run: select new_admin_link(\'Your name\');')));
  }
  async function enter() {
    try { await call('admin_home'); } catch (e) {
      if (/does not open/.test(e.message)) askForLink('This link has stopped working', 'A newer link was made for you, or yours was removed.');
      else $('app').replaceChildren(h('div', { class: 'sign' }, logo(), h('h1', null, 'That did not load'), h('p', null, e.message), h('button', { class: 'button main', onclick: () => location.reload() }, 'Try again')));
      return;
    }
    start();
  }

  window.addEventListener('hashchange', () => keep(location.hash)); // the link opened in a tab that already shows the website
  theme(localStorage.getItem('dark-mode') === 'on');
  if (!keep(location.hash)) {
    if (key) enter();
    else askForLink('Open your private link', 'You only do this once in each browser. After that, the website opens straight away.');
  }
})();
