import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { initials } from '@/lib/format';
import type { PrivateBucket } from '@/lib/photo';
import { supabase } from '@/lib/supabase';
import { Square, T } from './ui';
import { useColor } from '@/lib/theme';

/** Opens a private file through a link that expires. `undefined` while loading, `null` if it can't be opened. */
function useSignedUrl(bucket: PrivateBucket, path?: string | null) {
  const [state, setState] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    supabase.storage.from(bucket).createSignedUrl(path, 3600).then(({ data }) => { if (live) setState({ path, url: data?.signedUrl ?? null }); });
    return () => { live = false; };
  }, [bucket, path]);
  return state && state.path === path ? state.url : undefined;
}

export function PrivatePhoto({ bucket, path, label, height = 200, fit = 'contain' }: { bucket: PrivateBucket; path: string; label: string; height?: number; fit?: 'contain' | 'cover' }) {
  const color = useColor();
  const url = useSignedUrl(bucket, path);
  return (
    <View style={{ height, borderRadius: 24, overflow: 'hidden', backgroundColor: color.line, alignItems: 'center', justifyContent: 'center' }}>
      {url && <Image source={{ uri: url, cacheKey: path }} accessibilityLabel={label} contentFit={fit} style={{ width: '100%', height: '100%' }} />}
      {url === null && <T tone={color.muted}>The photo could not be opened</T>}
    </View>
  );
}

/** A rider's photo, or their initials until there is one. */
export function Face({ path, name, size = 48, bg }: { path?: string | null; name?: string | null; size?: number; bg?: string }) {
  const color = useColor();
  const url = useSignedUrl('rider-photos', path);
  if (!path || !url) return <Square size={size} bg={bg ?? color.peach}>{initials(name)}</Square>;
  return <Image source={{ uri: url, cacheKey: path }} accessibilityLabel={`Photo of ${name ?? 'the rider'}`} contentFit="cover" style={{ width: size, height: size, borderRadius: 16 }} />;
}
