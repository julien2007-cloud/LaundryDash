import Constants from 'expo-constants';
import { router } from 'expo-router';
import { HoldNotice } from '@/components/help-rows';
import { OffersSwitch } from '@/components/offers';
import { useAction } from '@/components/toast';
import { Button, Card, Chevron, ConfirmButton, DarkModeRow, H2, Icon, Line, ListRow, P, Row, Screen, Square, T, type IconName } from '@/components/ui';
import { showPhone } from '@/lib/format';
import { useAuth, useProfile } from '@/lib/auth';
import { call, supabase } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import type { LaundrySetup } from '@/lib/types';

const ID_STATUS = { incomplete: 'Photos needed', pending: 'Being checked', approved: 'Approved', rejected: 'Send new photos' };

export default function Account() {
  const color = useColor();
  const profile = useProfile();
  const { signOut, settings } = useAuth();
  const { busy, run } = useAction();
  const student = profile.role === 'student';

  const remove = () => run('delete', async () => {
    // Refused while an order is running, so check that before removing the files.
    const { count, error } = await supabase.from('orders').select('id', { count: 'exact', head: true }).not('status', 'in', '(delivered,cancelled,no_rider)');
    if (error) throw new Error('No connection. Check your internet and try again.');
    if (count) throw new Error('You can delete your account once your current orders are finished');
    const laundry = profile.role !== 'laundry' ? null : (await call<LaundrySetup>('laundry_setup')).laundry.id;
    const folders = laundry ? [['laundry-documents', laundry], ['laundry-photos', laundry]] : student ? [['student-ids', profile.id]] : [['rider-photos', profile.id], ['rider-documents', profile.id]];
    folders.push(['problem-photos', profile.id]);
    for (const [name, folder] of folders) {
      const bucket = supabase.storage.from(name);
      const { data } = await bucket.list(folder);
      if (!data?.length) continue;
      const gone = await bucket.remove(data.map((f) => `${folder}/${f.name}`));
      if (gone.error) throw new Error('We could not remove your files. Please try again');
    }
    await call('delete_my_account');
    await supabase.auth.signOut({ scope: 'local' });
  });
  // A name that was checked with an ID stays as it is.
  const named = student && (profile.verification?.status === 'pending' || profile.verification?.status === 'approved');
  const row = (icon: IconName, title: string, sub: string | undefined, open: () => void) => <ListRow left={<Square bg={color.tile}><Icon name={icon} /></Square>} title={title} sub={sub} right={<Chevron />} onPress={open} />;
  return (
    <Screen back title={profile.full_name || 'Account'} footer={<Button title="Sign out" busy={busy === 'out'} onPress={() => run('out', signOut)} />}>
      <HoldNotice />
      <Card>
        <Row label="Phone" value={showPhone(profile.phone)} />
        {student && profile.hostel && <Row label={profile.is_student ? 'Hall' : 'Pickup place'} value={profile.hostel.name} />}
        {student && profile.verification?.email_verified_at && <Row label="Student email" value="Confirmed" />}
        {student && profile.verification && <Row label={profile.verification.id_type === 'ghana_card' ? 'Ghana Card' : 'Student ID'} value={ID_STATUS[profile.verification.status]} />}
      </Card>
      <DarkModeRow />
      {student && <OffersSwitch title="Discount alerts on this phone" />}
      {student && profile.hostel && <ListRow title={profile.is_student ? 'Change your hall' : 'Change your pickup place'} right={<Chevron />} onPress={() => router.push('/student/place')} />}
      {student && profile.is_student && settings?.require_student_email && !profile.verification?.email_verified_at && <ListRow title="Confirm your student email" right={<Chevron />} onPress={() => router.push('/student/email')} />}
      {student && <ListRow title="Your orders" right={<Chevron />} onPress={() => router.push('/student/orders')} />}
      {profile.role === 'rider' && <ListRow title="Your rider details" right={<Chevron />} onPress={() => router.push('/rider/setup')} />}
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        {!named && <>{row('user', 'Your name', undefined, () => router.push('/my/name'))}<Line /></>}
        {row('mail', 'Email for your password', profile.recovery_email ?? (profile.verification?.email_verified_at ? 'Your student email' : 'Add one, in case you forget it'), () => router.push('/my/email'))}
        <Line />
        {row('lock', 'Change your password', undefined, () => router.push('/my/password'))}
      </Card>
      <Card style={{ paddingVertical: 14, paddingHorizontal: 16 }}>
        {row('help', 'Help', 'Contact us or report a problem', () => router.push('/help'))}
        <Line />
        {row('doc', 'Terms', undefined, () => router.push('/terms'))}
        <Line />
        {row('doc', 'Privacy', 'What we keep and who sees it', () => router.push('/privacy'))}
      </Card>
      <H2>Delete account</H2>
      <P>{student ? 'This removes your account and your ID photos and address. Past orders stay with the laundry, without your name.' : profile.role === 'rider' ? 'This removes your account, photo and ID. Your past trips stay with your laundry, without your name.' : 'This removes your account, documents and photos, and customers can no longer find you.'}</P>
      <ConfirmButton title="Delete my account" confirm="Yes, delete it for good" busy={busy === 'delete'} onPress={remove} />
      <T size={13} center tone={color.muted}>Laundry Express {Constants.expoConfig?.version}</T>
    </Screen>
  );
}
