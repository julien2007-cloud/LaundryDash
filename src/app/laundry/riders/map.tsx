import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { CampusMap } from '@/components/campus-map';
import type { Marker } from '@/components/map-types';
import { Back, callPhone, H1, ListRow, Loading, MapScreen, P, RoundButton, Square } from '@/components/ui';
import { firstName, initials, plural } from '@/lib/format';
import { useProfile } from '@/lib/auth';
import { planRoute } from '@/lib/route';
import { alongRoads } from '@/lib/roads';
import { call } from '@/lib/supabase';
import type { LaundryMap } from '@/lib/types';
import { useLive, useNow } from '@/lib/use-live';
import { onTrips } from '@/lib/use-riders';
import { useColor } from '@/lib/theme';

/** The laundry's riders who are on a trip, and when each is due at the laundry. */
export default function RidersMap() {
  const color = useColor();
  const { id } = useProfile();
  const { data, error, reload } = useLive(`riders-map-${id}`, () => call<LaundryMap>('laundry_map'), [{ table: 'riders' }, { table: 'orders' }]);
  const [picked, setPicked] = useState<string | null>(null);
  const now = useNow();
  // Riders move all the time, and their places are not sent to the laundry live.
  useEffect(() => {
    const t = setInterval(() => { if (AppState.currentState !== 'background') reload(); }, 6000);
    return () => clearInterval(t);
  }, [reload]);
  if (!data) return <Loading error={error} onRetry={reload} />;
  const { laundry, riders } = data;
  const age = (at: string | null) => (at ? now - Date.parse(at) : Infinity);
  const seen = riders.filter((r) => r.place && age(r.updated_at) < 120000);
  const shown = seen.find((r) => r.id === picked) ?? seen[0];
  const stops = shown ? planRoute({ laundry, trips: shown.trips, vehicle: shown.vehicle }, shown.place) : [];
  const way = shown ? alongRoads([shown.place!, ...stops.map((s) => s.at), ...(stops.some((s) => s.atLaundry) ? [] : [laundry])], shown.vehicle) : null;
  const markers: Marker[] = [
    { id: 'shop', kind: 'shop', label: laundry.name, lat: laundry.lat, lng: laundry.lng },
    ...stops.filter((s) => !s.atLaundry).map((s) => ({ id: s.key, kind: 'home' as const, label: s.name, lat: s.at.lat, lng: s.at.lng })),
    ...seen.map((r) => ({ id: r.id, kind: 'rider' as const, label: firstName(r.name), named: true, ...r.place! })),
  ];
  const when = (r: LaundryMap['riders'][number]) => {
    if (!r.updated_at) return 'Waiting for their place';
    if (age(r.updated_at) >= 120000) return `Last seen ${plural(Math.round(age(r.updated_at) / 60000), 'minute')} ago`;
    return r.minutes === null ? 'On the way' : r.minutes < 1 ? 'At the laundry now' : `Back in about ${r.minutes} min`;
  };
  return (
    <MapScreen map={<CampusMap markers={markers} line={way?.points} dashed={way ? !way.known : false} />} over={<Back />}>
      <H1 size={26}>{riders.length ? `${plural(riders.length, 'rider')} out now` : 'No riders are out'}</H1>
      {!riders.length && <P>A rider shows up here when they accept an order.</P>}
      <View style={{ gap: 4 }}>
        {riders.map((r) => (
          <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}><ListRow onPress={() => setPicked(r.id)} label={`${r.name}, ${onTrips(r.trips)}, ${when(r)}`} left={<Square size={48} bg={r.id === shown?.id ? color.orange : color.soft}>{initials(r.name)}</Square>}
            title={r.name} sub={`${onTrips(r.trips)}\n${when(r)}`} /></View>
            {r.phone ? <RoundButton icon="phone" label={`Call ${r.name}`} onPress={() => callPhone(r.phone)} /> : null}
          </View>
        ))}
      </View>
    </MapScreen>
  );
}
