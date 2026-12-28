import { Stack } from 'expo-router';
import { useColor } from '@/lib/theme';

export { ErrorBoundary } from '@/components/crash';

export default function Layout() {
  const color = useColor();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.page } }}>
      <Stack.Screen name="index" options={{ animation: 'none' }} />
      <Stack.Screen name="sales" options={{ animation: 'none' }} />
      <Stack.Screen name="riders/index" options={{ animation: 'none' }} />
    </Stack>
  );
}
