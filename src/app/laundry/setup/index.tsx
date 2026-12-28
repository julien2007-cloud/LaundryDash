import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { LaundryPhoto } from '@/components/laundry-photo';
import { useAction } from '@/components/toast';
import { Button, Card, Chevron, DoneScreen, Icon, Line, ListRow, Loading, Logo, Notice, Pill, RoundButton, Row, Screen, Square, T, Tick, type IconName } from '@/components/ui';
import { cedi, cediExact, clock } from '@/lib/format';
import { call } from '@/lib/supabase';
import type { LaundrySetup, SetupStep } from '@/lib/types';
import { useLaundrySetup } from '@/lib/use-laundry-setup';
import { useColor } from '@/lib/theme';

const STEPS: [SetupStep, string, string, IconName][] = [
  ['details', 'Your laundry', 'Name, address and opening hours', 'shop'],
  ['prices', 'Prices and packages', 'Price per kg and transport', 'tag'],
  ['photos', 'Photos', '4 or 5 of your building', 'cam'],
  ['documents', 'Business documents', 'Registration and permits', 'doc'],
  ['identity', 'Tax and owner’s ID', 'Tax clearance and Ghana Card', 'id'],
  ['payout', 'Getting paid', 'Mobile money or bank', 'mob'],
];
const open = (step: SetupStep) => router.push({ pathname: '/laundry/setup/[step]', params: { step } });

export default function Setup() {
  const { data, error, reload } = useLaundrySetup();
  const [waited, setWaited] = useState(false);
  const status = data?.laundry.status;
  // Remember the wait, so approval shows as news and not as an ordinary settings page.
  if (status === 'pending' && !waited) setWaited(true);
  if (!data) return <Loading error={error} onRetry={reload} />;
  if (status === 'pending') return <Checking data={data} />;
  if (status === 'active' && waited) return <Live data={data} />;
  return <Parts data={data} reload={reload} />;
}

function Parts({ data, reload }: { data: LaundrySetup; reload: () => Promise<void> }) {
  const color = useColor();
  const { busy, run } = useAction();
  const { missing, private: p } = data;
  const active = data.laundry.status === 'active';
  const next = STEPS.find(([step]) => missing.includes(step))?.[0];
  const send = () => run('send', async () => { await call('submit_laundry'); await reload(); });
  return (
    <Screen back={active || router.canGoBack()} top={active ? undefined : <>{!router.canGoBack() && <Logo />}<RoundButton icon="user" label="Account" onPress={() => router.push('/account')} /></>}
      title={active ? 'Your laundry page' : 'Set up your laundry'}
      sub={active ? 'Change your prices, packages, hours and photos at any time.' : 'We check your documents, then customers can order from you.'}
      footer={active ? undefined : next
        ? <Button title={missing.length === STEPS.length ? 'Start' : 'Continue'} onPress={() => open(next)} />
        : <Button title="Send for approval" busy={busy === 'send'} onPress={send} />}>
      {data.laundry.status === 'rejected' && <Notice><T weight={600}>We need a change before we can approve you</T><T>{p.note || 'Please check your documents.'}</T></Notice>}
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        {STEPS.map(([step, title, sub, icon], i) => (
          <View key={step} style={{ gap: 12 }}>
            {i > 0 && <Line />}
            <ListRow left={<Square bg={color.tile}><Icon name={icon} /></Square>} title={title} sub={sub} label={`${title}, ${missing.includes(step) ? 'not finished' : 'done'}`}
              right={missing.includes(step) || active ? <Chevron /> : <Tick bg={color.ink} tone={color.white} />} onPress={() => open(step)} />
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const Checking = ({ data }: { data: LaundrySetup }) => {
  const color = useColor();
  return (
  <Screen back={router.canGoBack()} top={<>{!router.canGoBack() && <Logo />}<RoundButton icon="user" label="Account" onPress={() => router.push('/account')} /></>}
    title="We are checking your documents" sub={`Customers can’t see ${data.laundry.name} yet.`} footer={<Button title="Take orders after approval" disabled />}>
    <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
      <ListRow left={<Square bg={color.tile}><Icon name="doc" /></Square>} title="Business documents" sub="Registration and permits" right={<Pill bg={color.peach}>Checking</Pill>} />
      <Line />
      <ListRow left={<Square bg={color.tile}><Icon name="id" /></Square>} title="Tax and owner’s ID" sub="Tax clearance and Ghana Card" right={<Pill bg={color.peach}>Checking</Pill>} />
      <Line />
      <ListRow left={<Square bg={color.tile}><Icon name="shop" /></Square>} title="Your page" sub="Photos, prices and hours" right={<Tick bg={color.ink} tone={color.white} />} />
    </Card>
    <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
      <ListRow left={<Square bg={color.tile}><Icon name="bell" /></Square>} title="We will notify you" sub="If a document is not clear, we tell you what to change." />
    </Card>
  </Screen>
);
};

function Live({ data }: { data: LaundrySetup }) {
  const { busy, run } = useAction();
  const l = data.laundry;
  const start = () => run('open', async () => { await call('open_laundry', { p_open: true }); router.replace('/laundry'); });
  return (
    <DoneScreen title={`${l.name} is approved`} sub="Open now, and customers can choose you."
      footer={<><Button title="Open for orders" busy={busy === 'open'} onPress={start} /><Button kind="soft" title="Not yet" onPress={() => router.replace('/laundry')} /></>}>
      <LaundryPhoto path={data.photos[0]} name={l.name} style={{ height: 190, borderRadius: 28 }} />
      <Card>
        <Row label="Wash and fold" value={`${cedi(l.price_per_kg!)} per kg`} />
        <Row label="Transport per order" value={cediExact(l.transport_fee)} />
        <Row label="Hours" value={`${clock(l.opens_at!)} to ${clock(l.closes_at!)}`} />
      </Card>
    </DoneScreen>
  );
}
