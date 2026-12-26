import { useEffect, useRef } from 'react';
import { Platform, Vibration } from 'react-native';
import { call } from './supabase';
import type { UnreadChat } from './types';
import { useLiveOnFocus } from './use-live';

/** Chats with messages this person has not read. The phone buzzes when one arrives. */
export function useUnreadChats() {
  const { data } = useLiveOnFocus('unread-chats', () => call<UnreadChat[]>('unread_chats'), [{ table: 'messages' }]);
  const total = data?.reduce((n, c) => n + c.unread, 0) ?? null;
  const before = useRef<number | null>(null);
  useEffect(() => {
    if (total === null) return;
    if (before.current !== null && total > before.current && Platform.OS !== 'web') Vibration.vibrate(250);
    before.current = total;
  }, [total]);
  return data ?? [];
}
