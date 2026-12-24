import { Image } from 'expo-image';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { laundryPhoto } from '@/lib/photo';
import { Icon } from './ui';
import { useColor } from '@/lib/theme';

/** A photo of the laundry's building, or a shop drawing when it has none yet. */
export function LaundryPhoto({ path, name, style }: { path?: string; name: string; style: StyleProp<ViewStyle> }) {
  const color = useColor();
  return (
    <View style={[{ backgroundColor: color.line, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      {path ? <Image source={laundryPhoto(path)} accessibilityLabel={`Photo of ${name}`} contentFit="cover" transition={150} style={{ width: '100%', height: '100%' }} />
        : <Icon name="shop" size={36} tone={color.muted} />}
    </View>
  );
}
