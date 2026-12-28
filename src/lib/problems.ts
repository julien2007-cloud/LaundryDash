import type { ProblemKind, Role } from './types';

export const KIND: Record<ProblemKind, string> = {
  missing: 'Missing item', damaged: 'Damaged item', late: 'Late', count: 'Wrong count or weight', payment: 'Payment', behaviour: 'How someone behaved', chat: 'Messages', account: 'My account', other: 'Something else',
};
/** What each person can report, with and without an order. */
export function kindsFor(role: Role, order: boolean): ProblemKind[] {
  if (!order) return ['account', 'payment', 'behaviour', 'other'];
  return role === 'student' ? ['missing', 'damaged', 'late', 'count', 'payment', 'behaviour', 'other'] : ['count', 'late', 'payment', 'behaviour', 'other'];
}
