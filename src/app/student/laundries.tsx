import { Redirect, router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { LaundryPhoto } from '@/components/laundry-photo';
import { OffPill, PerKg } from '@/components/offers';
import { Rating } from '@/components/stars';
import { Loading, Screen, T } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { useDraft } from '@/lib/draft';
import { distanceKm, hours, kg, plural, priceRange } from '@/lib/format';
import { useOpenLaundries } from '@/lib/use-open-laundries';
import { useColor } from '@/lib/theme';

/** Every laundry taking orders, with the full cost of this order at each. */
export default function Laundries() {
  const color = useColor();
  const draft = useDraft();
  const { settings } = useAuth();
  const place = useProfile().hostel;
  const { data, error, reload } = useOpenLaundries();
  if (!draft.total) return <Redirect href="/student" />;
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <Screen back title="Choose a laundry"
      sub={data.length ? `${data.length === 1 ? '1 is' : `${data.length} are`} open now. Price ranges are for your ${plural(draft.total, 'item')}, about ${kg(draft.kg)}, with pickup and return.` : undefined}>
      {!data.length && <T size={17}>No laundry is open right now. Your clothes list is saved, so check again later.</T>}
      <View style={{ gap: 10 }}>
        {data.map((l) => {
          // Halls have no limit. The database checks the distance again when the order is placed.
          const far = Boolean(place?.is_private && settings && distanceKm(place, l) > settings.max_pickup_km);
          const free = l.riders_online > 0 && !far;
          const why = far ? 'Too far from your address' : 'No rider available now';
          const cost = priceRange(draft.kg, l.price_per_kg, l.transport_fee, settings?.weight_limit_percent ?? 15);
          return (
            <Pressable key={l.id} accessibilityRole="button" accessibilityState={{ disabled: !free }} disabled={!free}
              accessibilityLabel={`${l.name}, ${l.rating?.count ? `${l.rating.stars} stars, ` : ''}${l.discount ? `${l.discount.percent}% off, ` : ''}${free ? cost : why}`}
              onPress={() => router.push({ pathname: '/student/laundry/[id]', params: { id: l.id } })}
              style={({ pressed }) => ({ backgroundColor: color.soft, borderRadius: 28, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 16, opacity: !free ? 0.6 : pressed ? 0.7 : 1 })}>
              <LaundryPhoto path={l.photos[0]} name={l.name} style={{ width: 112, height: 104, borderRadius: 20 }} />
              <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
                <T size={18} weight={700}>{l.name}</T>
                <Rating rating={l.rating} />
                {l.discount && <OffPill percent={l.discount.percent} />}
                <T size={20} weight={700}>{cost}</T>
                <PerKg price={l.price_per_kg} full={l.full_price_per_kg} />
                <T size={15} tone={color.muted}>{free ? `${hours(l.wash_minutes)}, ${plural(l.riders_online, 'rider')}` : why}</T>
              </View>
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}
