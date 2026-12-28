import { View } from 'react-native';
import { Rating, Stars } from '@/components/stars';
import { Card, Loading, P, Screen, T } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { day } from '@/lib/format';
import { call } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { LaundryRatings } from '@/lib/types';
import { useLive } from '@/lib/use-live';

export default function Reviews() {
  const color = useColor();
  const { id } = useProfile();
  const { data, error, reload } = useLive(`ratings-${id}`, () => call<LaundryRatings>('laundry_ratings'), []);
  if (!data) return <Loading error={error} onRetry={reload} />;
  return (
    <Screen back title="Your ratings" sub="Customers see only your average. The comments are for you.">
      {data.count ? <Rating rating={data} long /> : <P>No ratings yet. Customers can rate you once their clothes are back.</P>}
      <View style={{ gap: 10 }}>
        {data.ratings.map((r) => (
          <Card key={r.order_id} style={{ gap: 8 }}>
            <Stars label={`Order ${r.order_number}`} value={r.stars} size={20} />
            {r.comment ? <T>{r.comment}</T> : null}
            <T size={15} tone={color.muted}>{`Order ${r.order_number}, ${day(r.created_at)}`}</T>
          </Card>
        ))}
      </View>
    </Screen>
  );
}
