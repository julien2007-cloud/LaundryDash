// Everything else is in app.json. The Google Maps keys stay out of the code, because this repository is public.
// Only builds of our own need them. In Expo Go, Android already shows Google Maps and iPhones show Apple Maps.
module.exports = ({ config }) => {
  const android = process.env.GOOGLE_MAPS_ANDROID_KEY?.trim();
  const ios = process.env.GOOGLE_MAPS_IOS_KEY?.trim();
  if (!android && !ios) return config;
  const keys = { ...(android && { androidGoogleMapsApiKey: android }), ...(ios && { iosGoogleMapsApiKey: ios }) };
  return { ...config, plugins: [...config.plugins, ['react-native-maps', keys]], extra: { ...config.extra, googleMaps: { android: Boolean(android), ios: Boolean(ios) } } };
};
