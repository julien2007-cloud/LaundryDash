import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LaundryPhoto } from '@/components/laundry-photo';
import { OffPill, PerKg } from '@/components/offers';
import { Rating } from '@/components/stars';
import { Back, Button, H1, Loading, P, Screen, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useDraft } from '@/lib/draft';
import { cediExact, clock, hours, kg, plural, priceRange, services, untilWords } from '@/lib/format';
import { useNow } from '@/lib/use-live';
import { useOpenLaundries } from '@/lib/use-open-laundries';
import { useColor } from '@/lib/theme';

/** One laundry: photos of the building, and what this order costs with each of its packages. */
export default function Laundry() {
  const color = useColor();
  const { id } = useLocalSearchParams<{ id: string }>();
  const draft = useDraft();
  const { settings } = useAuth();
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [shown, setShown] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const now = useNow();
  const { data, error, reload } = useOpenLaundries();
  if (!draft.total) return <Redirect href="/student" />;
  if (!data) return <Loading error={error} onRetry={reload} />;
  const l = data.find((x) => x.id === id);
  if (!l) return <Screen back title="This laundry has just closed" sub="Your clothes list is saved." footer={<Button title="Choose another laundry" onPress={() => router.dismissTo('/student/laundries')} />} />;
  const list = services(l);
  const service = list.find((x) => x.id === picked) ?? list[0];
  const free = l.riders_online > 0;
  const photo = Math.min(shown, Math.max(0, l.photos.length - 1));
  const small = (width - 32 - 4 * 8) / 5;
  return (
    <View style={{ flex: 1, backgroundColor: color.page }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 20, gap: 14 }}>
        <View>
          <LaundryPhoto path={l.photos[photo]} name={l.name} style={{ height: 260 }} />
          <View style={{ position: 'absolute', left: 16, top: inset.top + 12, borderRadius: 24, backgroundColor: color.page }}><Back /></View>
          {l.photos.length > 1 && <View style={{ position: 'absolute', right: 16, bottom: 14, borderRadius: 16, backgroundColor: color.ink, paddingHorizontal: 12, paddingVertical: 5 }}><T size={14} weight={600} tone={color.white}>{photo + 1} of {l.photos.length}</T></View>}
        </View>
        {l.photos.length > 1 && (
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: -4 }}>
            {l.photos.map((p, i) => (
              <Pressable key={p} accessibilityRole="button" accessibilityLabel={`Show photo ${i + 1}`} onPress={() => setShown(i)} style={{ borderRadius: 16, borderWidth: 2, borderColor: i === photo ? color.ink : color.page }}>
                <LaundryPhoto path={p} name={l.name} style={{ width: small - 4, height: 56, borderRadius: 13 }} />
              </Pressable>
            ))}
          </View>
        )}
        <View style={{ paddingHorizontal: 20, gap: 4 }}>
          <H1 size={30}>{l.name}</H1>
          <Rating rating={l.rating} long />
          {l.discount && <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}><OffPill percent={l.discount.percent} /><T size={15}>{`Until ${untilWords(l.discount.ends_at, now)}`}</T></View>}
          <P>{[l.address, l.opens_at && l.closes_at && `Open ${clock(l.opens_at)} to ${clock(l.closes_at)}`, free ? plural(l.riders_online, 'rider') : 'No rider available now'].filter(Boolean).join('. ')}</P>
        </View>
        <View accessibilityRole="radiogroup" style={{ gap: 8, paddingHorizontal: 16 }}>
          {list.map((x) => {
            const on = x.id === service.id;
            return (
              <Pressable key={x.id ?? 'base'} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setPicked(x.id)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 24, padding: 16, borderWidth: 2, borderColor: on ? color.ink : color.soft, backgroundColor: on ? color.page : color.soft }}>
                <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: on ? 7 : 2, borderColor: on ? color.orange : color.border, backgroundColor: color.page }} />
                <View style={{ flex: 1 }}><T weight={600}>{x.name}</T><T size={19} weight={700}>{priceRange(draft.kg, x.price_per_kg, l.transport_fee, settings?.weight_limit_percent ?? 15)}</T><PerKg price={x.price_per_kg} full={x.full_price_per_kg} /></View>
                <T size={15} tone={color.muted}>{hours(x.wash_minutes)}</T>
              </Pressable>
            );
          })}
        </View>
        <View style={{ paddingHorizontal: 20 }}><P>{`Prices are for about ${kg(draft.kg)}${l.transport_fee ? ` and include ${cediExact(l.transport_fee)} for pickup and return` : '. Pickup and return are free'}. The exact price comes after weighing and should fall in this range.`}</P></View>
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: Math.max(inset.bottom, 16) }}>
        <Button title={free ? `Choose ${l.name}` : 'No rider available now'} disabled={!free} onPress={() => { draft.choose({ laundry: l, service }); router.push('/student/review'); }} />
      </View>
    </View>
  );
}
