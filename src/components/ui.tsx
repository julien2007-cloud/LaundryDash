import {
  Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold, Figtree_400Regular,
} from '@expo-google-fonts/figtree';
import { router, useNavigation } from 'expo-router';
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type ScrollViewInstance, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { firstName, initials, itemCount, plural, showPhone, time } from '@/lib/format';
import { useNow } from '@/lib/use-live';
import type { Channel, IdType, Item } from '@/lib/types';
import { CLOTHES, ICONS, LOGO_MARK } from './drawings';
import { SheetTheme, useColor, useTheme } from '@/lib/theme';

export const fonts = { Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold };
const face = { 400: 'Figtree_400Regular', 500: 'Figtree_500Medium', 600: 'Figtree_600SemiBold', 700: 'Figtree_700Bold' } as const;
type Weight = keyof typeof face;

// ── Text ──
type TProps = TextProps & { size?: number; weight?: Weight; tone?: string; center?: boolean };
export function T({ size = 16, weight = 400, tone, center, style, ...rest }: TProps) {
  const color = useColor();
  return (
    <Text
      maxFontSizeMultiplier={1.3}
      {...rest}
      style={[{ fontFamily: face[weight], fontSize: size, color: tone ?? color.ink, lineHeight: Math.round(size * (size > 24 ? 1.15 : 1.38)), letterSpacing: size > 24 ? -size * 0.025 : 0, textAlign: center ? 'center' : undefined }, style as StyleProp<TextStyle>]}
    />
  );
}
export const H1 = ({ children, size = 34 }: { children: ReactNode; size?: number }) => <T accessibilityRole="header" size={size} weight={700}>{children}</T>;
export const H2 = ({ children }: { children: ReactNode }) => <T accessibilityRole="header" size={18} weight={700}>{children}</T>;
export const P = ({ children }: { children: ReactNode }) => {
  const color = useColor();
  return <T tone={color.muted}>{children}</T>;
};

