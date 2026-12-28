import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, FlatList, Keyboard, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Face } from '@/components/private-photo';
import { useAction } from '@/components/toast';
import { Back, Button, callPhone, fieldText, ListRow, Loading, RoundButton, T } from '@/components/ui';
import { firstName, showPhone, time } from '@/lib/format';
import { call } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import type { Chat, ChatMessage } from '@/lib/types';
import { useLive } from '@/lib/use-live';

/** The customer and the rider on their order. Both sides use this screen. */
export default function ChatScreen() {
  const { trip } = useLocalSearchParams<{ trip: string }>();
  const { color, isDark } = useTheme();
  const inset = useSafeAreaInsets();
  const { busy, run } = useAction();
  const [text, setText] = useState('');
  /** A message on its way, shown at once. `after` is the last message before it. */
  const [sending, setSending] = useState<{ body: string; after: number } | null>(null);
  const [typing, setTyping] = useState(false);
  const [menu, setMenu] = useState(false);
  const { data: chat, error, reload } = useLive(`chat-${trip}`,
    () => call<Chat>('get_chat', { p_trip: trip, p_seen: AppState.currentState === 'active' }), [{ table: 'messages', filter: `trip_id=eq.${trip}` }]);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setTyping(true)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))];
    return () => subs.forEach((x) => x.remove());
  }, []);

  if (!chat) return <Loading error={error} onRetry={reload} />;
  const { messages } = chat;
  const them = chat.name ?? (chat.with_rider ? 'Your rider' : 'Customer');
  const phone = chat.phone;
  const lastMine = messages.findLast((m) => m.mine)?.id;
  const arrived = sending && messages.some((m) => m.mine && m.id > sending.after);
  const shown: (ChatMessage & { waiting?: boolean })[] = messages.toReversed();
  if (sending && !arrived) shown.unshift({ id: 0, mine: true, body: sending.body, at: '', seen: false, waiting: true });

  const body = text.trim();
  const send = () => run('send', async () => {
    setSending({ body, after: messages.at(-1)?.id ?? 0 });
    setText('');
    try {
      await call('send_message', { p_trip: trip, p_body: body });
      await reload();
    } catch (e) {
      setText((now) => now || body); // nothing typed is lost
      throw e;
    } finally {
      setSending(null);
    }
  });

  const stop = (p_on: boolean) => run('stop', async () => { await call('block_chat', { p_trip: trip, p_on }); setMenu(false); await reload(); });
  const choice = (title: string, onPress: () => void) => <Pressable key={title} accessibilityRole="button" onPress={onPress} style={{ minHeight: 48, justifyContent: 'center' }}><T weight={600} style={{ textDecorationLine: 'underline' }}>{title}</T></Pressable>;
  const over = <T center tone={color.muted}>{chat.open ? `${firstName(them)} stopped the messages. You can still call.` : 'This trip is over, so the chat is closed.'}</T>;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: color.page }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: inset.top + 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderColor: color.line }}>
        <Back />
        <View style={{ flex: 1, minWidth: 0 }}>
          <ListRow left={<Face size={44} name={them} path={chat.photo} />} title={them} sub={chat.with_rider ? `Your rider, order ${chat.order_number}` : `Order ${chat.order_number}`} />
        </View>
        {phone && <RoundButton icon="phone" dark label={`Call ${them} on ${showPhone(phone)}`} onPress={() => callPhone(phone)} />}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 24, paddingHorizontal: 16 }}>
        {!menu ? choice('Problem with these messages?', () => setMenu(true)) : (
          <>
            {choice('Report', () => router.push({ pathname: '/report', params: { trip } }))}
            {chat.open && choice(chat.stopped_by_me ? 'Allow messages' : 'Stop messages', () => stop(!chat.stopped_by_me))}
            {choice('Close', () => setMenu(false))}
          </>
        )}
      </View>
      {shown.length ? (
        <FlatList inverted data={shown} keyExtractor={(m) => String(m.id)} keyboardShouldPersistTaps="handled" style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 16, gap: 10 }}
          renderItem={({ item: m }) => (
            <View accessible accessibilityLabel={`${m.mine ? 'You' : them}: ${m.body}${m.waiting ? ', sending' : `, ${time(m.at)}`}`} style={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '82%', gap: 4, opacity: m.waiting ? 0.6 : 1 }}>
              <View style={{ backgroundColor: m.mine ? color.ink : color.soft, borderRadius: 22, borderBottomRightRadius: m.mine ? 6 : 22, borderBottomLeftRadius: m.mine ? 22 : 6, paddingHorizontal: 16, paddingVertical: 11 }}>
                <T size={17} tone={m.mine ? color.white : color.ink}>{m.body}</T>
              </View>
              <T size={13} tone={color.muted} style={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', paddingHorizontal: 6 }}>{m.waiting ? 'Sending' : m.id === lastMine && m.seen ? `${time(m.at)}, seen` : time(m.at)}</T>
            </View>
          )} />
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', padding: 32, gap: 6 }}>
          <T size={18} weight={700} center>{chat.open ? `Message ${firstName(them)}` : 'No messages'}</T>
          {chat.open && <T center tone={color.muted}>{chat.with_rider ? 'Tell them where to meet you, or ask how far away they are.' : 'Tell them you’ve arrived, or ask where to meet.'}</T>}
        </View>
      )}
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: typing ? 10 : Math.max(inset.bottom, 16) }}>
        {chat.open && chat.stopped_by_me ? (
          <Button kind="soft" title="You stopped the messages. Allow them" busy={busy === 'stop'} onPress={() => stop(false)} />
        ) : chat.open && !chat.stopped ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <TextInput accessibilityLabel="Message" placeholder="Write a message" placeholderTextColor={color.placeholder} selectionColor={color.orange} keyboardAppearance={isDark ? 'dark' : 'light'}
              value={text} onChangeText={setText} multiline maxLength={500}
              onKeyPress={(e) => { // a computer keyboard: Enter sends, Shift and Enter starts a new line
                const key = e.nativeEvent as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && key.key === 'Enter' && !key.shiftKey) { e.preventDefault(); if (body && !busy) send(); }
              }}
              style={[fieldText, { flex: 1, minWidth: 0, minHeight: 48, maxHeight: 130, borderRadius: 24, backgroundColor: color.soft, color: color.ink, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12 }]} />
            <RoundButton icon="send" dark label="Send" disabled={!body || busy !== null} onPress={send} />
          </View>
        ) : over}
      </View>
    </KeyboardAvoidingView>
  );
}
