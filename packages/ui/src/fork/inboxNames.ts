import { setGitWorktreeTitle } from '@/lib/gitApi';
import { normalizePath } from '@/lib/pathNormalization';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { WorktreeMetadata } from '@/types/worktree';

type WorktreeName = { directory: string; branch: string | null; title: string | null };

export class NameError extends Error {
  constructor(readonly code: 'NOT_FOUND' | 'FAILED', message: string) {
    super(message);
  }
}

export const listWorktreeNames = (byProject: ReadonlyMap<string, readonly WorktreeMetadata[]>): WorktreeName[] => {
  const seen = new Set<string>();
  const names: WorktreeName[] = [];
  for (const worktrees of byProject.values()) {
    for (const worktree of worktrees) {
      const directory = normalizePath(worktree.path);
      if (!directory || seen.has(directory)) continue;
      seen.add(directory);
      names.push({ directory, branch: worktree.branch?.trim() || null, title: worktree.title?.trim() || null });
    }
  }
  return names.slice(0, 2000);
};

export const worktreeNames = () => ({
  nameByBranch: useSessionDisplayStore.getState().worktreeNameByBranch,
  worktrees: listWorktreeNames(useSessionUIStore.getState().availableWorktreesByProject),
});

export const renameSession = async (sessionId: string, title: string): Promise<void> => {
  if (!useGlobalSessionsStore.getState().entityById.has(sessionId)) throw new NameError('NOT_FOUND', 'No such session.');
  try {
    await useSessionUIStore.getState().updateSessionTitle(sessionId, title);
  } catch {
    throw new NameError('FAILED', 'The session could not be renamed.');
  }
};

export const renameWorktreeTask = async (directory: string, title: string): Promise<string> => {
  const wanted = normalizePath(directory);
  if (!wanted) throw new NameError('NOT_FOUND', 'No such worktree.');
  const known = listWorktreeNames(useSessionUIStore.getState().availableWorktreesByProject).some((worktree) => worktree.directory === wanted);
  if (!known) throw new NameError('NOT_FOUND', 'No such worktree.');
  try {
    return (await setGitWorktreeTitle(wanted, title, 'user')).title;
  } catch {
    throw new NameError('FAILED', 'The task could not be renamed.');
  }
};
