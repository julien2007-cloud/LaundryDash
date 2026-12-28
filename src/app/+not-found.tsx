import { router } from 'expo-router';
import { Button, Screen } from '@/components/ui';

export default function NotFound() {
  return <Screen back title="This page is not here" sub="The link may be old, or typed wrong." footer={<Button title="Go to the start" onPress={() => router.replace('/')} />} />;
}
