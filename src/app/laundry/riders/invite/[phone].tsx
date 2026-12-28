import { router, useLocalSearchParams } from 'expo-router';
import { Linking, Platform } from 'react-native';
import { useAction } from '@/components/toast';
import { BigNumber, Button, Card, ConfirmButton, ListRow, Loading, Notice, Screen, Square, T } from '@/components/ui';
import { firstName, showPhone } from '@/lib/format';
import { call } from '@/lib/supabase';
import { useRiders } from '@/lib/use-riders';
import { useColor } from '@/lib/theme';

const list = () => router.dismissTo('/laundry/riders');

export default function Invite() {
  const color = useColor();
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { data, error, reload } = useRiders();
  const { busy, run } = useAction();
  if (!data) return <Loading error={error} onRetry={reload} />;
  const i = data.invites.find((x) => x.phone === phone);
  if (!i) {
    const joined = data.riders.find((r) => r.phone === phone);
    return <Screen back={list} title={joined ? `${firstName(joined.name)} has joined` : 'This invite is closed'} sub={joined ? 'They add their photo and ID next. Then they can go online for you.' : undefined} footer={<Button title="Back to my riders" onPress={list} />} />;
  }
  const name = firstName(i.name);
  // Opens a text message to the rider. The laundry checks it and presses send.
  const send = () => run('send', () => {
    const body = encodeURIComponent(`Sign up as a rider in the Laundry Express app with this phone number. Your invite code is ${i.code}.`);
    return Linking.openURL(`sms:+${i.phone}${Platform.OS === 'ios' ? '&' : '?'}body=${body}`);
  });
  const renew = () => run('new', async () => { await call('add_rider', { p_name: i.name, p_phone: i.phone }); await reload(); });
  const cancel = () => run('cancel', async () => { await call('cancel_invite', { p_invite: i.id }); list(); });
  return (
    <Screen back={list} title={i.usable ? `Give ${name} this code` : `${name} needs a new code`}
      sub={i.usable ? `It works once, until ${new Date(i.expires_at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.` : undefined}
      footer={<>{i.usable && <Button title="Send code by SMS" busy={busy === 'send'} onPress={send} />}<Button kind={i.usable ? 'soft' : 'primary'} title="New code" busy={busy === 'new'} onPress={renew} /><ConfirmButton title="Cancel invite" confirm="Yes, cancel this invite" busy={busy === 'cancel'} onPress={cancel} /></>}>
      {i.usable ? <BigNumber label="Invite code" n={i.code} /> : <Notice><T>The old code ran out, or was typed wrong 5 times.</T></Notice>}
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        {[`${name} signs up as a rider with ${showPhone(i.phone)}`, 'Enters this code', 'Adds a photo, Ghana Card and how they travel'].map((text, n) => (
          <ListRow key={text} left={<Square bg={color.tile} size={44}>{n + 1}</Square>} title={text} />
        ))}
      </Card>
    </Screen>
  );
}
