import { router } from 'expo-router';
import { View } from 'react-native';
import { useProfile } from '@/lib/auth';
import { useAlertCount } from '@/lib/alerts';
import { useColor } from '@/lib/theme';
import { Chevron, Icon, ListRow, Notice, RoundButton, Square, T } from './ui';

/** The bell, and the way to Account or Settings, on the first page of every role. */
export function HomeButtons({ label = 'Account', href = '/account' }: { label?: string; href?: '/account' | '/laundry/settings' }) {
  const unread = useAlertCount();
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <RoundButton icon="bell" label={unread ? `Alerts, ${unread} new` : 'Alerts'} badge={unread} onPress={() => router.push('/alerts')} />
      <RoundButton icon="user" label={label} onPress={() => router.push(href)} />
    </View>
  );
}
/** Opens a report about this order. */
export const ReportRow = ({ order }: { order: string }) =>
  <ListRow left={<Square><Icon name="help" /></Square>} title="Something wrong?" sub="Tell us about it" right={<Chevron />} onPress={() => router.push({ pathname: '/report', params: { order } })} />;

/** Shown while the founders have put this account on hold. */
export function HoldNotice() {
  const color = useColor();
  const profile = useProfile();
  if (!profile.on_hold_at) return null;
  const cannot = { student: 'place new orders', rider: 'go online', laundry: 'take new orders' }[profile.role];
  return (
    <Notice>
      <T size={17} weight={700}>Your account is on hold</T>
      <T>{`${profile.on_hold_note ? `${profile.on_hold_note.replace(/[.\s]+$/, '')}. ` : ''}You can’t ${cannot} until this is sorted out. Orders you already have go on as normal.`}</T>
      <ListRow left={<Square size={44} bg={color.page}><Icon name="help" /></Square>} title="Contact us" right={<Chevron />} onPress={() => router.push('/help')} />
    </Notice>
  );
}
