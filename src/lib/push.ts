import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { supabase } from './supabase';

// Expo Go can't receive push alerts, so it is skipped there. Live updates still work while the app is open.
const supported = Platform.OS !== 'web' && Device.isDevice && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

export async function registerForPush(userId: string) {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!supported || !projectId) return;
  try {
    const N = await import('expo-notifications');
    N.setNotificationHandler({
      handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
    });
    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync('orders', { name: 'Orders', importance: N.AndroidImportance.MAX });
    }
    const { granted } = await N.requestPermissionsAsync();
    if (!granted) return;
    const { data } = await N.getExpoPushTokenAsync({ projectId });
    await supabase.from('profiles').update({ push_token: data }).eq('id', userId);
  } catch (e) {
    console.warn('Push alerts are off:', e);
  }
}

/** Stops alerts for this account before someone else signs in on the phone. */
export async function unregisterPush(userId: string) {
  if (supported) await supabase.from('profiles').update({ push_token: null }).eq('id', userId);
}
