import * as Location from 'expo-location';
import type { Point } from './types';

/** Where this phone is now. Asks for permission first. */
export async function currentPlace(): Promise<Point> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) throw new Error('Allow location for Laundry Express in your phone settings');
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: coords.latitude, lng: coords.longitude };
}
