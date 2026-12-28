import { Pressable, View } from 'react-native';
import { plural } from '@/lib/format';
import { useColor } from '@/lib/theme';
import type { Rating as Score } from '@/lib/types';
import { Icon, T } from './ui';

/** The average, like 4.5 from 12 ratings. */
export function Rating({ rating, long }: { rating?: Score | null; long?: boolean }) {
  const color = useColor();
  if (!rating?.count) return <T size={15} tone={color.muted}>No ratings yet</T>;
  const n = Number(rating.stars).toFixed(1);
  return (
    <View accessible accessibilityLabel={`${n} stars from ${plural(rating.count, 'rating')}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Icon name="star" size={16} tone={color.orange} fill={color.orange} /><T size={15} weight={700}>{n}</T><T size={15} tone={color.muted}>{long ? `from ${plural(rating.count, 'rating')}` : `(${rating.count})`}</T>
    </View>
  );
}
/** Five stars. With `onChange` they can be tapped. */
export function Stars({ label, value, onChange, size = 34 }: { label: string; value: number; onChange?: (n: number) => void; size?: number }) {
  const color = useColor();
  const star = (n: number) => <Icon name="star" size={size} width={1.6} tone={n <= value ? color.orange : color.border} fill={n <= value ? color.orange : 'none'} />;
  if (!onChange) return <View accessible accessibilityLabel={`${label}, ${plural(value, 'star')}`} style={{ flexDirection: 'row', gap: 4 }}>{[1, 2, 3, 4, 5].map((n) => <View key={n}>{star(n)}</View>)}</View>;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', marginHorizontal: -7 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} accessibilityRole="radio" accessibilityLabel={plural(n, 'star')} accessibilityState={{ checked: n === value }} onPress={() => onChange(n)} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>{star(n)}</Pressable>
      ))}
    </View>
  );
}
