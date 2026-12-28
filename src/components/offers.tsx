import { router } from 'expo-router';
import { View } from 'react-native';
import { useAuth, useProfile } from '@/lib/auth';
import { useDraft } from '@/lib/draft';
import { cedi, distanceKm, untilWords } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { OpenLaundry } from '@/lib/types';
import { useNow } from '@/lib/use-live';
import { useOpenLaundries } from '@/lib/use-open-laundries';
import { useAction, useToast } from './toast';
import { Between, Card, Chevron, Icon, Line, ListRow, Pill, Square, T, Toggle } from './ui';

/** The switch for discount alerts that pop up on the phone. They always show in Alerts. */
export function OffersSwitch({ title }: { title: string }) {
  const { refresh } = useAuth();
  const { id, offers_on_phone: on } = useProfile();
  const { busy, run } = useAction();
  const change = (next: boolean) => run('offers', async () => {
    const { error } = await supabase.from('profiles').update({ offers_on_phone: next }).eq('id', id);
    if (error) throw new Error('No connection. Check your internet and try again.');
    await refresh();
  });
  return <Between><View style={{ flex: 1 }}><T weight={600}>{title}</T></View><Toggle on={on} label={title} disabled={busy === 'offers'} onChange={change} /></Between>;
}

/** On the customer's first page: the open laundries with a discount right now. */
export function Offers() {
  const color = useColor();
  const now = useNow();
  const toast = useToast();
  const { settings } = useAuth();
  const { hostel: place, offers_on_phone } = useProfile();
  const { total } = useDraft();
  const { data } = useOpenLaundries();
  const list = (data ?? []).filter((l) => l.discount && Date.parse(l.discount.ends_at) > now
    && !(place?.is_private && settings && distanceKm(place, l) > settings.max_pickup_km)).sort((a, b) => b.discount!.percent - a.discount!.percent);
  if (!list.length) return null;
  const open = (l: OpenLaundry) => {
    if (total) router.push({ pathname: '/student/laundry/[id]', params: { id: l.id } });
    else toast(`Add your clothes first, then choose ${l.name}`);
  };
  return (
    <Card bg={color.peach} style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
      {list.slice(0, 3).map((l) => (
        <ListRow key={l.id} left={<Square bg={color.page}><Icon name="tag" /></Square>} title={`${l.discount!.percent}% off at ${l.name}`} sub={`Until ${untilWords(l.discount!.ends_at, now)}`} right={<Chevron />} onPress={() => open(l)} />
      ))}
      {list.length > 3 && <T size={15}>{`${list.length - 3} more in the list of laundries`}</T>}
      {!offers_on_phone && <><Line /><OffersSwitch title="Tell me about discounts on this phone" /></>}
    </Card>
  );
}

/** The price per kg, with the normal price crossed out while there is a discount. */
export function PerKg({ price, full }: { price: number; full: number }) {
  const color = useColor();
  if (price === full) return <T size={15} tone={color.muted}>{cedi(price)} per kg</T>;
  return (
    <T size={15} tone={color.muted} accessibilityLabel={`${cedi(price)} per kg, normally ${cedi(full)}`}>
      <T size={15} tone={color.muted} style={{ textDecorationLine: 'line-through' }}>{cedi(full)}</T>{` ${cedi(price)} per kg`}
    </T>
  );
}
export const OffPill = ({ percent }: { percent: number }) => {
  const color = useColor();
  return <View style={{ alignSelf: 'flex-start', marginVertical: 4 }}><Pill bg={color.orange}>{`${percent}% off`}</Pill></View>;
};
