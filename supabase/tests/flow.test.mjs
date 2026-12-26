// Runs the real order flow against the local Supabase stack, signed in as each person.
//   npx supabase start && npx supabase db reset && npm run test:db
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';

const env = JSON.parse(execFileSync('npx', ['supabase', 'status', '-o', 'json'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
const make = (key) => createClient(env.API_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
const sql = (q) => execFileSync('psql', [env.DB_URL, '-qtAc', q]).toString().trim();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const who = { maya: '142', sam: '143', fold: '150', wash: '151', daniel: '160', esi: '161', kojo: '162', solo: '163' };
const u = {}, id = {}, shop = {};

const rpc = async (c, fn, args) => {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
};
const fails = (p, re) => assert.rejects(p, re);
const online = (names) => Promise.all(['daniel', 'esi', 'kojo', 'solo'].map((n) => rpc(u[n], 'set_online', { p_online: names.includes(n) })));
// 4 T-shirts, 2 jeans, 1 bath towel and 3 pairs of socks: 0.8 + 1.4 + 0.6 + 0.18 = 2.98 kg
const ITEMS = [{ item_id: 1, quantity: 4 }, { item_id: 11, quantity: 2 }, { item_id: 25, quantity: 1 }, { item_id: 20, quantity: 3 }];
const FEE = { 'Fresh Fold': 1000, 'Campus Wash': 800 }; // the pickup and return fee, part of every total
const order = (c, laundry = 'Fresh Fold', price = 1500, items = ITEMS) =>
  rpc(c, 'place_order', { p_laundry: shop[laundry], p_items: items, p_price_per_kg: price, p_transport_fee: FEE[laundry] });
const get = (c, o) => rpc(c, 'get_order', { p_order: o });
const offer = async (c, kind = 'pickup') => (await rpc(c, 'rider_home')).offers.find((x) => x.kind === kind);
const answer = async (c, yes = true, kind) => rpc(c, 'answer_offer', { p_offer: (await offer(c, kind)).id, p_accept: yes });
const step = (c, t, s) => rpc(c, 'update_trip', { p_trip: t, p_step: s });
const photo = async (c, o) => {
  const path = `${o}/${crypto.randomUUID()}.png`;
  const { error } = await c.storage.from('scale-photos').upload(path, PNG, { contentType: 'image/png' });
  if (error) throw new Error(error.message);
  return path;
};
const weigh = async (o, kg) => rpc(u.fold, 'set_weight', { p_order: o, p_kg: kg, p_photo: await photo(u.fold, o) });
const toLaundry = async () => {
  await online(['daniel']);
  const o = await order(u.maya);
  await answer(u.daniel);
  const t = (await get(u.maya, o)).trip.id;
  await rpc(u.daniel, 'submit_count', { p_trip: t, p_items: ITEMS });
  await rpc(u.maya, 'confirm_count', { p_order: o, p_agree: true });
  await step(u.daniel, t, 'collected');
  await step(u.daniel, t, 'done');
  return o;
};

before(async () => {
  await Promise.all(Object.entries(who).map(async ([n, end]) => {
    u[n] = make(env.ANON_KEY);
    const { data, error } = await u[n].auth.signInWithPassword({ phone: `233200000${end}`, password: 'laundry123' });
    assert.equal(error, null);
    id[n] = data.user.id;
  }));
  for (const l of sql("select name || '|' || id from laundries").split('\n')) { const [n, i] = l.split('|'); shop[n] = i; }
});

test('full order, start to finish', async () => {
  await online(['daniel', 'esi', 'kojo']);
  const o = await order(u.maya);
  let v = await get(u.maya, o);
  assert.equal(v.status, 'requested');
  assert.equal(v.asked_riders, 3);
  assert.equal(Number(v.estimated_kg), 2.98);
  assert.equal(v.estimated_price, 5470);
  await fails(get(u.fold, o), /not found/); // the laundry sees nothing until it is placed

  const f = await offer(u.daniel);
  assert.equal(f.hostel, 'Legon Hall');
  assert.equal(JSON.stringify(f).includes('lat'), false);
  assert.equal(JSON.stringify(f).includes('phone'), false);
  assert.equal(await answer(u.daniel), 'accepted');
  assert.equal(await offer(u.esi), undefined);
  assert.equal(sql(`select status from orders where id='${o}'`), 'placed');

  const home = await rpc(u.daniel, 'rider_home');
  const trip = home.trips[0];
  assert.ok(trip.hostel.lat);
  assert.equal(JSON.stringify(home).includes('price'), false);

  // Location: Maya can follow, Sam can't.
  const place = (who) => who.from('rider_locations').select('rider_id, lat, lng, updated_at');
  await rpc(u.daniel, 'report_location', { p_lat: 5.645, p_lng: -0.18, p_minutes: { [trip.id]: 6, laundry: 14 } });
  assert.equal((await place(u.maya)).data.length, 1);
  assert.equal((await place(u.sam)).data.length, 0);
  assert.ok((await u.maya.from('rider_locations').select('arrivals')).error); // it covers other students' orders too
  assert.equal((await rpc(u.maya, 'rider_on_map', { p_order: o })).minutes, 6);
  assert.equal(await rpc(u.sam, 'rider_on_map', { p_order: o }), null);
  assert.equal((await rpc(u.fold, 'laundry_map')).riders[0].minutes, 14);

  await step(u.daniel, trip.id, 'arrived');
  await fails(step(u.daniel, trip.id, 'collected'), /confirm the count/);
  await fails(rpc(u.maya, 'confirm_count', { p_order: o, p_agree: true }), /no count/);
  await rpc(u.daniel, 'submit_count', { p_trip: trip.id, p_items: [{ item_id: 11, quantity: 9 }] });
  await rpc(u.maya, 'confirm_count', { p_order: o, p_agree: false });
  await fails(step(u.daniel, trip.id, 'collected'), /confirm the count/);
  // The rider finds 5 T-shirts, not 4, and no towel.
  const found = [{ item_id: 1, quantity: 5 }, { item_id: 11, quantity: 2 }, { item_id: 20, quantity: 3 }];
  await rpc(u.daniel, 'submit_count', { p_trip: trip.id, p_items: found });
  await rpc(u.maya, 'confirm_count', { p_order: o, p_agree: true });
  await fails(rpc(u.daniel, 'submit_count', { p_trip: trip.id, p_items: ITEMS }), /already confirmed/);
  v = await get(u.maya, o);
  assert.equal(Number(v.estimated_kg), 2.58);
  assert.deepEqual([v.estimated_low, v.estimated_high], [4200, 5500]); // follows the corrected count
  assert.deepEqual(v.items.map((x) => [x.name, x.ordered_quantity, x.quantity]), [['T-shirt', 4, 5], ['Jeans', 2, 2], ['Pair of socks', 3, 3], ['Bath towel', 1, 0]]);
  await step(u.daniel, trip.id, 'collected');
  assert.equal((await place(u.maya)).data.length, 0); // not followed to the laundry
  await fails(rpc(u.maya, 'cancel_order', { p_order: o }), /too late/);
  await step(u.daniel, trip.id, 'done');

  await fails(rpc(u.fold, 'set_weight', { p_order: o, p_kg: 3.3, p_photo: 'nope' }), /photo/);
  await weigh(o, 2.8);
  v = await get(u.maya, o);
  assert.equal(v.status, 'priced');
  assert.equal(Number(v.final_kg), 2.8); // the actual weight, inside the 15% limit
  assert.equal(v.final_price, 5200);
  const signed = await u.maya.storage.from('scale-photos').createSignedUrl(v.weighing.photo, 60);
  assert.equal(signed.error, null);
  assert.ok((await u.sam.storage.from('scale-photos').createSignedUrl(v.weighing.photo, 60)).error);

  await fails(rpc(u.fold, 'start_wash', { p_order: o }), /not paid/);
  await fails(rpc(u.sam, 'pay_test', { p_order: o, p_channel: 'mobile_money' }), /not found/);
  await rpc(u.maya, 'pay_test', { p_order: o, p_channel: 'mobile_money' });
  await fails(rpc(u.maya, 'pay_test', { p_order: o, p_channel: 'mobile_money' }), /nothing to pay/);
  await rpc(u.fold, 'start_wash', { p_order: o });
  await rpc(u.fold, 'add_wash_time', { p_order: o, p_minutes: 30 });
  v = await get(u.maya, o);
  assert.equal(Math.round((new Date(v.wash_ends_at) - new Date(v.wash_started_at)) / 60000), 330);

  await online(['esi']); // a different rider of the same laundry brings it back
  await rpc(u.fold, 'mark_ready', { p_order: o });
  await fails(rpc(u.fold, 'request_return', { p_order: o }), /already/);
  assert.equal(await answer(u.esi, true, 'return'), 'accepted');
  const back = (await rpc(u.esi, 'rider_home')).trips[0].id;
  await step(u.esi, back, 'collected');
  assert.equal((await get(u.maya, o)).status, 'returning');
  await step(u.esi, back, 'done');
  v = await get(u.maya, o);
  assert.equal(v.status, 'delivered');
  assert.equal(v.trip.rider_phone, null);
  await fails(step(u.esi, back, 'done'), /moved on/);
});

test('two riders tap Accept together: exactly one gets it', async () => {
  for (let i = 0; i < 5; i++) {
    await online(['daniel', 'esi', 'kojo']);
    const o = await order(u.maya);
    const offers = await Promise.all([u.daniel, u.esi, u.kojo].map(async (c) => [c, (await offer(c)).id]));
    const r = await Promise.all(offers.map(([c, f]) => rpc(c, 'answer_offer', { p_offer: f, p_accept: true })));
    assert.deepEqual(r.sort(), ['accepted', 'taken', 'taken']);
    await rpc(u.maya, 'cancel_order', { p_order: o });
  }
});

test('cancelling while a rider accepts never leaves a half-placed order', async () => {
  for (let i = 0; i < 5; i++) {
    await online(['daniel']);
    const o = await order(u.maya);
    const f = await offer(u.daniel);
    await Promise.all([rpc(u.daniel, 'answer_offer', { p_offer: f.id, p_accept: true }), rpc(u.maya, 'cancel_order', { p_order: o })]);
    assert.equal(sql(`select o.status::text || t.status from orders o join trips t on t.order_id=o.id where o.id='${o}'`), 'cancelledcancelled');
  }
});

test('one rider who declines, is offline or does not answer: no rider, not placed', async () => {
  await online(['solo']);
  let o = await order(u.maya, 'Campus Wash', 1800);
  await answer(u.solo, false);
  assert.equal((await get(u.maya, o)).status, 'no_rider');

  o = await order(u.maya, 'Campus Wash', 1800);
  sql(`update trip_offers set expires_at = now() - interval '1 second' where answer='pending'`);
  assert.equal((await get(u.maya, o)).status, 'no_rider');

  await online([]);
  o = await order(u.maya, 'Campus Wash', 1800);
  assert.equal((await get(u.maya, o)).status, 'no_rider');
  await fails(get(u.wash, o), /not found/);
});

test('one decline out of two leaves the request open', async () => {
  await online(['daniel', 'esi']);
  const o = await order(u.maya);
  await answer(u.daniel, false);
  assert.equal((await get(u.maya, o)).status, 'requested');
  await rpc(u.maya, 'cancel_order', { p_order: o });
  assert.equal(await offer(u.esi), undefined);
});

test('a rider carries two orders, not three', async () => {
  await online(['daniel']);
  const a = await order(u.maya); await answer(u.daniel);
  const b = await order(u.sam); await answer(u.daniel);
  assert.equal((await rpc(u.daniel, 'rider_home')).trips.length, 2);
  const c = await order(u.maya);
  assert.equal((await get(u.maya, c)).status, 'no_rider');
  await rpc(u.maya, 'cancel_order', { p_order: a });
  await rpc(u.sam, 'cancel_order', { p_order: b });
});

test('the price range: up to its top is fine, above it the student decides', async () => {
  let o = await toLaundry(); // 2.98 kg is 54.70. 15% less is 47.995 and 15% more is 61.405, so GH₵47 to GH₵62
  const r = await get(u.maya, o);
  assert.deepEqual([r.estimated_low, r.estimated_high], [4700, 6200]);
  await weigh(o, 3.46); // 61.90
  assert.equal((await get(u.maya, o)).status, 'priced');

  o = await toLaundry();
  await weigh(o, 1.5); // lighter than the estimate just costs less
  assert.equal((await get(u.maya, o)).final_price, 3250);

  o = await toLaundry();
  await weigh(o, 3.47); // 62.05
  assert.equal((await get(u.maya, o)).status, 'weight_check');
  await fails(rpc(u.maya, 'pay_test', { p_order: o, p_channel: 'mobile_money' }), /nothing to pay/);
  await fails(rpc(u.fold, 'set_weight', { p_order: o, p_kg: 3, p_photo: 'x' }), /not be weighed now/);
  await rpc(u.maya, 'answer_weight_check', { p_order: o, p_approve: true });
  assert.equal((await get(u.maya, o)).final_price, 6205);
});

test('re-weigh, then the founders decide', async () => {
  let o = await toLaundry();
  await weigh(o, 5);
  await rpc(u.maya, 'answer_weight_check', { p_order: o, p_approve: false });
  const first = (await get(u.fold, o));
  assert.equal(first.status, 'reweigh');
  await fails(rpc(u.fold, 'set_weight', { p_order: o, p_kg: 3, p_photo: first.weighing.photo }), /new photo/);
  await weigh(o, 3);
  assert.equal((await get(u.maya, o)).final_price, 5500);

  o = await toLaundry();
  await weigh(o, 5);
  await rpc(u.maya, 'answer_weight_check', { p_order: o, p_approve: false });
  await weigh(o, 4.9);
  await rpc(u.maya, 'answer_weight_check', { p_order: o, p_approve: false });
  assert.equal((await get(u.maya, o)).status, 'disputed');
  await fails(rpc(u.fold, 'start_wash', { p_order: o }), /not be washed/);
  sql(`select settle_dispute((select order_number from orders where id='${o}'), 3.1)`);
  assert.equal((await get(u.maya, o)).final_price, 5650);
  assert.match(sql('select name, weighed_orders from laundry_fairness'), /Fresh Fold/);
  assert.ok((await u.fold.from('laundry_fairness').select()).error);
});

test('a phone can not go around the rules', async () => {
  const o = await toLaundry();
  await weigh(o, 3.2); // GH₵58.00
  for (const c of [u.maya, u.fold, u.daniel]) {
    assert.ok((await c.from('orders').update({ final_price: 1, paid_at: new Date().toISOString() }).eq('id', o)).error);
    assert.ok((await c.from('payments').insert({ order_id: o, amount: 1, channel: 'other', reference: 'x' })).error);
    assert.ok((await c.rpc('mark_paid', { p_reference: 'x', p_amount: 1, p_currency: 'GHS', p_channel: 'x' })).error);
    assert.ok((await c.rpc('approve_student', { p_phone: '1' })).error);
    assert.ok((await c.from('profiles').update({ role: 'laundry' }).eq('id', id.maya)).error);
  }
  assert.equal((await u.daniel.from('orders').select('id')).data.length, 0);
  assert.equal((await u.sam.from('orders').select('id').eq('id', o)).data.length, 0);
  assert.equal((await u.wash.from('orders').select('id')).data.length, 0);
  assert.equal((await u.sam.from('profiles').select()).data.length, 1);
  assert.ok((await make(env.ANON_KEY).from('orders').select('id')).error);
  assert.ok((await make(env.ANON_KEY).rpc('open_laundries')).error);
  await fails(rpc(u.wash, 'start_wash', { p_order: o }), /not found/);
  await fails(rpc(u.esi, 'update_trip', { p_trip: (await get(u.maya, o)).trip.id, p_step: 'done' }), /not found/);
  await fails(order(u.maya, 'Fresh Fold', 1000), /changed its price/);
  await fails(order(u.maya, 'Fresh Fold', 1500, []), /at least one/);
  await fails(order(u.maya, 'Fresh Fold', 1500, [{ item_id: 1, quantity: -5 }]), /./);
});

test('payments: wrong amount is refused, a second payment is flagged', async () => {
  const o = await toLaundry();
  await weigh(o, 3.2); // GH₵58.00
  const pay = (ref, amount) => sql(`insert into payments(order_id,amount,channel,reference) values('${o}',5800,'mobile_money','${ref}'); select mark_paid('${ref}',${amount},'GHS','mobile_money')`);
  assert.equal(pay(`a${o}`, 100), 'mismatch');
  assert.equal((await get(u.maya, o)).paid_at, null);
  assert.equal(pay(`b${o}`, 5800), 'paid');
  assert.equal(pay(`c${o}`, 5800), 'duplicate');
  sql('update app_settings set test_payments=false');
  await fails(rpc(u.maya, 'pay_test', { p_order: o, p_channel: 'mobile_money' }), /are off/);
  sql('update app_settings set test_payments=true');
});

test('a new student must be approved before ordering, and can delete the account', async () => {
  const c = make(env.ANON_KEY);
  const phone = `23355${Math.floor(1e6 + Math.random() * 9e6)}`;
  const { data: hall } = await c.from('hostels').select('id').eq('name', 'Legon Hall').single();
  const { data, error } = await c.auth.signUp({ phone, password: 'laundry123', options: { data: { full_name: 'New Person', student_number: '99', hostel_id: hall.id, room: '1', role: 'laundry' } } });
  assert.equal(error, null);
  assert.equal((await c.from('profiles').select().single()).data.role, 'student');
  await online(['daniel']);
  await fails(order(c), /checking your student ID/);
  await fails(rpc(c, 'submit_student_id', { p_front: 'a', p_back: 'b' }), /both photos/);
  const paths = ['front', 'back'].map((s) => `${data.user.id}/${s}.png`);
  for (const p of paths) assert.equal((await c.storage.from('student-ids').upload(p, PNG, { contentType: 'image/png' })).error, null);
  assert.ok((await u.maya.storage.from('student-ids').download(paths[0])).error);
  // Without a student ID, a Ghana Card does.
  await fails(rpc(c, 'submit_student_id', { p_front: paths[0], p_back: paths[1], p_type: 'ghana_card', p_number: '99' }), /Ghana Card number/);
  await rpc(c, 'submit_student_id', { p_front: paths[0], p_back: paths[1], p_type: 'ghana_card', p_number: 'GHA-000000000-0' });
  sql(`select approve_student('0${phone.slice(3)}')`);
  const o = await order(c);
  await fails(rpc(c, 'delete_my_account'), /finished/);
  await rpc(c, 'cancel_order', { p_order: o });
  await rpc(c, 'delete_my_account');
  assert.equal(sql(`select count(*) from profiles where id='${data.user.id}'`), '0');
});

test('the fee split: 8% of the full amount for us, the rest for the laundry, hidden from the student', async () => {
  const o = await toLaundry();
  await weigh(o, 3.4); // 51.00 washing + 10.00 transport = 61.00, and 8% of that is 4.88
  const l = await get(u.fold, o);
  assert.deepEqual([l.service_amount, l.transport_fee, l.final_price, l.commission_amount, l.laundry_amount], [5100, 1000, 6100, 488, 5612]);
  const s = await get(u.maya, o);
  assert.equal(s.service_amount, 5100);
  assert.equal(Object.keys(s).some((k) => /commission|laundry_amount/.test(k)), false);
  assert.ok((await u.maya.from('orders').select('commission_amount')).error);

  // The other setting: only the washing counts. Orders already placed keep theirs.
  sql('update app_settings set commission_on_transport=false');
  const p = await toLaundry();
  await weigh(p, 3.4);
  sql('update app_settings set commission_on_transport=true');
  const v = await get(u.fold, p);
  assert.deepEqual([v.commission_amount, v.laundry_amount], [408, 5692]);
  assert.ok((await u.fold.from('laundry_earnings').select()).error);
});

test('packages: priced and timed on their own, and both prices must be what the student saw', async () => {
  await online(['daniel']);
  const fold = (await rpc(u.maya, 'open_laundries')).find((l) => l.name === 'Fresh Fold');
  const express = fold.packages.find((p) => p.name === 'Express wash');
  const place = (price, fee, p = express.id, laundry = 'Fresh Fold') =>
    rpc(u.maya, 'place_order', { p_laundry: shop[laundry], p_items: ITEMS, p_price_per_kg: price, p_transport_fee: fee, p_package: p });
  await fails(place(1500, 1000), /changed its price/);
  await fails(place(2500, 500), /changed its price/);
  await fails(place(2500, 800, express.id, 'Campus Wash'), /no longer offers/);
  const v = await get(u.maya, await place(2500, 1000));
  assert.deepEqual([v.package_name, v.wash_minutes, v.estimated_price], ['Express wash', 120, 8450]);
  await rpc(u.maya, 'cancel_order', { p_order: v.id });
});

test('a laundry sets itself up, is approved, and must be approved again after changing its documents', async () => {
  const c = make(env.ANON_KEY);
  const phone = `23355${Math.floor(1e6 + Math.random() * 9e6)}`;
  const up = await c.auth.signUp({ phone, password: 'laundry123', options: { data: { full_name: 'Ama Owner', laundry_name: 'Bright Wash', account_type: 'laundry' } } });
  assert.equal(up.error, null);
  assert.equal((await c.from('profiles').select().single()).data.role, 'laundry');
  const setup = () => rpc(c, 'laundry_setup');
  const first = await setup();
  assert.deepEqual([first.laundry.status, first.missing], ['draft', ['details', 'prices', 'photos', 'documents', 'identity', 'payout']]);
  const mine = first.laundry.id;
  const seen = async () => (await rpc(u.maya, 'open_laundries')).find((l) => l.id === mine);
  const put = async (bucket, from = c, type = 'image/png') => {
    const path = `${mine}/${crypto.randomUUID()}.png`;
    const { error } = await from.storage.from(bucket).upload(path, PNG, { contentType: type });
    if (error) throw new Error(error.message);
    return path;
  };
  await fails(rpc(c, 'submit_laundry'), /every part/);
  await fails(rpc(c, 'open_laundry', { p_open: true }), /approved/);
  await fails(rpc(c, 'save_laundry', { p: { price_per_kg: 5 } }), /between/);
  await rpc(c, 'save_laundry', { p: { phone: '0200000199', address: 'Main gate', gps_address: 'ak-123-4567', lat: 6.67, lng: -1.57, opens_at: '08:00', closes_at: '18:00', open_days: [1, 2, 3], price_per_kg: 1200, transport_fee: 500, wash_minutes: 240, status: 'active', is_open: true } });
  assert.equal((await setup()).laundry.status, 'draft'); // it can't approve itself
  await rpc(c, 'save_package', { p_id: null, p_name: 'Express', p_price_per_kg: 2000, p_wash_minutes: 60 });
  await fails(rpc(u.wash, 'remove_package', { p_id: null }).then(async () => { if ((await setup()).packages.length === 1) throw new Error('kept'); }), /kept/);

  await fails(rpc(c, 'add_laundry_photo', { p_photo: 'nope' }), /did not upload/);
  await fails(put('laundry-photos', u.wash), /./); // not into someone else's folder
  const photos = [];
  for (let i = 0; i < 5; i++) { photos.push(await put('laundry-photos')); await rpc(c, 'add_laundry_photo', { p_photo: photos[i] }); }
  await fails(rpc(c, 'add_laundry_photo', { p_photo: await put('laundry-photos') }), /5 photos/);
  const docs = {};
  for (const k of first.required_documents) {
    docs[k] = await put('laundry-documents');
    await rpc(c, 'add_laundry_document', { p_kind: k, p_file: docs[k], p_file_name: `${k}.png` });
  }
  const priv = { tax_number: 'GHA-1', payout_channel: 'mobile_money', payout_provider: 'MTN', payout_name: 'Ama Owner', payout_number: '0240000000' };
  await rpc(c, 'save_laundry_private', { p: priv });
  assert.deepEqual((await setup()).missing, []);

  // Private details: only this laundry. Photos: anyone.
  for (const other of [u.maya, u.fold, u.daniel, make(env.ANON_KEY)]) {
    assert.ok((await other.storage.from('laundry-documents').download(docs.ghana_card_front)).error);
    assert.ok((await other.from('laundry_private').select()).error);
    assert.ok((await other.from('laundry_documents').select()).error);
    assert.ok((await other.from('laundry_applications').select()).error);
    assert.ok((await other.rpc('approve_laundry', { p_phone: phone })).error);
  }
  assert.equal((await u.maya.from('laundries').select().eq('id', mine)).data.length, 0);
  assert.equal((await fetch(c.storage.from('laundry-photos').getPublicUrl(photos[0]).data.publicUrl)).status, 200);

  await rpc(c, 'submit_laundry');
  await fails(rpc(c, 'submit_laundry'), /already been sent/);
  assert.match(sql('select tax_number from laundry_applications'), /GHA-1/);
  sql(`select reject_laundry('0${phone.slice(3)}', 'Tax paper is blurred')`);
  assert.equal((await setup()).private.note, 'Tax paper is blurred');
  await rpc(c, 'submit_laundry');
  sql(`select approve_laundry('0${phone.slice(3)}')`);
  assert.equal(await seen(), undefined); // approved, not open yet
  await rpc(c, 'open_laundry', { p_open: true });
  const l = await seen();
  assert.deepEqual([l.photos.length, l.packages[0].name, l.transport_fee], [5, 'Express', 500]);
  assert.equal(JSON.stringify(l).includes('GHA-1'), false);

  await rpc(c, 'remove_laundry_photo', { p_photo: photos[0] });
  await fails(rpc(c, 'remove_laundry_photo', { p_photo: photos[1] }), /at least 4/);
  await rpc(c, 'save_laundry', { p: { price_per_kg: 1300 } });
  await rpc(c, 'save_laundry_private', { p: priv }); // nothing changed
  assert.equal((await setup()).laundry.status, 'active');
  await rpc(c, 'save_laundry_private', { p: { payout_number: '0249999999' } });
  const after = await setup();
  assert.deepEqual([after.laundry.status, after.laundry.is_open], ['draft', false]);
  assert.equal(await seen(), undefined);

  await rpc(c, 'delete_my_account');
  assert.equal(sql(`select status::text || (select count(*) from laundry_private where laundry_id = l.id) from laundries l where id='${mine}'`), 'closed0');
});

test('a laundry invites a rider, who joins with the code and can only then ride', async () => {
  const c = make(env.ANON_KEY);
  const phone = `23355${Math.floor(1e6 + Math.random() * 9e6)}`;
  const local = `0${phone.slice(3)}`;
  await fails(rpc(u.fold, 'add_rider', { p_name: 'Someone', p_phone: '0200000142' }), /another kind of account/);
  await fails(rpc(u.fold, 'add_rider', { p_name: 'Someone', p_phone: '0200000160' }), /already on your list/);
  await fails(rpc(u.maya, 'add_rider', { p_name: 'Someone', p_phone: local }), /Only a laundry/);
  const code = await rpc(u.fold, 'add_rider', { p_name: 'Kwame Rider', p_phone: local });
  assert.match(code, /^\d{6}$/);

  const up = await c.auth.signUp({ phone, password: 'laundry123', options: { data: { account_type: 'rider', full_name: 'Kwame A. Rider' } } });
  assert.equal(up.error, null);
  assert.equal((await rpc(c, 'rider_home')).laundry, null);
  await fails(rpc(c, 'set_online', { p_online: true }), /Join your laundry/);
  assert.ok((await c.from('rider_invites').select()).error); // the code can't be read, only typed
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) assert.equal(await rpc(c, 'join_laundry', { p_code: wrong }), 'wrong');
  assert.equal(await rpc(c, 'join_laundry', { p_code: code }), 'expired'); // five wrong tries end it
  assert.equal((await rpc(u.fold, 'laundry_riders')).invites.find((i) => i.phone === phone).usable, false);
  const again = await rpc(u.fold, 'add_rider', { p_name: 'Kwame Rider', p_phone: local });
  assert.equal(await rpc(c, 'join_laundry', { p_code: again }), 'joined');
  await fails(rpc(c, 'join_laundry', { p_code: again }), /already ride/);
  const list = await rpc(u.fold, 'laundry_riders');
  const mine = list.riders.find((r) => r.phone === phone);
  assert.deepEqual([mine.name, mine.setup_done, list.invites.length], ['Kwame A. Rider', false, 0]);

  // Another laundry can't see or touch this rider.
  assert.equal(await rpc(u.wash, 'laundry_rider', { p_rider: mine.id }), null);
  for (const [fn, args] of [['pause_rider', { p_rider: mine.id, p_paused: true }], ['remove_rider', { p_rider: mine.id }]]) {
    await fails(rpc(u.wash, fn, args), /not one of your riders/);
    await fails(rpc(c, fn, args), /Only a laundry/);
  }

  // Setup: nothing works until every part is there.
  await fails(rpc(c, 'set_online', { p_online: true }), /Finish your setup/);
  assert.deepEqual((await rpc(c, 'rider_setup')).missing, ['photo', 'card', 'travel', 'emergency']);
  await fails(rpc(c, 'finish_rider_setup'), /every part/);
  const files = {};
  const put = async (kind, who = c) => {
    const path = `${mine.id}/${kind}-${crypto.randomUUID()}.png`;
    const { error } = await who.storage.from(kind === 'photo' ? 'rider-photos' : 'rider-documents').upload(path, PNG, { contentType: 'image/png' });
    if (error) throw new Error(error.message);
    files[kind] = path;
    return rpc(who, 'add_rider_file', { p_kind: kind, p_file: path });
  };
  await fails(put('photo', u.daniel), /./); // not into someone else's folder
  await fails(rpc(c, 'add_rider_file', { p_kind: 'photo', p_file: 'nope' }), /did not upload/);
  for (const k of ['photo', 'ghana_card_front', 'ghana_card_back']) await put(k);
  await rpc(c, 'save_rider_setup', { p: { ghana_card_number: 'gha-000000000-1', emergency_name: 'Abena Rider', emergency_phone: '0200000111', emergency_relation: 'Sister', setup_done_at: 'now' } });
  await rpc(c, 'save_rider_setup', { p: { vehicle: 'bicycle' } }); // needs no licence
  await rpc(c, 'finish_rider_setup');
  const sees = async (who, bucket, path) => !(await who.storage.from(bucket).download(path)).error;
  assert.deepEqual(await Promise.all([u.fold, u.wash, u.maya, u.daniel].map((x) => sees(x, 'rider-documents', files.ghana_card_front))), [true, false, false, false]);
  assert.deepEqual(await Promise.all([u.fold, u.wash, u.maya].map((x) => sees(x, 'rider-photos', files.photo))), [true, false, false]);
  assert.ok((await u.fold.from('rider_private').select()).error);
  assert.equal((await rpc(u.fold, 'laundry_rider', { p_rider: mine.id })).details.emergency_name, 'Abena Rider');
  await online([]);
  await rpc(c, 'set_online', { p_online: true });
  await rpc(c, 'save_rider_setup', { p: { vehicle: 'motorbike' } }); // now a licence and plate are missing
  assert.deepEqual([(await rpc(c, 'rider_home')).is_online, (await rpc(c, 'rider_home')).setup_done], [false, false]);
  await put('licence');
  await fails(rpc(c, 'finish_rider_setup'), /every part/);
  await put('insurance');
  await rpc(c, 'save_rider_setup', { p: { plate_number: 'm-20-gr 1' } });
  await rpc(c, 'finish_rider_setup');
  await rpc(c, 'set_online', { p_online: true });
  const o = await order(u.maya);
  await answer(c);
  const seen = JSON.stringify(await get(u.maya, o));
  assert.ok(seen.includes(files.photo));
  assert.equal(/emergency|plate|ghana_card/.test(seen), false);
  assert.deepEqual([await sees(u.maya, 'rider-photos', files.photo), await sees(u.maya, 'rider-documents', files.licence)], [true, false]);
  await fails(rpc(u.fold, 'remove_rider', { p_rider: mine.id }), /still has an order/);
  await fails(rpc(c, 'delete_my_account'), /finished/);
  assert.equal((await rpc(u.fold, 'laundry_rider', { p_rider: mine.id })).current[0].order_id, o);
  await rpc(u.maya, 'cancel_order', { p_order: o });
  assert.equal(await sees(u.maya, 'rider-photos', files.photo), false);
  await rpc(u.fold, 'remove_rider', { p_rider: mine.id });
  assert.equal(await sees(u.fold, 'rider-documents', files.licence), false);
  assert.equal((await rpc(c, 'rider_home')).laundry, null);
  assert.equal((await rpc(u.fold, 'laundry_riders')).riders.some((r) => r.phone === phone), false);
  await rpc(c, 'delete_my_account');
});

test('pausing a rider stops new orders only, and takes back an unanswered one', async () => {
  await online(['daniel']);
  const a = await order(u.maya); await answer(u.daniel);
  const b = await order(u.sam); // only Daniel is asked
  await rpc(u.fold, 'pause_rider', { p_rider: id.daniel, p_paused: true });
  assert.equal((await get(u.sam, b)).status, 'no_rider');
  const home = await rpc(u.daniel, 'rider_home');
  assert.deepEqual([home.is_paused, home.is_online, home.trips.length], [true, false, 1]);
  await step(u.daniel, home.trips[0].id, 'arrived'); // the order they have carries on
  await fails(rpc(u.daniel, 'set_online', { p_online: true }), /paused/);
  await rpc(u.maya, 'cancel_order', { p_order: a });
  await rpc(u.fold, 'pause_rider', { p_rider: id.daniel, p_paused: false });
  await rpc(u.daniel, 'set_online', { p_online: true });
});

test('a laundry gives a trip to another rider, until the clothes are collected', async () => {
  await online(['daniel']);
  const o = await order(u.maya); await answer(u.daniel);
  let t = (await get(u.maya, o)).trip.id;
  await rpc(u.daniel, 'submit_count', { p_trip: t, p_items: ITEMS });
  await fails(rpc(u.fold, 'move_trip', { p_trip: t }), /None of your other riders/);
  assert.equal((await get(u.maya, o)).status, 'placed'); // nothing changed
  await online(['daniel', 'esi']);
  await fails(rpc(u.wash, 'move_trip', { p_trip: t }), /not found/);
  await rpc(u.fold, 'move_trip', { p_trip: t });
  const v = await get(u.maya, o);
  assert.deepEqual([v.status, v.count_sent_at, v.asked_riders], ['requested', null, 1]);
  assert.equal(await offer(u.daniel), undefined); // not offered back to the same rider
  assert.equal(await answer(u.esi), 'accepted');
  t = (await get(u.maya, o)).trip.id;
  await rpc(u.esi, 'submit_count', { p_trip: t, p_items: ITEMS });
  await rpc(u.maya, 'confirm_count', { p_order: o, p_agree: true });
  await step(u.esi, t, 'collected');
  await fails(rpc(u.fold, 'move_trip', { p_trip: t }), /must finish/);
  await step(u.esi, t, 'done');
  assert.equal((await rpc(u.fold, 'laundry_rider', { p_rider: id.esi })).recent[0].order_id, o);
});
