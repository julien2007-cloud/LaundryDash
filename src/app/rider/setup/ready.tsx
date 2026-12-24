import { router } from 'expo-router';
import { Face } from '@/components/private-photo';
import { useAction } from '@/components/toast';
import { Button, Card, DoneScreen, Line, ListRow, Loading, P, Row } from '@/components/ui';
import { useProfile } from '@/lib/auth';
import { showPhone } from '@/lib/format';
import { call } from '@/lib/supabase';
import { askForLocation } from '@/lib/use-rider-location';
import { useRiderSetup, VEHICLES } from '@/lib/use-rider-setup';
import { useColor } from '@/lib/theme';

export default function Ready() {
  const color = useColor();
  const profile = useProfile();
  const { data, error, reload } = useRiderSetup();
  const { busy, run } = useAction();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const online = () => run('online', async () => { await askForLocation(); await call('set_online', { p_online: true }); router.dismissTo('/rider'); });
  return (
    <DoneScreen title="You’re ready to take orders" sub={`You ride for ${data.laundry}.`}
      footer={<><Button title="Go online" busy={busy === 'online'} onPress={online} /><Button kind="soft" title="Not yet" onPress={() => router.dismissTo('/rider')} /></>}>
      <Card>
        <ListRow left={<Face size={52} bg={color.peach} name={profile.full_name} path={data.photo} />} title={profile.full_name} sub={showPhone(profile.phone)} />
        <Line />
        <Row label="Laundry" value={data.laundry ?? ''} />
        {data.vehicle && <Row label="Travels by" value={VEHICLES[data.vehicle]} />}
        {(data.vehicle === 'motorbike' || data.vehicle === 'car') && <Row label="Number plate" value={data.plate_number} />}
      </Card>
      <P>{`${data.laundry} can see that you finished.`}</P>
    </DoneScreen>
  );
}
