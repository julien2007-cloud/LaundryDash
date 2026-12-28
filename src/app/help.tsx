import { router } from 'expo-router';
import { Linking, View } from 'react-native';
import { Button, callPhone, Card, Chevron, H2, Icon, ListRow, Loading, P, Pill, Screen, Square, T, type IconName } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { day, showPhone } from '@/lib/format';
import { KIND } from '@/lib/problems';
import { call } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { Contact, Problem } from '@/lib/types';
import { useLiveOnFocus } from '@/lib/use-live';

/** How to reach Laundry Express, and the reports this person sent. Open to people who can't sign in too. */
export default function Help() {
  const color = useColor();
  const { profile } = useAuth();
  const { data, error, reload } = useLiveOnFocus(`help-${profile?.id ?? 'out'}`, async () => {
    const [contact, problems] = await Promise.all([call<Contact>('support_contact'), profile ? call<Problem[]>('my_problems') : []]);
    return { contact, problems };
  }, []);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { contact: c, problems } = data;
  const way = (icon: IconName, title: string, sub: string, open: () => void) => <ListRow key={title} left={<Square bg={color.tile}><Icon name={icon} /></Square>} title={title} sub={sub} right={<Chevron />} onPress={open} />;
  const ways = [
    c.phone && way('phone', 'Call us', showPhone(c.phone), () => callPhone(c.phone)),
    c.whatsapp && way('chat', 'WhatsApp', showPhone(c.whatsapp), () => Linking.openURL(`https://wa.me/${c.whatsapp}`)),
    c.email && way('mail', 'Email us', c.email, () => Linking.openURL(`mailto:${c.email}`)),
  ].filter(Boolean);
  return (
    <Screen back title="Help" sub={profile ? 'Tell us what went wrong. We answer here in the app.' : 'We can help you get back into your account.'}
      footer={profile ? <Button title="Report a problem" onPress={() => router.push('/report')} /> : undefined}>
      {ways.length > 0 ? <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>{ways}</Card> : !profile && <P>Our phone number is not here yet. Please try again later.</P>}
      {problems.length > 0 && <H2>Your reports</H2>}
      {problems.map((p) => (
        <Card key={p.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}><T size={17} weight={700}>{KIND[p.kind]}</T><T size={15} tone={color.muted}>{p.order_number ? `Order ${p.order_number}, ` : ''}{day(p.created_at)}</T></View>
            <Pill bg={p.answer ? color.orange : color.tile}>{p.answer ? 'Answered' : 'Sent'}</Pill>
          </View>
          <T>{p.message}</T>
          {p.answer && <View style={{ backgroundColor: color.tile, borderRadius: 18, padding: 14, gap: 2 }}><T size={15} weight={700}>Laundry Express</T><T>{p.answer}</T></View>}
        </Card>
      ))}
    </Screen>
  );
}
