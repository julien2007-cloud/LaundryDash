import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { HoldNotice } from '@/components/help-rows';
import { useAction } from '@/components/toast';
import { Button, Card, ClothesTiles, Field, Line, Notice, P, Route, Row, Screen, T, TotalRow } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { useDraft } from '@/lib/draft';
import { cedi, cediExact, hours, idName, kg, priceRange, toItems } from '@/lib/format';
import { call } from '@/lib/supabase';

export default function Review() {
  const profile = useProfile();
  const { settings } = useAuth();
  const draft = useDraft();
  const { busy, run } = useAction();
  const [note, setNote] = useState('');
  if (!draft.choice || !draft.total) return <Redirect href="/student" />;
  const { laundry: l, service } = draft.choice;
  const blocked = settings?.require_verified_student && profile.verification?.status !== 'approved';
  const items = draft.items.filter((i) => draft.counts[i.id]).map((i) => ({ item_id: i.id, category_id: i.category_id, name: i.name, quantity: draft.counts[i.id], ordered_quantity: 0 }));

  const send = () => run('send', async () => {
    const id = await call<string>('place_order', { p_laundry: l.id, p_items: toItems(draft.counts), p_price_per_kg: service.price_per_kg, p_transport_fee: l.transport_fee, p_package: service.id, p_note: note.trim() });
    draft.replace({});
    router.dismissTo('/student');
    router.push({ pathname: '/student/order/[id]', params: { id } });
  });
  return (
    <Screen back title="Review your order" footer={<Button title="Place order" disabled={blocked || Boolean(profile.on_hold_at)} busy={busy === 'send'} onPress={send} />}>
      <HoldNotice />
      {blocked && <Notice><T weight={600}>We’re still checking your {idName(profile.verification?.id_type)}</T><T>You can place this order once it’s approved.</T></Notice>}
      <Card>
        <Route from={{ title: profile.hostel?.name ?? '', sub: 'Pickup and return' }} to={{ title: l.name, sub: `Ready about ${hours(service.wash_minutes)} after washing starts` }} />
      </Card>
      <ClothesTiles items={items} />
      <Field label="Note for the rider and laundry" placeholder="Not needed. Like: call me at the gate" value={note} onChangeText={setNote} multiline maxLength={200} />
      <Card>
        <Row label="Price per kg" value={cedi(service.price_per_kg)} />
        {l.discount && <Row label="Discount" value={`${l.discount.percent}% off, was ${cedi(service.full_price_per_kg)}`} />}
        <Row label={service.name} value={`About ${kg(draft.kg)}`} />
        <Row label="Pickup and return" value={cediExact(l.transport_fee)} />
        <Line />
        <TotalRow label="Your price" size={22} value={priceRange(draft.kg, service.price_per_kg, l.transport_fee, settings?.weight_limit_percent ?? 15)} />
      </Card>
      <P>Your order is placed when a {l.name} rider accepts. {l.name} then weighs your clothes and you pay the exact price before washing starts. If it comes out above this range, you decide before paying.</P>
    </Screen>
  );
}
