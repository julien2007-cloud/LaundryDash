import { router } from 'expo-router';
import { useState } from 'react';
import { useAction, useToast } from '@/components/toast';
import { Button, Field, Screen } from '@/components/ui';
import { useAuth, useProfile } from '@/lib/auth';
import { call } from '@/lib/supabase';

export default function Name() {
  const profile = useProfile();
  const { refresh } = useAuth();
  const { busy, run } = useAction();
  const toast = useToast();
  const [name, setName] = useState(profile.full_name);
  const save = () => run('save', async () => {
    await call('change_my_name', { p_name: name });
    await refresh();
    toast('Your name is saved');
    router.back();
  });
  return (
    <Screen back title="Your name" sub={profile.role === 'laundry' ? 'The owner’s full name.' : 'As it is on your ID.'} footer={<Button title="Save" disabled={name.trim() === profile.full_name} busy={busy === 'save'} onPress={save} />}>
      <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" maxLength={100} onSubmitEditing={save} />
    </Screen>
  );
}
