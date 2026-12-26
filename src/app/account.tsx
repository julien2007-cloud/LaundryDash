import { router } from 'expo-router';
import { useAction } from '@/components/toast';
import { Button, Card, Chevron, ConfirmButton, DarkModeRow, H2, ListRow, P, Row, Screen } from '@/components/ui';
import { showPhone } from '@/lib/format';
import { useAuth, useProfile } from '@/lib/auth';
import { call, supabase } from '@/lib/supabase';
import type { LaundrySetup } from '@/lib/types';

const ID_STATUS = { incomplete: 'Photos needed', pending: 'Being checked', approved: 'Approved', rejected: 'Send new photos' };

export default function Account() {
  const profile = useProfile();
  const { signOut } = useAuth();
  const { busy, run } = useAction();
  const student = profile.role === 'student';

  const remove = () => run('delete', async () => {
    // Refused while an order is running, so check that before removing the files.
    const { count, error } = await supabase.from('orders').select('id', { count: 'exact', head: true }).not('status', 'in', '(delivered,cancelled,no_rider)');
    if (error) throw new Error('No connection. Check your internet and try again.');
    if (count) throw new Error('You can delete your account once your current orders are finished');
    const laundry = profile.role !== 'laundry' ? null : (await call<LaundrySetup>('laundry_setup')).laundry.id;
    const folders = laundry ? [['laundry-documents', laundry], ['laundry-photos', laundry]] : student ? [['student-ids', profile.id]] : [['rider-photos', profile.id], ['rider-documents', profile.id]];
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
  return (
    <Screen back title={profile.full_name || 'Account'} footer={<Button title="Sign out" busy={busy === 'out'} onPress={() => run('out', signOut)} />}>
      <Card>
        <Row label="Phone" value={showPhone(profile.phone)} />
        {student && profile.hostel && <Row label="Hall" value={profile.hostel.name} />}
        {student && profile.verification && <Row label={profile.verification.id_type === 'ghana_card' ? 'Ghana Card' : 'Student ID'} value={ID_STATUS[profile.verification.status]} />}
      </Card>
      <DarkModeRow />
      {student && <ListRow title="Your orders" right={<Chevron />} onPress={() => router.push('/student/orders')} />}
      {profile.role === 'rider' && <ListRow title="Your rider details" right={<Chevron />} onPress={() => router.push('/rider/setup')} />}
      <H2>Delete account</H2>
      <P>{student ? 'This removes your account and your ID photos. Past orders stay with the laundry, without your name.' : profile.role === 'rider' ? 'This removes your account, photo and ID. Your past trips stay with your laundry, without your name.' : 'This removes your account, documents and photos, and students can no longer find you.'}</P>
      <ConfirmButton title="Delete my account" confirm="Yes, delete it for good" busy={busy === 'delete'} onPress={remove} />
    </Screen>
  );
}
