import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/toast';
import { fonts, Loading, Opening } from '@/components/ui';
import { AuthProvider, useAuth } from '@/lib/auth';
import { DraftProvider } from '@/lib/draft';
import { isConfigured } from '@/lib/supabase';
import { ThemeProvider, useTheme } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, fontError] = useFonts(fonts);
  if (!loaded && !fontError) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider><ToastProvider><AuthProvider><DraftProvider><Navigator /></DraftProvider></AuthProvider></ToastProvider></ThemeProvider>
    </SafeAreaProvider>
  );
}

function Navigator() {
  const { loading, error, session, profile, refresh } = useAuth();
  const { color, isDark } = useTheme();
  // The phone's own opening picture is always white. Ours follows dark mode, so change to it as soon as that is known.
  useEffect(() => { SplashScreen.hideAsync(); }, []);
  if (!isConfigured) return <Loading error="The app is not connected to Supabase yet. Follow step 3 in README.md." />;
  if (loading) return <><StatusBar style={isDark ? 'light' : 'dark'} /><Opening /></>;
  if (session && !profile) return <Loading error={error} onRetry={refresh} />;
  const role = profile?.role;
  return (
    <>
    <StatusBar style={isDark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.page } }}>
      <Stack.Screen name="index" options={{ animation: 'none' }} />
      <Stack.Protected guard={!role}><Stack.Screen name="sign-in" /><Stack.Screen name="sign-up" /></Stack.Protected>
      <Stack.Protected guard={role === 'student'}><Stack.Screen name="student" /></Stack.Protected>
      <Stack.Protected guard={role === 'rider'}><Stack.Screen name="rider" /></Stack.Protected>
      <Stack.Protected guard={role === 'laundry'}><Stack.Screen name="laundry" /></Stack.Protected>
      <Stack.Protected guard={role === 'student' || role === 'rider'}><Stack.Screen name="chat/[trip]" /></Stack.Protected>
      <Stack.Protected guard={Boolean(role)}><Stack.Screen name="account" /></Stack.Protected>
    </Stack>
    </>
  );
}