// ── Drawings ──
export type IconName = keyof typeof ICONS;
export function Icon({ name, size = 24, tone, width = 2, fill = 'none' }: { name: IconName; size?: number; tone?: string; width?: number; fill?: string }) {
  const color = useColor();
  const xml = `<svg viewBox="0 0 24 24" fill="${fill}" stroke="${tone ?? color.ink}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
}
export function Cloth({ category, size = 36 }: { category: number; size?: number }) {
  const color = useColor();
  const drawing = (CLOTHES[category - 1] ?? CLOTHES[0]).replaceAll('#3A3B41', color.cloth).replaceAll('#222328', color.clothShade);
  return <SvgXml xml={`<svg viewBox="0 0 80 80">${drawing}</svg>`} width={size} height={size} />;
}
export function Mark({ size = 32 }: { size?: number }) {
  const color = useColor();
  return <SvgXml xml={`<svg viewBox="0 0 100 100">${LOGO_MARK.replaceAll('#141416', color.ink)}</svg>`} width={size} height={size} />;
}
export const Logo = () => (
  <View accessible accessibilityLabel="Laundry Express" style={s.logo}><Mark /><T size={21} weight={700} numberOfLines={1} adjustsFontSizeToFit style={{ letterSpacing: -0.7, flexShrink: 1 }}>Laundry Express</T></View>
);
/** The first thing people see, while their account loads. */
export function Opening() {
  const color = useColor();
  return (
    <View accessible accessibilityLabel="Laundry Express is opening" style={[s.fill, { backgroundColor: color.page, alignItems: 'center', justifyContent: 'center', gap: 4 }]}>
      <Mark size={168} /><T size={36} weight={700} center style={{ letterSpacing: -1.4 }}>Laundry Express</T>
    </View>
  );
}
export function Square({ children, bg, size = 48 }: { children: ReactNode; bg?: string; size?: number }) {
  const color = useColor();
  return (
    <View style={{ width: size, height: size, borderRadius: 16, backgroundColor: bg ?? color.soft, alignItems: 'center', justifyContent: 'center' }}>
      {typeof children === 'string' || typeof children === 'number' ? <T weight={700} tone={bg === color.orange ? color.onOrange : color.ink}>{children}</T> : children}
    </View>
  );
}

// ── Buttons ──
type ButtonProps = { title: string; onPress?: () => unknown; kind?: 'primary' | 'soft'; busy?: boolean; disabled?: boolean; label?: string; style?: StyleProp<ViewStyle> };
export function Button({ title, onPress, kind = 'primary', busy, disabled, label, style }: ButtonProps) {
  const color = useColor();
  const off = disabled || busy;
  const dark = kind === 'primary' && !disabled;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled: off, busy }}
      disabled={off} onPress={onPress}
      style={({ pressed }) => [s.button, { backgroundColor: dark ? color.ink : color.soft, opacity: pressed ? 0.8 : 1 }, style]}
    >
      {busy ? <ActivityIndicator color={dark ? color.white : color.ink} />
        : <T size={17} weight={600} center tone={dark ? color.white : disabled ? color.muted : color.ink}>{title}</T>}
    </Pressable>
  );
}
/** Asks once more before doing something that can't be undone. */
export function ConfirmButton({ confirm, ...props }: ButtonProps & { confirm: string }) {
  const [sure, setSure] = useState(false);
  return <Button kind="soft" {...props} title={sure ? confirm : props.title} label={undefined} onPress={() => (sure ? props.onPress?.() : setSure(true))} />;
}
/** `badge` is a small number on the corner, like unread messages. */
export function RoundButton({ icon, label, onPress, dark, size = 48, badge, disabled }: { icon: IconName; label: string; onPress: () => void; dark?: boolean; size?: number; badge?: number; disabled?: boolean }) {
  const color = useColor();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={(48 - size) / 2}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, backgroundColor: dark && !disabled ? color.ink : color.soft, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <Icon name={icon} size={Math.round(size * 0.46)} tone={disabled ? color.muted : dark ? color.white : color.ink} />
      {badge ? <View style={[s.badge, { backgroundColor: color.orange }]}><T size={13} weight={700} tone={color.onOrange} maxFontSizeMultiplier={1}>{badge > 9 ? '9+' : badge}</T></View> : null}
    </Pressable>
  );
}
export const Back = ({ onPress }: { onPress?: () => void }) =>
  <RoundButton icon="back" label="Back" onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} />;
export function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }) {
  const color = useColor();
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on, disabled }} disabled={disabled}
      onPress={() => onChange(!on)} hitSlop={6} style={[s.toggle, { backgroundColor: on ? color.orange : color.border, alignItems: on ? 'flex-end' : 'flex-start' }]}>
      <View style={s.knob} />
    </Pressable>
  );
}
export function DarkModeRow() {
  const { isDark, setDark } = useTheme();
  return <ListRow left={<Square><Icon name="moon" /></Square>} title="Dark mode" right={<Toggle on={isDark} label="Dark mode" onChange={setDark} />} />;
}

// ── Layout ──
/** Lets a field ask its screen to scroll it above the keyboard. */
const Reveal = createContext<() => void>(() => {});
type ScreenProps = { title?: string; sub?: string; top?: ReactNode; back?: boolean | (() => void); children?: ReactNode; footer?: ReactNode; onRefresh?: () => void };
export function Screen({ title, sub, top, back, children, footer }: ScreenProps) {
  const color = useColor();
  const inset = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const [typing, setTyping] = useState(false);
  const navigation = useNavigation();
  const reveal = useCallback(() => {
    if (Platform.OS === 'web') return; // no on-screen keyboard to clear
    // Wait for the page to shrink to the space above the keyboard.
    setTimeout(() => {
      const input = TextInput.State.currentlyFocusedInput();
      const page = scroll.current?.getNativeScrollRef();
      if (!input || !page) return;
      page.measureInWindow((_x, top, _w, height) => input.measureInWindow((_ix, y, _iw, h) => {
        const below = y + h + 28 - (top + height);
        const above = top + 40 - y;
        if (below > 0) scroll.current?.scrollTo({ y: offset.current + below, animated: true });
        else if (above > 0) scroll.current?.scrollTo({ y: Math.max(0, offset.current - above), animated: true });
      }));
    }, 120);
  }, []);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => { if (navigation.isFocused()) { setTyping(true); reveal(); } }),
      Keyboard.addListener('keyboardDidHide', () => setTyping(false)),
    ];
    return () => subs.forEach((x) => x.remove());
  }, [reveal, navigation]);
  return (
    <Reveal value={reveal}>
      <KeyboardAvoidingView behavior="padding" style={[s.fill, { backgroundColor: color.page }]}>
        {back || top ? (
          <View style={[s.between, { paddingTop: inset.top + 12, paddingHorizontal: 16, paddingBottom: 8 }]}>
            {back ? <Back onPress={typeof back === 'function' ? back : undefined} /> : null}
            {top}
          </View>
        ) : <View style={{ height: inset.top }} />}
        <ScrollView ref={scroll} style={s.fill} keyboardShouldPersistTaps="handled" scrollEventThrottle={16} onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; }}
          contentContainerStyle={{ flexGrow: 1, paddingTop: 12, paddingHorizontal: 16, paddingBottom: 20, gap: 20 }}>
          {title && <View style={{ gap: 8, paddingHorizontal: 4 }}><H1>{title}</H1>{sub && <P>{sub}</P>}</View>}
          {children}
        </ScrollView>
        {footer && <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: typing ? 10 : Math.max(inset.bottom, 16), gap: 10 }}>{footer}</View>}
      </KeyboardAvoidingView>
    </Reveal>
  );
}
/** A map that fills the screen with a card floating over it. */
export function MapScreen({ map, over, children }: { map: ReactNode; over?: ReactNode; children: ReactNode }) {
  const color = useColor();
  const inset = useSafeAreaInsets();
  return (
    <View style={[s.fill, { backgroundColor: color.ground }]}>
      <View style={s.fill}>{map}</View>
      {over && <View style={{ position: 'absolute', left: 16, right: 16, top: inset.top + 8 }} pointerEvents="box-none">{over}</View>}
      <Sheet>{children}</Sheet>
    </View>
  );
}
/** Shown where the map would be, when there is none. */
export function NoMap({ children }: { children: string }) {
  const color = useColor();
  return <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: color.ground }]}><T center tone={color.muted}>{children}</T></View>;
}
/** OpenStreetMap asks for its name wherever a way comes from its roads. Google's ways don't show this. */
export function RoadCredit({ bottom = 32 }: { bottom?: number }) {
  const color = useColor();
  // Above the panel, which covers the bottom 24 of the map, and to the right of Google's own name.
  return <View pointerEvents="none" style={{ position: 'absolute', right: 10, bottom, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: color.sheet }}><T size={11} tone={color.muted}>Route © OpenStreetMap</T></View>;
}
export function Sheet({ children }: { children: ReactNode }) {
  const color = useColor();
  const inset = useSafeAreaInsets();
  return (
    <View style={[s.sheet, { backgroundColor: color.sheet, marginBottom: Math.max(inset.bottom, 10) }]}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 18, paddingTop: 22, gap: 18 }}><SheetTheme>{children}</SheetTheme></ScrollView>
    </View>
  );
}
export const Card = ({ children, bg, style }: { children: ReactNode; bg?: string; style?: StyleProp<ViewStyle> }) =>
  {
  const color = useColor();
  return <View style={[{ backgroundColor: bg ?? color.soft, borderRadius: 24, padding: 20, gap: 12 }, style]}>{children}</View>;
};
export const Line = () => {
  const color = useColor();
  return <View style={{ height: 1, backgroundColor: color.line }} />;
};
export const Between = ({ children }: { children: ReactNode }) => <View style={s.between}>{children}</View>;
export const Row = ({ label, value }: { label: string; value: string }) => {
  const color = useColor();
  return (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
    <T tone={color.muted}>{label}</T><T weight={600} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</T>
  </View>
);
};
export const Pill = ({ children, bg }: { children: string; bg?: string }) =>
  {
  const color = useColor();
  return <View style={{ backgroundColor: bg ?? color.orange, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6 }}><T weight={700} tone={!bg || bg === color.orange ? color.onOrange : color.ink}>{children}</T></View>;
};
/** The last line of a price list. */
export const TotalRow = ({ label, value, size = 28 }: { label: string; value: string; size?: number }) =>
  <View style={s.between}><T size={17} weight={600}>{label}</T><T size={size} weight={700}>{value}</T></View>;
export const Notice = ({ children, tone }: { children: ReactNode; tone?: string }) =>
  {
  const color = useColor();
  return <View accessibilityRole="alert" style={{ backgroundColor: tone ?? color.peach, borderRadius: 20, padding: 16, gap: 4 }}>{children}</View>;
};
export const Loading = ({ error, onRetry }: { error?: string | null; onRetry?: () => void }) => {
  const color = useColor();
  return (
  <View style={[s.fill, { backgroundColor: color.page, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }]}>
    {error ? <><T center>{error}</T>{onRetry && <Button title="Try again" onPress={onRetry} style={{ alignSelf: 'stretch' }} />}</> : <ActivityIndicator size="large" color={color.orange} />}
  </View>
);
};
export function ListRow({ left, title, sub, right, onPress, label }: { left?: ReactNode; title: string; sub?: string; right?: ReactNode; onPress?: () => void; label?: string }) {
  const color = useColor();
  const body = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}><T size={17} weight={600}>{title}</T>{sub ? <T size={15} tone={color.muted}>{sub}</T> : null}</View>
      {right}
    </>
  );
  if (!onPress) return <View style={s.listRow}>{body}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [s.listRow, { opacity: pressed ? 0.6 : 1 }]}>{body}</Pressable>;
}
export const Chevron = () => <Icon name="chev" size={18} />;

// ── Form ──
export function Field({ label, hint, secureTextEntry, onFocus, onBlur, ...input }: TextInputProps & { label: string; hint?: string }) {
  const { color, isDark } = useTheme();
  const reveal = use(Reveal);
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={[s.field, { borderColor: focused ? color.ink : color.line }]}>
      <T size={14} weight={500} tone={color.muted}>{label}</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput accessibilityLabel={label} placeholderTextColor={color.placeholder} selectionColor={color.orange} keyboardAppearance={isDark ? 'dark' : 'light'} {...input}
          secureTextEntry={secureTextEntry && !shown} onFocus={(e) => { setFocused(true); reveal(); onFocus?.(e); }} onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          style={[s.input, { flex: 1, minWidth: 0, color: color.ink }, input.multiline && s.lines]} />
        {secureTextEntry && (
          <Pressable accessibilityRole="button" accessibilityLabel={shown ? 'Hide password' : 'Show password'} onPress={() => setShown(!shown)} hitSlop={14}>
            <Icon name={shown ? 'eyeOff' : 'eye'} tone={color.muted} />
          </Pressable>
        )}
      </View>
      {hint && <T size={13} tone={color.muted}>{hint}</T>}
    </View>
  );
}
/** A row of choices. One can be on at a time. */
export function Pills<V>({ label, options, value, onChange }: { label: string; options: (readonly [V, string])[]; value: V | null; onChange: (v: V) => void }) {
  const color = useColor();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map(([v, title]) => (
        <Pressable key={title} accessibilityRole="radio" accessibilityState={{ checked: v === value }} onPress={() => onChange(v)}
          style={{ minHeight: 48, justifyContent: 'center', borderRadius: 24, paddingHorizontal: 18, backgroundColor: v === value ? color.ink : color.soft }}>
          <T weight={600} tone={v === value ? color.white : color.ink}>{title}</T>
        </Pressable>
      ))}
    </View>
  );
}
/** Student ID or Ghana Card, and the number on it. `cardOnly` is for people who are not students. */
export function IdFields({ type, onType, number, onNumber, cardOnly }: { type: IdType; onType: (t: IdType) => void; number: string; onNumber: (n: string) => void; cardOnly?: boolean }) {
  const card = type === 'ghana_card';
  return (
    <>
      {!cardOnly && <Pills<IdType> label="ID to use" options={[['student_id', 'Student ID'], ['ghana_card', 'Ghana Card']]} value={type} onChange={(t) => t !== type && onType(t)} />}
      <Field label={card ? 'Ghana Card number' : 'Student ID number'} placeholder={card ? 'GHA-000000000-0' : undefined} value={number} onChangeText={onNumber} autoCapitalize="characters" autoCorrect={false} maxLength={card ? 20 : 40} />
    </>
  );
}
/** Looks like a field and opens its choices below itself. */
export function Select<V>({ label, options, value, placeholder, onChange, style }: { label: string; options: (readonly [V, string])[]; value: V | null; placeholder: string; onChange: (v: V) => void; style?: StyleProp<ViewStyle> }) {
  const color = useColor();
  const [open, setOpen] = useState(false);
  const chosen = options.find(([v]) => v === value)?.[1];
  return (
    <View style={[s.field, { borderColor: color.line }, style]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${chosen ?? placeholder}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
        <T size={14} weight={500} tone={color.muted}>{label}</T>
        <View style={[s.between, { minHeight: 36 }]}><T size={18} weight={600} tone={chosen ? color.ink : color.muted}>{chosen ?? placeholder}</T><View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}><Chevron /></View></View>
      </Pressable>
      {open && (
        <ScrollView nestedScrollEnabled style={{ maxHeight: 316, borderTopWidth: 1, borderColor: color.line }}>
          {options.map(([v, title]) => (
            <Pressable key={title} accessibilityRole="menuitem" onPress={() => { onChange(v); setOpen(false); }} style={{ minHeight: 48, justifyContent: 'center' }}>
              <T size={17} weight={v === value ? 700 : 500}>{title}</T>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
/** Mobile money or bank, as two large cards. */
export function ChannelCards({ value, onChange, sub }: { value: Channel | null; onChange: (c: Channel) => void; sub?: Record<Channel, string> }) {
  const color = useColor();
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 10 }}>
      {([['mobile_money', 'Mobile money', 'mob'], ['bank_transfer', 'Bank', 'bank']] as const).map(([key, title, icon]) => {
        const on = value === key;
        return (
          <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(key)} style={{ flex: 1, borderRadius: 24, padding: 18, gap: 18, backgroundColor: on ? color.ink : color.soft }}>
            <Between><Icon name={icon} size={26} tone={on ? color.white : color.ink} />{on ? <Tick /> : <View style={{ height: 28 }} />}</Between>
            <View><T size={17} weight={600} tone={on ? color.white : color.ink}>{title}</T>{sub && <T size={15} tone={on ? color.onInk : color.muted}>{sub[key]}</T>}</View>
          </Pressable>
        );
      })}
    </View>
  );
}
export const Tick = ({ bg, tone }: { bg?: string; tone?: string }) =>
  {
  const color = useColor();
  return <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: bg ?? color.orange, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={16} width={2.8} tone={tone ?? color.onOrange} /></View>;
};
export function KgInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const color = useColor();
  return (
    <View style={{ borderWidth: 2, borderColor: color.ink, borderRadius: 28, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 }}>
      <T weight={600}>Weight</T>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TextInput accessibilityLabel="Weight in kg" value={value} onChangeText={onChange} keyboardType="decimal-pad" placeholder="0.0" placeholderTextColor={color.faint} maxLength={6}
          style={{ flex: 1, minWidth: 0, fontFamily: face[700], fontSize: 68, height: 92, padding: 0, color: color.ink, letterSpacing: -2, outlineWidth: 0 }} />
        <T size={26} weight={600} tone={color.muted}>kg</T>
      </View>
    </View>
  );
}
/** Six boxes that fill in as the code is typed. One see-through field over them takes the typing. */
export function CodeInput({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { color, isDark } = useTheme();
  const reveal = use(Reveal);
  const [focused, setFocused] = useState(false);
  return (
    <Card bg={color.peach} style={{ padding: 12, paddingTop: 16 }}>
      <T weight={500} center>{label}</T>
      <View>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: 6 }, (_, i) => (
            <View key={i} style={[s.digit, { height: 72, borderWidth: 2, backgroundColor: color.page, borderColor: focused && i === Math.min(value.length, 5) ? color.orange : color.page }]}>
              <T size={36} weight={700}>{value[i] ?? ''}</T>
            </View>
          ))}
        </View>
        <TextInput accessibilityLabel={label} value={value} onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 6))} editable={!disabled} caretHidden
          keyboardType="number-pad" keyboardAppearance={isDark ? 'dark' : 'light'} autoComplete="one-time-code" textContentType="oneTimeCode"
          onFocus={() => { setFocused(true); reveal(); }} onBlur={() => setFocused(false)}
          style={[StyleSheet.absoluteFill, { color: 'transparent', backgroundColor: 'transparent', fontSize: 16, outlineWidth: 0 }]} />
      </View>
    </Card>
  );
}

// ── Order pieces ──
export const BigNumber = ({ label, n }: { label: string; n: number | string }) => {
  const color = useColor();
  return (
  <Card bg={color.peach} style={{ padding: 12, paddingTop: 16 }}>
    <T weight={500} center>{label}</T>
    <View accessible accessibilityLabel={String(n)} style={{ flexDirection: 'row', gap: 8 }}>
      {[...String(n)].map((d, i) => <View key={i} style={[s.digit, { backgroundColor: color.page }]}><T size={String(n).length > 4 ? 40 : 64} weight={700}>{d}</T></View>)}
    </View>
  </Card>
);
};
export const openChat = (trip: string) => router.push({ pathname: '/chat/[trip]', params: { trip } });
export const callPhone = (phone: string) => Linking.openURL(`tel:+${phone.replace(/\D/g, '').replace(/^0/, '233')}`);
/** With `trip`, there is a button to chat with them too. */
export const Person = ({ name, sub, phone, left, trip, unread = 0 }: { name?: string | null; sub: string; phone?: string | null; left?: ReactNode; trip?: string; unread?: number }) => {
  const color = useColor();
  return (
  <ListRow left={left ?? <Square bg={color.peach}>{initials(name)}</Square>} title={name || 'Customer'} sub={sub}
    right={phone ? (
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {trip && <RoundButton icon="chat" badge={unread} label={`Message ${name ?? ''}${unread ? `, ${unread} new` : ''}`} onPress={() => openChat(trip)} />}
        <RoundButton icon="phone" dark label={`Call ${name ?? ''} on ${showPhone(phone)}`} onPress={() => callPhone(phone)} />
      </View>
    ) : undefined} />
);
};
const STEPS: [string, string, IconName][] = [['Ordered', 'Ordered', 'bag'], ['Picked up', 'Picked up', 'bike'], ['Washing', 'Washed', 'wash'], ['Delivered', 'Returning', 'home']];
/** `at` is the step happening now. With `done`, that step has just finished. */
export const Steps = ({ at, done }: { at: number; done?: boolean }) => {
  const color = useColor();
  return (
  <View accessible accessibilityLabel={`Step ${at + 1} of 4, ${STEPS[at][done || at === 3 ? 1 : 0]}`} style={{ flexDirection: 'row' }}>
    <View style={{ position: 'absolute', left: '12.5%', right: '12.5%', top: 18, height: 3, flexDirection: 'row' }}>
      {[1, 2, 3].map((i) => <View key={i} style={{ flex: 1, backgroundColor: i <= at ? color.ink : color.line }} />)}
    </View>
    {STEPS.map(([now, finished, icon], i) => (
      <View key={icon} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
        <View style={{ width: 48, height: 40, alignItems: 'center', backgroundColor: color.page }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: i === at ? color.orange : i < at ? color.ink : color.soft }}>
            <Icon name={icon} size={20} tone={i < at ? color.white : i === at ? color.onOrange : color.muted} />
          </View>
        </View>
        <T size={13} weight={i === at ? 700 : 500} tone={i <= at ? color.ink : color.muted}>{i < at || (i === at && (done || at === 3)) ? finished : now}</T>
      </View>
    ))}
  </View>
);
};
/** What the customer wrote for the rider and the laundry. Nothing if they wrote nothing. */
export function Note({ from, note }: { from?: string | null; note?: string }) {
  const color = useColor();
  return note ? <Card bg={color.peach} style={{ borderRadius: 20, padding: 16, gap: 2 }}><T size={15} weight={600}>{from ? `Note from ${firstName(from)}` : 'Your note'}</T><T>{note}</T></Card> : null;
}
/** Each item with its number. */
export function ItemList({ items }: { items: Item[] }) {
  return (
    <Card style={{ paddingVertical: 16, gap: 8 }}>
      {items.filter((i) => i.quantity > 0).map((i) => (
        <Row key={i.item_id} label={i.name} value={String(i.quantity)} />
      ))}
    </Card>
  );
}
/** Up to four clothing types as pictures, with the number of items of each. */
export function ClothesStrip({ items }: { items: Item[] }) {
  const color = useColor();
  const by = new Map<number, number>();
  for (const i of items) if (i.quantity) by.set(i.category_id, (by.get(i.category_id) ?? 0) + i.quantity);
  const types = [...by];
  return (
    <View accessible accessibilityLabel={items.map((i) => `${i.quantity} ${i.name}`).join(', ')} style={[s.strip, { backgroundColor: color.soft }]}>
      {types.slice(0, 4).map(([c, n]) => <View key={c} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Cloth category={c} /><T size={19} weight={700}>{n}</T></View>)}
      {types.length > 4 && <T weight={600} tone={color.muted}>+{types.length - 4}</T>}
      {types.length < 3 && <T weight={600} tone={color.muted}>{plural(itemCount(items), 'item')}</T>}
    </View>
  );
}
const KINDS = ['tops', 'heavy tops', 'bottoms', 'underwear', 'activewear', 'towels', 'sheets', 'blankets', 'delicates', 'jackets'];
/** Every clothing type in its own tile, for a full page. */
export function ClothesTiles({ items }: { items: Item[] }) {
  const color = useColor();
  const by = new Map<number, number>();
  for (const i of items) if (i.quantity) by.set(i.category_id, (by.get(i.category_id) ?? 0) + i.quantity);
  return (
    <View accessible accessibilityLabel={items.map((i) => `${i.quantity} ${i.name}`).join(', ')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {[...by].map(([c, n]) => (
        <View key={c} style={{ flexGrow: 1, flexBasis: '30%', backgroundColor: color.soft, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center', gap: 8 }}>
          <Cloth category={c} size={52} /><T size={15} weight={600} center>{n} {KINDS[c - 1] ?? 'items'}</T>
        </View>
      ))}
    </View>
  );
}
/** Where the clothes go: the first place, a line, then the second. */
export function Route({ from, to }: { from: { title: string; sub?: string }; to: { title: string; sub?: string } }) {
  const color = useColor();
  return (
    <View>
      {[from, to].map((p, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 14 }}>
          <View style={{ width: 14, alignItems: 'center', paddingTop: 5 }}>
            <View style={{ width: 14, height: 14, borderRadius: i ? 4 : 7, backgroundColor: i ? color.ink : color.orange }} />
            {i === 0 && <View style={{ flex: 1, width: 2, marginVertical: 4, backgroundColor: color.faint }} />}
          </View>
          <View style={{ flex: 1, minWidth: 0, paddingBottom: i ? 0 : 14 }}><T size={17} weight={600}>{p.title}</T>{p.sub ? <T size={15} tone={color.muted}>{p.sub}</T> : null}</View>
        </View>
      ))}
    </View>
  );
}
export function Countdown({ start, end, title }: { start: string; end: string; title: string }) {
  const color = useColor();
  const now = useNow();
  const left = Math.max(0, Math.floor((Date.parse(end) - now) / 1000));
  const done = Math.min(1, Math.max(0, (now - Date.parse(start)) / (Date.parse(end) - Date.parse(start))));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(left / 3600);
  const m = Math.floor(left / 60) % 60;
  return (
    <View style={{ backgroundColor: color.orange, borderRadius: 32, padding: 24 }}>
      <T tone={color.onOrange} size={17} weight={600}>{left ? title : 'Finishing now'}</T>
      <View accessible accessibilityLabel={`${h} hours ${m} minutes left`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginVertical: 14 }}>
        <T tone={color.onOrange} size={72} weight={700} style={{ fontVariant: ['tabular-nums'] }}>{h}:{two(m)}</T>
        <T tone={color.onOrange} size={34} weight={700} style={{ fontVariant: ['tabular-nums'] }}>{two(left % 60)}</T>
      </View>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: '#1414162E' }}><View style={{ width: `${done * 100}%`, height: 10, borderRadius: 5, backgroundColor: color.onOrange }} /></View>
      <View style={[s.between, { marginTop: 12 }]}><T tone={color.onOrange} weight={500}>Started {time(start)}</T><T tone={color.onOrange} weight={500}>Ready {time(end)}</T></View>
    </View>
  );
}
export function DoneScreen({ title, sub, back, children, footer }: { title: string; sub: string; back?: () => void; children?: ReactNode; footer: ReactNode }) {
  const color = useColor();
  return (
    <Screen back={back} footer={footer}>
      <View style={{ backgroundColor: color.orange, borderRadius: 32, padding: 22, gap: 52 }}>
        <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: color.onOrange, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={32} tone={color.onRaise} width={2.6} /></View>
        <View style={{ gap: 8 }}><T tone={color.onOrange} accessibilityRole="header" size={36} weight={700}>{title}</T><T tone={color.onOrange} size={17} weight={500}>{sub}</T></View>
      </View>
      {children}
    </Screen>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  logo: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, flexShrink: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  button: { minHeight: 58, borderRadius: 29, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  toggle: { width: 64, height: 36, borderRadius: 18, padding: 4, justifyContent: 'center' },
  knob: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFFFFF' },
  sheet: { maxHeight: '72%', borderRadius: 32, marginHorizontal: 10, marginTop: -24, overflow: 'hidden', boxShadow: '0 8px 30px #14141624' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52 },
  field: { borderWidth: 1.5, borderRadius: 20, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 8 },
  input: { fontFamily: face[600], fontSize: 18, minHeight: 36, padding: 0, outlineWidth: 0 },
  lines: { minHeight: 92, paddingTop: 4, lineHeight: 25, fontFamily: face[500], textAlignVertical: 'top' },
  digit: { flex: 1, height: 96, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  strip: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
/** The look of typed text, for a field that is not a `Field`. */
export const fieldText: TextStyle = { fontFamily: face[500], fontSize: 17, lineHeight: 23, outlineWidth: 0 };
