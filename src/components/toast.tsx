import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from './ui';
import { useColor } from '@/lib/theme';

const Context = createContext<(message: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const color = useColor();
  const [message, setMessage] = useState<string | null>(null);
  const inset = useSafeAreaInsets();
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(t);
  }, [message]);
  return (
    <Context value={setMessage}>
      {children}
      {message && (
        <View style={{ position: 'absolute', left: 16, right: 16, top: inset.top + 8 }}>
          <Pressable accessibilityRole="alert" accessibilityLiveRegion="assertive" onPress={() => setMessage(null)} style={{ backgroundColor: color.raise, borderRadius: 20, padding: 18 }}>
            <T weight={600} tone={color.onRaise}>{message}</T>
          </Pressable>
        </View>
      )}
    </Context>
  );
}
export const useToast = () => use(Context);

/** Runs one action at a time, shows a spinner while it works and a message if it fails. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const run = useCallback(async (name: string, action: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(name);
    toast(''); // clears the last message
    try { await action(); } catch (e) { toast((e as Error).message); }
    running.current = false;
    setBusy(null);
  }, [toast]);
  return { busy, run };
}
