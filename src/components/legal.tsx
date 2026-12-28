import { View } from 'react-native';
import { Chevron, H2, ListRow, P, Screen } from './ui';
import { router } from 'expo-router';

export type Section = [title: string, ...text: string[]];
/** A long text with headings. */
export function Legal({ title, sub, sections }: { title: string; sub: string; sections: Section[] }) {
  return (
    <Screen back title={title} sub={sub}>
      {sections.map(([heading, ...text]) => <View key={heading} style={{ gap: 6, paddingHorizontal: 4 }}><H2>{heading}</H2>{text.map((t) => <P key={t}>{t}</P>)}</View>)}
      <ListRow title="Questions? Contact us" right={<Chevron />} onPress={() => router.push('/help')} />
    </Screen>
  );
}
