import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Icon, T } from './ui';
import { useColor } from '@/lib/theme';

const TABS = [['orders', 'Orders', 'bag', '/laundry'], ['sales', 'Sales', 'cash', '/laundry/sales'], ['riders', 'My riders', 'bike', '/laundry/riders']] as const;

export const LaundryTabs = ({ at }: { at: 'orders' | 'sales' | 'riders' }) => {
  const color = useColor();
  return (
  <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: color.soft, borderRadius: 32, padding: 6 }}>
    {TABS.map(([key, title, icon, href]) => {
      const on = key === at;
      return (
        <Pressable key={key} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: on }} onPress={() => { if (!on) router.replace(href); }}
          style={{ flex: 1, minHeight: 56, borderRadius: 26, gap: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.ink : undefined }}>
          <Icon name={icon} size={20} tone={on ? color.white : color.ink} /><T size={14} weight={600} numberOfLines={1} tone={on ? color.white : color.ink}>{title}</T>
        </Pressable>
      );
    })}
  </View>
);
};
