import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { estimateKg, type Counts } from './format';
import { supabase } from './supabase';
import type { Category, ClothingItem, OpenLaundry, Package } from './types';

type Choice = { laundry: OpenLaundry; service: Package };
type Draft = {
  categories: Category[]; items: ClothingItem[]; counts: Counts; total: number; kg: number;
  add: (id: number, by: number) => void; replace: (next: Counts) => void;
  /** The laundry and service the student chose, at the prices they saw. */
  choice: Choice | null; choose: (c: Choice) => void;
};
const Context = createContext<Draft | null>(null);
const KEY = 'draft-clothes';

/** The order being put together. The clothes survive closing the app and a "no rider" answer. */
export function DraftProvider({ children }: { children: ReactNode }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [counts, setCounts] = useState<Counts>({});
  const [choice, choose] = useState<Choice | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => { if (v) setCounts(JSON.parse(v)); }).catch(() => {});
    let timer: ReturnType<typeof setTimeout>;
    const load = () => supabase.from('clothing_categories')
      .select('id, name, items:clothing_items(id, category_id, name, estimated_kg)').order('sort_order')
      .order('id', { referencedTable: 'clothing_items' })
      .then(({ data }) => { if (data) setCategories(data); else timer = setTimeout(load, 4000); });
    load();
    return () => clearTimeout(timer);
  }, []);

  const save = (next: Counts) => {
    setCounts(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  };
  const add = (id: number, by: number) => save({ ...counts, [id]: Math.min(99, Math.max(0, (counts[id] ?? 0) + by)) });
  const items = categories.flatMap((c) => c.items);
  const total = items.reduce((n, i) => n + (counts[i.id] ?? 0), 0);
  const kg = estimateKg(counts, items);
  return <Context value={{ categories, items, counts, total, kg, add, replace: save, choice, choose }}>{children}</Context>;
}
export function useDraft() {
  const value = use(Context);
  if (!value) throw new Error('useDraft needs DraftProvider');
  return value;
}
