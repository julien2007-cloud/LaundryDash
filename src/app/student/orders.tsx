import { router } from 'expo-router';
import { View } from 'react-native';
import { Chevron, Line, ListRow, Loading, P, Screen, T } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { cediExact } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { OrderStatus } from '@/lib/types';
import { useLive } from '@/lib/use-live';

const LABEL = { delivered: 'Delivered', cancelled: 'Cancelled', no_rider: 'No rider available' } as Partial<Record<OrderStatus, string>>;

export default function Orders() {
  const profile = useProfile();
  const { data, error, reload } = useLive('orders', async () => {
    const r = await supabase.from('orders').select('id, order_number, status, final_price, created_at, laundry:laundries(name)').neq('status', 'no_rider').order('created_at', { ascending: false }).limit(50);
    if (r.error) throw r.error;
    return r.data as unknown as { id: string; order_number: number; status: OrderStatus; final_price: number | null; created_at: string; laundry: { name: string } }[];
  }, [{ table: 'orders', filter: `student_id=eq.${profile.id}` }]);
  if (!data) return <Loading error={error && 'We could not load your orders. Check your internet.'} onRetry={reload} />;
  return (
    <Screen back title="Your orders">
      {!data.length && <P>You haven’t ordered yet.</P>}
      <View style={{ gap: 8 }}>
        {data.map((o) => (
          <View key={o.id} style={{ gap: 8 }}>
            <ListRow title={`Order ${o.order_number}`} sub={`${o.laundry.name}, ${new Date(o.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`}
              right={<><T weight={600}>{o.final_price ? cediExact(o.final_price) : (LABEL[o.status] ?? 'In progress')}</T><Chevron /></>}
              onPress={() => router.push({ pathname: '/student/order/[id]', params: { id: o.id } })} />
            <Line />
          </View>
        ))}
      </View>
    </Screen>
  );
}
