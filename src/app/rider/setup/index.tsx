import { router } from 'expo-router';
import { View } from 'react-native';
import { useAction } from '@/components/toast';
import { Button, Card, Chevron, Icon, Line, ListRow, Loading, Logo, Notice, RoundButton, Screen, Square, T, Tick, type IconName } from '@/components/ui';
import { call } from '@/lib/supabase';
import type { RiderStep } from '@/lib/types';
import { useRiderSetup } from '@/lib/use-rider-setup';
import { useColor } from '@/lib/theme';

const STEPS: [RiderStep, string, string, IconName][] = [
  ['photo', 'Your photo', 'Customers see it', 'user'],
  ['card', 'Ghana Card', 'Number, front and back', 'id'],
  ['travel', 'How you travel', 'Motorbike, car, bicycle or on foot', 'bike'],
  ['emergency', 'Emergency contact', 'Someone we can call', 'phone'],
];
const open = (step: RiderStep) => router.push({ pathname: '/rider/setup/[step]', params: { step } });

export default function Setup() {
  return <Parts page />;
}

/** The four parts. It is the rider's home until they are done, and a page of its own from the account. */
export function Parts({ page }: { page?: boolean }) {
  const color = useColor();
  const { data, error, reload } = useRiderSetup();
  const { busy, run } = useAction();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { done, missing } = data;
  const next = STEPS.find(([step]) => missing.includes(step))?.[0];
  const finish = () => run('finish', async () => { await call('finish_rider_setup'); router.push('/rider/setup/ready'); });
  return (
    <Screen back={page} top={page ? undefined : <><Logo /><RoundButton icon="user" label="Account" onPress={() => router.push('/account')} /></>}
      title={done ? 'Your rider details' : 'Set up your account'}
      sub={done ? 'Your laundry is told when you change something.' : data.laundry ? `You joined ${data.laundry}. Add these before your first order.` : 'Add these before your first order.'}
      footer={done || !data.laundry ? undefined : next ? <Button title={missing.length === STEPS.length ? 'Start' : 'Continue'} onPress={() => open(next)} />
        : <Button title="Finish" busy={busy === 'finish'} onPress={finish} />}>
      {!done && !next && <Notice><T weight={600}>Everything is here. Tap Finish to start taking orders.</T></Notice>}
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        {STEPS.map(([step, title, sub, icon], i) => (
          <View key={step} style={{ gap: 12 }}>
            {i > 0 && <Line />}
            <ListRow left={<Square bg={color.tile}><Icon name={icon} /></Square>} title={title} sub={sub} label={`${title}, ${missing.includes(step) ? 'not finished' : 'done'}`}
              right={missing.includes(step) || done ? <Chevron /> : <Tick bg={color.ink} tone={color.white} />} onPress={() => open(step)} />
          </View>
        ))}
      </Card>
      <T tone={color.muted}>Customers see only your name, phone number and photo. The rest is for your laundry and Laundry Express.</T>
    </Screen>
  );
}
