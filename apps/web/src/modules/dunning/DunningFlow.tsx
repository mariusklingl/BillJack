// The two steps of dunning in one place: create the letter, then – after a look at the mail – send
// it through the send dialog of delivery (R-RE-10). Used by the worklist and the invoice page.
import type { DunningNotice } from '@billjack/contracts';
import { useState } from 'react';
import { SendDocumentDialog } from '../delivery/public.ts';
import { useRefreshDunning } from './api.ts';
import { CreateNoticeDialog, type CreateNoticeTarget } from './CreateNoticeDialog.tsx';

export type DunningFlowState = {
  readonly creating: CreateNoticeTarget | null;
  readonly sendingId: string | null;
};

export function useDunningFlow() {
  const [state, setState] = useState<DunningFlowState>({ creating: null, sendingId: null });
  return {
    state,
    create: (target: CreateNoticeTarget) => {
      setState({ creating: target, sendingId: null });
    },
    send: (noticeId: string) => {
      setState({ creating: null, sendingId: noticeId });
    },
    set: setState,
  };
}

export function DunningFlow({ flow }: { flow: ReturnType<typeof useDunningFlow> }) {
  const refresh = useRefreshDunning();
  return (
    <>
      <CreateNoticeDialog
        target={flow.state.creating}
        onOpenChange={(open) => {
          if (!open) flow.set({ creating: null, sendingId: null });
        }}
        onCreated={(notice: DunningNotice) => {
          flow.send(notice.id);
        }}
      />
      {flow.state.sendingId ? (
        <SendDocumentDialog
          entity={{ type: 'dunning_notice', id: flow.state.sendingId }}
          open
          onOpenChange={(open) => {
            if (!open) flow.set({ creating: null, sendingId: null });
          }}
          onSent={() => {
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}
