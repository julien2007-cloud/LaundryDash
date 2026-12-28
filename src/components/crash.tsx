import { router, type ErrorBoundaryProps } from 'expo-router';
import { View } from 'react-native';
import { useColor } from '@/lib/theme';
import { Button, T } from './ui';

/** Shown in place of a page that broke, so the app does not close. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const color = useColor();
  return (
    <View style={{ flex: 1, backgroundColor: color.page, justifyContent: 'center', padding: 24, gap: 14 }}>
      <T accessibilityRole="header" size={30} weight={700}>Something went wrong</T>
      <T tone={color.muted}>This page stopped working. Your orders are safe. Try again, and tell us in Help if it keeps happening.</T>
      <T size={13} tone={color.muted} numberOfLines={3}>{error.message}</T>
      <Button title="Try again" onPress={retry} />
      <Button kind="soft" title="Go to the start" onPress={() => { router.replace('/'); retry(); }} />
    </View>
  );
}
