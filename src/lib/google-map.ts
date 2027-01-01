import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

const keys = Constants.expoConfig?.extra?.googleMaps as { android?: boolean; ios?: boolean } | undefined;
/** An iPhone shows Google Maps in our own build with a Google key, and Apple Maps otherwise. */
export const isGoogleOnIphone = Platform.OS === 'ios' && Boolean(keys?.ios) && !isRunningInExpoGo();
/** Google allows its routes only on its own map. */
export const isGoogleMap = Platform.OS === 'android' || Platform.OS === 'web' || isGoogleOnIphone;
