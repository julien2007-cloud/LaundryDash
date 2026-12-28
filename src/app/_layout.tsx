import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ConnectionBar } from '@/components/connection-bar';
import { ToastProvider } from '@/components/toast';
import { fonts, Loading, Opening } from '@/components/ui';
import { openAlert } from '@/lib/alerts';
import { AuthProvider, useAuth } from '@/lib/auth';
import { DraftProvider } from '@/lib/draft';
import { onAlertTap } from '@/lib/push';
import { isConfigured } from '@/lib/supabase';
import { ThemeProvider, useTheme } from '@/lib/theme';

export { ErrorBoundary } from '@/components/crash';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, fontError] = useFonts(fonts);
  if (!loaded && !fontError) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider><ConnectionBar><ToastProvider><AuthProvider><DraftProvider><Navigator /></DraftProvider></AuthProvider></ToastProvider></ConnectionBar></ThemeProvider>
    </SafeAreaProvider>
  );
}

function Navigator() {
  const { loading, error, session, profile, refresh } = useAuth();
  const { color, isDark } = useTheme();
  // The phone's own opening picture is always white. Ours follows dark mode, so change to it as soon as that is known.
  useEffect(() => { SplashScreen.hideAsync(); }, []);
  const role = profile?.role;
  useEffect(() => { if (role) return onAlertTap((order, link) => openAlert(role, order, link)); }, [role]);
  if (!isConfigured) return <Loading error="The app is not connected to Supabase yet. Follow step 3 in README.md." />;
  if (loading) return <><StatusBar style={isDark ? 'light' : 'dark'} /><Opening /></>;
  if (session && !profile) return <Loading error={error} onRetry={refresh} />;
  return (
    <>
    <StatusBar style={isDark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.page } }}>
      <Stack.Screen name="index" options={{ animation: 'none' }} />
      <Stack.Protected redirectTo="index" guard={!role}><Stack.Screen name="sign-in" /><Stack.Screen name="sign-up" /><Stack.Screen name="forgot" /></Stack.Protected>
      <Stack.Protected redirectTo="index" guard={role === 'student'}><Stack.Screen name="student" /></Stack.Protected>
      <Stack.Protected redirectTo="index" guard={role === 'rider'}><Stack.Screen name="rider" /></Stack.Protected>
      <Stack.Protected redirectTo="index" guard={role === 'laundry'}><Stack.Screen name="laundry" /></Stack.Protected>
      <Stack.Protected redirectTo="index" guard={role === 'student' || role === 'rider'}><Stack.Screen name="chat/[trip]" /></Stack.Protected>
      <Stack.Protected redirectTo="index" guard={Boolean(role)}>
        <Stack.Screen name="account" /><Stack.Screen name="alerts" /><Stack.Screen name="report" />
        <Stack.Screen name="my/name" /><Stack.Screen name="my/email" /><Stack.Screen name="my/password" />
      </Stack.Protected>
    </Stack>
    </>
  );
}
