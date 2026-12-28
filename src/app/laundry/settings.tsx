import { router } from 'expo-router';
import { Card, Chevron, DarkModeRow, Icon, Line, ListRow, Loading, Screen, Square } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { cedi } from '@/lib/format';
import { useLaundryHome } from '@/lib/use-laundry-home';
import { useColor } from '@/lib/theme';

export default function LaundrySettings() {
  const color = useColor();
  const profile = useProfile();
  const { data, error, reload } = useLaundryHome(profile.id);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { laundry: l } = data;
  return (
    <Screen back title="Settings">
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        <ListRow left={<Square bg={color.tile}><Icon name="tag" /></Square>} title="Prices and packages" sub={`Now ${cedi(l.price_per_kg!)} per kg`} right={<Chevron />}
          onPress={() => { router.push('/laundry/setup'); router.push({ pathname: '/laundry/setup/[step]', params: { step: 'prices' } }); }} />
        <Line />
        <ListRow left={<Square bg={color.tile}><Icon name="shop" /></Square>} title="Your laundry page" sub="Photos, hours, documents and payout" right={<Chevron />} onPress={() => router.push('/laundry/setup')} />
        <Line />
        <ListRow left={<Square bg={color.tile}><Icon name="star" /></Square>} title="Your ratings" sub="What customers say" right={<Chevron />} onPress={() => router.push('/laundry/reviews')} />
      </Card>
      <DarkModeRow />
      <ListRow title="Account, help and sign out" right={<Chevron />} onPress={() => router.push('/account')} />
    </Screen>
  );
}
