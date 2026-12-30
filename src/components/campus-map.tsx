import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { FreeMap } from './free-map';
import { PhoneMap } from './phone-map';

/**
 * Google Maps on Android, and Apple Maps on an iPhone until it has a Google key (see app.config.js).
 * Our own Android build without a key would show a blank Google map, so it shows the free one.
 */
const canUsePhoneMap = Platform.OS === 'ios' || isRunningInExpoGo() || Boolean(Constants.expoConfig?.extra?.googleMaps?.android);
export const CampusMap = canUsePhoneMap ? PhoneMap : FreeMap;
