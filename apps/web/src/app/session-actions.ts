import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { SESSION_KEY, useApi } from '../api/index.ts';
import { apiErrorNotice } from '../forms/index.ts';
import { appText } from '../i18n/app.ts';
import { toast } from '../ui/index.ts';
import { authMemory } from './auth-memory.ts';

/** What the person does with the session itself: switch the workspace, sign out. */
export function useSessionActions() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  /** Forget everything of this person in the browser: server data, memory, then the sign-in page. */
  async function leave(search?: { reason: 'expired' }) {
    authMemory.clearAll();
    queryClient.clear();
    queryClient.setQueryData(SESSION_KEY, null);
    await navigate({ to: '/sign-in', ...(search ? { search } : {}) });
  }

  return {
    async switchWorkspace(workspaceId: string, name: string): Promise<void> {
      try {
        const next = await api.session.switchWorkspace(workspaceId);
        // Data of the old workspace must not stay in the cache.
        queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
        queryClient.setQueryData(SESSION_KEY, next);
        await navigate({ to: '/' });
        toast({ tone: 'positive', title: appText('workspaceSwitched', { name }) });
      } catch (error) {
        toast({
          tone: 'critical',
          title: appText('workspaceSwitchFailed'),
          description: apiErrorNotice(error).title,
        });
      }
    },
    async signOut(): Promise<void> {
      try {
        await api.auth.signOut();
      } catch (error) {
        toast({
          tone: 'critical',
          title: appText('signOutFailed'),
          description: apiErrorNotice(error).title,
        });
        return;
      }
      await leave();
    },
    /** After "sign out everywhere" the session is gone on the server already. */
    leave,
  };
}
