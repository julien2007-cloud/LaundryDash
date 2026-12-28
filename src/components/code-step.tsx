import { useState, type ReactNode } from 'react';
import { useNow } from '@/lib/use-live';
import { Button, Field, Screen } from './ui';

type Props = {
  title: string; sub: string; onBack: () => void; action: string; busy: string | null;
  /** When the last code went out. Without it there is nothing to send again. */
  sentAt?: number; onResend?: () => void; onConfirm: (code: string) => void; ready?: boolean; children?: ReactNode;
};
/** Typing the 6 numbers from an email. `busy` is 'send' or 'confirm' while that works. */
export function CodeStep({ title, sub, onBack, action, busy, sentAt, onResend, onConfirm, ready = true, children }: Props) {
  const now = useNow(Boolean(sentAt));
  const [code, setCode] = useState('');
  const wait = sentAt ? Math.max(0, 60 - Math.floor((now - sentAt) / 1000)) : 0;
  return (
    <Screen back={onBack} title={title} sub={sub}
      footer={<><Button title={action} disabled={!code || !ready} busy={busy === 'confirm'} onPress={() => onConfirm(code.replace(/\D/g, ''))} />
        {onResend && <Button kind="soft" title={wait ? `Send a new code in ${wait} s` : 'Send a new code'} disabled={wait > 0} busy={busy === 'send'} onPress={() => { setCode(''); onResend(); }} />}</>}>
      <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={7} autoFocus />
      {children}
    </Screen>
  );
}
/** Throws unless six numbers were typed. */
export function sixDigits(code: string) {
  if (code.length !== 6) throw new Error('Type the 6 numbers of the code');
  return code;
}
