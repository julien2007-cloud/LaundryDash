import { useEffect, useState } from 'react';
import { Select, T } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useColor } from '@/lib/theme';

type Hall = { id: string; name: string; campus: string };

/** First the campus, then the halls and hostels there. */
export function HallPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const color = useColor();
  const [halls, setHalls] = useState<Hall[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('hostels').select('id, name, campus').eq('is_active', true).eq('is_private', false).order('name')
      .then(({ data }) => setHalls((data ?? []) as Hall[]));
  }, []);

  const campus = picked ?? halls?.find((h) => h.id === value)?.campus ?? null;
  const campuses = [...new Set((halls ?? []).map((h) => h.campus))].sort();
  return (
    <>
      <Select label="Campus" placeholder="Choose your campus" options={campuses.map((c) => [c, c] as const)} value={campus} onChange={(c) => { if (c !== campus) onChange(null); setPicked(c); }} />
      {campus && <Select key={campus} label="Hall or hostel" placeholder="Choose where you stay" options={(halls ?? []).filter((h) => h.campus === campus).map((h) => [h.id, h.name] as const)} value={value} onChange={onChange} />}
      {halls?.length === 0 && <T tone={color.muted}>No halls to show. Check your internet and open this page again.</T>}
    </>
  );
}
