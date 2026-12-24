import { Stack } from 'expo-router';
import { useColor } from '@/lib/theme';

export default function Layout() {
  const color = useColor();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.page } }} />;
}
