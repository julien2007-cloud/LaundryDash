import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type { MapProps } from './map-types';
import { PhoneMap } from './phone-map';
import { NoMap } from './ui';

/** Without a key, our own Android build would show an empty map. Expo Go has its own key, and an iPhone uses Apple Maps until it has one (see app.config.js). */
const canShow = Platform.OS === 'ios' || isRunningInExpoGo() || Boolean(Constants.expoConfig?.extra?.googleMaps?.android);
export const CampusMap = (props: MapProps) => (canShow ? <PhoneMap {...props} /> : <NoMap>This copy of the app was made without a Google Maps key.</NoMap>);
