import AsyncStorage from '@react-native-async-storage/async-storage';
import { setBackgroundColorAsync } from 'expo-system-ui';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

const light = {
  /** Text, and the background of main buttons. */
  ink: '#141416',
  /** Text and icons on top of `ink`. */
  white: '#FFFFFF', onInk: '#C9CAD0',
  muted: '#62646B', line: '#E6E6E9', border: '#A6A8B0', placeholder: '#8A8C94', faint: '#C3C5CC', red: '#B3261E',
  /** Backgrounds: the page, a card on it, a tile on a card, a sheet over a map, the map itself. */
  page: '#FFFFFF', soft: '#F4F4F6', tile: '#FFFFFF', sheet: '#FFFFFF', ground: '#F1F1F3', peach: '#FFEDE5',
  /** The brand orange is the same in both themes, and so is what sits on it. */
  orange: '#FF5A1F', onOrange: '#141416',
  /** Dark panels that are not buttons. They stay dark in both themes. */
  raise: '#141416', onRaise: '#FFFFFF', onRaiseMuted: '#C9CAD0',
  /** Clothes drawings. */
  cloth: '#3A3B41', clothShade: '#222328',
};
export type Colors = typeof light;
// From the "Modern dark" design.
const dark: Colors = {
  ink: '#F7F7F8', white: '#141416', onInk: '#55575E',
  muted: '#A4A6AF', line: '#36363C', border: '#6B6D76', placeholder: '#8A8C94', faint: '#5B5D66', red: '#FF8A7A',
  page: '#101012', soft: '#26262A', tile: '#37373D', sheet: '#212125', ground: '#141518', peach: '#3D1D10',
  orange: '#FF5A1F', onOrange: '#141416',
  raise: '#2E2E33', onRaise: '#FFFFFF', onRaiseMuted: '#C9CAD0',
  cloth: '#747783', clothShade: '#585B66',
};

type Theme = { color: Colors; isDark: boolean; setDark: (on: boolean) => void };
const Context = createContext<Theme>({ color: light, isDark: false, setDark: () => {} });
const KEY = 'dark-mode';

/** Remembers the choice on this phone. The app starts light. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [isDark, setIsDark] = useState<boolean | null>(null);
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => setIsDark(v === 'on'), () => setIsDark(false)); }, []);
  useEffect(() => { if (isDark !== null) setBackgroundColorAsync((isDark ? dark : light).page).catch(() => {}); }, [isDark]);
  const setDark = useCallback((on: boolean) => {
    setIsDark(on);
    AsyncStorage.setItem(KEY, on ? 'on' : 'off').catch(() => {});
  }, []);
  const value = useMemo(() => ({ color: isDark ? dark : light, isDark: Boolean(isDark), setDark }), [isDark, setDark]);
  if (isDark === null) return null; // the splash screen is still showing
  return <Context value={value}>{children}</Context>;
}
/** A sheet over a map is lighter than the page in dark mode, and so are the cards inside it. */
export function SheetTheme({ children }: { children: ReactNode }) {
  const theme = use(Context);
  const value = useMemo(() => (theme.isDark ? { ...theme, color: { ...theme.color, page: theme.color.sheet, soft: '#303036' } } : theme), [theme]);
  return <Context value={value}>{children}</Context>;
}
export const useTheme = () => use(Context);
export const useColor = () => use(Context).color;
