import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { MAP_PAGE, type PageCalls, type PageMessage } from './map-page';
import { useColor } from '@/lib/theme';

export type MapFrameRef = { call: <K extends keyof PageCalls>(name: K, ...args: PageCalls[K]) => void };
type Props = { ref: Ref<MapFrameRef>; onMessage: (m: PageMessage) => void };
const HOME = 'https://localhost/';

/** Shows the map page on a phone. It works in Expo Go and in our own builds. */
export function MapFrame({ ref, onMessage }: Props) {
  const color = useColor();
  const web = useRef<WebView<object>>(null);
  const [round, setRound] = useState(0);
  useImperativeHandle(ref, () => ({ call: (name, ...args) => web.current?.injectJavaScript(`${name}(${args.map((a) => JSON.stringify(a)).join(',')});true`) }), []);
  /** Phones short of memory stop the page. Then it starts again. */
  const restart = () => setRound((n) => n + 1);
  return (
    <WebView<object> key={round} ref={web} source={{ html: MAP_PAGE, baseUrl: HOME }} style={[StyleSheet.absoluteFill, { backgroundColor: color.ground }]}
      originWhitelist={['*']} setSupportMultipleWindows={false} scrollEnabled={false} bounces={false} overScrollMode="never" textZoom={100}
      onMessage={(e) => onMessage(e.nativeEvent.data as PageMessage)}
      onContentProcessDidTerminate={restart} onRenderProcessGone={restart}
      onShouldStartLoadWithRequest={({ url }) => {
        if (url === HOME || url.startsWith('about:')) return true;
        if (url.startsWith('https://')) Linking.openURL(url).catch(() => {}); // the map's credits
        return false;
      }} />
  );
}
