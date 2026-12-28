import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { LaundryTabs } from '@/components/laundry-tabs';
import { Face } from '@/components/private-photo';
import { Between, Chevron, H1, H2, Icon, ListRow, Loading, P, Pill, Screen, Square, T } from '@/components/ui';
import { initials } from '@/lib/format';
import type { LaundryRider } from '@/lib/types';
import { doing, useRiders } from '@/lib/use-riders';
import { useColor } from '@/lib/theme';

export default function MyRiders() {
  const color = useColor();
  const { data, error, reload } = useRiders();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { riders, invites } = data;
  const online = riders.filter((r) => r.is_online);
  const away = riders.filter((r) => !r.is_online);
  const row = (r: LaundryRider) => (
    <ListRow key={r.id} title={r.name} sub={doing(r)} label={`${r.name}, ${doing(r)}`} onPress={() => router.push({ pathname: '/laundry/riders/[id]', params: { id: r.id } })}
      left={<View><Face size={52} name={r.name} path={r.photo} bg={r.is_online ? color.peach : color.soft} />{r.is_online && <View style={{ position: 'absolute', right: -3, bottom: -3, width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: color.page, backgroundColor: color.orange }} />}</View>}
      right={<>{r.is_paused ? <Pill bg={color.soft}>Paused</Pill> : !r.setup_done && <Pill bg={color.soft}>Setting up</Pill>}<Chevron /></>} />
  );
  return (
    <Screen footer={<LaundryTabs at="riders" />}>
      <Between>
        <View style={{ flex: 1, gap: 4 }}><H1>My riders</H1><P>{riders.length ? `${online.length} of ${riders.length} ${online.length === 1 ? 'is' : 'are'} online` : 'They collect and return your orders'}</P></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Add rider" onPress={() => router.push('/laundry/riders/add')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderRadius: 24, paddingHorizontal: 18, backgroundColor: color.orange, opacity: pressed ? 0.8 : 1 })}>
          <Icon name="plus" size={18} tone={color.onOrange} /><T weight={600} tone={color.onOrange}>Add rider</T>
        </Pressable>
      </Between>
      {!riders.length && !invites.length && <T size={17}>Customers can’t order from you until you have a rider online. Add your first one.</T>}
      {riders.some((r) => r.current.length) && <ListRow left={<Square size={52} bg={color.peach}><Icon name="pin" /></Square>} title="Riders on the map" sub="See who is out and when they’re back" label="See your riders on the map" right={<Chevron />} onPress={() => router.push('/laundry/riders/map')} />}
      {online.length > 0 && <View style={{ gap: 6 }}><H2>Online</H2>{online.map(row)}</View>}
      {away.length > 0 && <View style={{ gap: 6 }}><H2>Not taking orders</H2>{away.map(row)}</View>}
      {invites.length > 0 && (
        <View style={{ gap: 6 }}>
          <H2>Invited</H2>
          {invites.map((i) => (
            <ListRow key={i.id} left={<Square size={52}>{initials(i.name)}</Square>} title={i.name} sub={i.usable ? 'Has not joined yet' : 'Needs a new code'} label={`${i.name}, invited`}
              right={<><Pill bg={color.soft}>{i.usable ? 'Invited' : 'Expired'}</Pill><Chevron /></>} onPress={() => router.push({ pathname: '/laundry/riders/invite/[phone]', params: { phone: i.phone } })} />
          ))}
        </View>
      )}
    </Screen>
  );
}
