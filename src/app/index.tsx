import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';

export default function Index() {
  const { profile } = useAuth();
  if (!profile) return <Redirect href="/sign-in" />;
  if (profile.role === 'rider') return <Redirect href="/rider" />;
  if (profile.role === 'laundry') return <Redirect href="/laundry" />;
  return <Redirect href="/student" />;
}
