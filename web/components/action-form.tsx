'use client';

import { useActionState, type ReactNode } from 'react';
import type { ActionState } from '../app/actions';

export function ActionForm({
  action,
  children,
  inline = false,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: ReactNode;
  inline?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className={inline ? 'form inline' : 'form'}>
      <fieldset disabled={pending}>{children}</fieldset>
      {state.error && <p className="msg error">{state.error}</p>}
      {state.ok && !pending && <p className="msg ok">{state.ok}</p>}
    </form>
  );
}
