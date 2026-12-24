import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Icon, T } from './ui';
import { useColor } from '@/lib/theme';

const TABS = [['orders', 'Orders', 'bag', '/laundry'], ['riders', 'My riders', 'bike', '/laundry/riders']] as const;

export const LaundryTabs = ({ at }: { at: 'orders' | 'riders' }) => {
  const color = useColor();
  return (
  <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: color.soft, borderRadius: 32, padding: 6 }}>
    {TABS.map(([key, title, icon, href]) => {
      const on = key === at;
      return (
        <Pressable key={key} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: on }} onPress={() => { if (!on) router.replace(href); }}
          style={{ flex: 1, minHeight: 52, borderRadius: 26, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.ink : undefined }}>
          <Icon name={icon} size={20} tone={on ? color.white : color.ink} /><T weight={600} tone={on ? color.white : color.ink}>{title}</T>
        </Pressable>
      );
    })}
  </View>
);
};
