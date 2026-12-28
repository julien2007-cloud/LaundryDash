import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { connection } from '@/lib/supabase';
import { useColor } from '@/lib/theme';
import { T } from './ui';

/** Says so above every page while the phone has no internet, and keeps trying until it is back. */
export function ConnectionBar({ children }: { children: ReactNode }) {
  const color = useColor();
  const inset = useSafeAreaInsets();
  const online = useSyncExternalStore(connection.watch, connection.online, connection.online);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (online) return;
    // One failed request is not a lost connection, so check again before saying so.
    const first = setTimeout(async () => { if (!(await connection.check())) setShown(true); }, 1500);
    const again = setInterval(connection.check, 5000);
    return () => { clearTimeout(first); clearInterval(again); setShown(false); };
  }, [online]);
  const off = shown && !online;
  return (
    <View style={{ flex: 1, backgroundColor: color.page }}>
      {off && (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ backgroundColor: color.raise, paddingTop: inset.top + 8, paddingBottom: 10, paddingHorizontal: 16 }}>
          <T size={15} weight={600} center tone={color.onRaise}>No internet. We’re trying to connect again.</T>
        </View>
      )}
      <SafeAreaInsetsContext value={off ? { ...inset, top: 0 } : inset}><View style={{ flex: 1 }}>{children}</View></SafeAreaInsetsContext>
    </View>
  );
}
