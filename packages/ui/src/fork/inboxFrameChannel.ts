import React from 'react';
import { z } from 'zod';

import { useGuestsStore } from '@/lib/guests/store';
import { createWorktreeSession } from '@/lib/worktreeSessionCreator';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { openSidebar, returnKeyboardToChat, toggleSidebarView } from './forkFocus';
import { homeSettingsPatchSchema, toggleHome, useForkHomeStore, type HomeSettings } from './home';
import { useForkSidebarViewStore } from './sidebarView';
import { availableSkillsFor, skillMentionsIn } from './guestSkills';
import { NameError, renameSession, renameWorktreeTask, worktreeNames } from './inboxNames';
import { readUsage, type UsageReply } from './inboxUsage';
import { INBOX_GUEST_ID } from './inboxGuest';
import { usePhoneHomeStatusStore } from './phoneHomeStatus';

export const INBOX_FRAME_CHANNEL = 'openchamber-inbox-fork';

const INBOX_FRAME_ACTIONS = ['hello', 'return-focus', 'switch-view', 'list-skills', 'open-draft', 'new-thread', 'go-home', 'home-settings', 'rename', 'rename-task', 'worktree-names', 'get-usage', 'open-usage', 'page-status', 'page-events'] as const;

type InboxFrameAction = (typeof INBOX_FRAME_ACTIONS)[number];

const KEY_ONLY_ACTIONS: ReadonlySet<InboxFrameAction> = new Set(['return-focus', 'switch-view', 'new-thread']);

const PHONE_ONLY_ACTIONS: ReadonlySet<InboxFrameAction> = new Set(['page-status', 'page-events']);

type InboxFrameDevice = 'desktop' | 'phone';

export const frameDeviceOffers = (device: InboxFrameDevice, action: InboxFrameAction) => (
  device === 'desktop' ? !PHONE_ONLY_ACTIONS.has(action) : !KEY_ONLY_ACTIONS.has(action)
);

export const inboxFrameMessageSchema = z.strictObject({
  channel: z.literal(INBOX_FRAME_CHANNEL),
  v: z.literal(1),
  action: z.enum(['return-focus', 'switch-view']),
});

const renameTitle = z.string().trim().min(1).max(200);

const envelope = { channel: z.literal(INBOX_FRAME_CHANNEL), v: z.literal(2), id: z.string().min(1).max(64) };

export const inboxFrameRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...envelope, action: z.literal('hello') }),
  z.strictObject({ ...envelope, action: z.literal('return-focus') }),
  z.strictObject({ ...envelope, action: z.literal('switch-view') }),
  z.strictObject({ ...envelope, action: z.literal('new-thread') }),
  z.strictObject({ ...envelope, action: z.literal('go-home') }),
  z.strictObject({ ...envelope, action: z.literal('worktree-names') }),
  z.strictObject({ ...envelope, action: z.literal('get-usage'), payload: z.strictObject({ refresh: z.boolean().optional() }).optional() }),
  z.strictObject({ ...envelope, action: z.literal('open-usage') }),
  z.strictObject({ ...envelope, action: z.literal('rename'), payload: z.strictObject({ sessionId: z.string().min(1).max(256), title: renameTitle }) }),
  z.strictObject({ ...envelope, action: z.literal('rename-task'), payload: z.strictObject({ directory: z.string().min(1).max(4096), title: renameTitle }) }),
  z.strictObject({ ...envelope, action: z.literal('home-settings'), payload: z.strictObject({ set: homeSettingsPatchSchema.optional() }) }),
  z.strictObject({ ...envelope, action: z.literal('page-status'), payload: z.strictObject({ text: z.string().trim().min(1).max(60), attention: z.boolean() }) }),
  z.strictObject({ ...envelope, action: z.literal('page-events'), payload: z.strictObject({ events: z.array(z.string().min(1).max(40)).max(10) }) }),
  z.strictObject({
    ...envelope,
    action: z.literal('open-draft'),
    payload: z.strictObject({ projectId: z.string().min(1).max(256), worktree: z.boolean() }),
  }),
  z.strictObject({
    ...envelope,
    action: z.literal('list-skills'),
    payload: z.strictObject({
      projectId: z.string().min(1).max(256).optional(),
      directory: z.string().min(1).max(4096).optional(),
      text: z.string().max(16_000).optional(),
    }),
  }),
]);

type InboxFrameRequest = z.infer<typeof inboxFrameRequestSchema>;

type ListedSkill = { name: string; description: string; scope: 'project' | 'user' };

type InboxFrameResult =
  | { version: 2; actions: readonly string[]; pending: string[] }
  | { done: true }
  | { title: string }
  | ReturnType<typeof worktreeNames>
  | UsageReply
  | { settings: HomeSettings }
  | { skills: ListedSkill[]; mentions: string[] };

export const inboxFrameHello = (device: InboxFrameDevice, pending: string[] = []) => {
  const actions = INBOX_FRAME_ACTIONS.filter((action) => frameDeviceOffers(device, action));
  return { version: 2 as const, actions, pending, homeKey: device === 'desktop' ? 'mod+h' as const : null };
};

export const isInboxFrame = (frame: { inPane: boolean; title: string }, inboxName: string | undefined) =>
  frame.inPane || (inboxName !== undefined && frame.title === inboxName);

class ChannelError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

const skillsDirectory = (payload: { projectId?: string; directory?: string }): string | null => (
  payload.projectId ? projectNamed(payload.projectId).path : payload.directory ?? null
);

const projectNamed = (projectId: string) => {
  const project = useProjectsStore.getState().projects.find((entry) => entry.id === projectId);
  if (!project) throw new ChannelError('NOT_FOUND', 'No such project.');
  return project;
};

const openDraft = async (projectId: string, worktree: boolean, device: InboxFrameDevice) => {
  const project = projectNamed(projectId);
  const sessions = useSessionUIStore.getState();
  if (!worktree) {
    sessions.openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
    useUIStore.getState().closeMainSurfaces();
    if (device === 'desktop') returnKeyboardToChat();
    return;
  }
  if (sessions.newSessionDraft.open && sessions.newSessionDraft.target === 'chat') sessions.closeNewSessionDraft();
  useProjectsStore.getState().setActiveProject(project.id);
  const created = await createWorktreeSession();
  if (!created) throw new ChannelError('FAILED', 'The worktree draft did not open.');
  useUIStore.getState().closeMainSurfaces();
  if (device === 'desktop') returnKeyboardToChat();
};

const answer = async (request: InboxFrameRequest, device: InboxFrameDevice): Promise<InboxFrameResult> => {
  if (!frameDeviceOffers(device, request.action)) throw new ChannelError('NOT_SUPPORTED', 'This device has no such action.');
  switch (request.action) {
    case 'hello': {
      const pending = device === 'desktop' ? useForkSidebarViewStore.getState().takeFrameEvent(Date.now()) : null;
      return inboxFrameHello(device, pending ? [pending.name] : []);
    }
    case 'new-thread':
      openSidebar();
      useForkSidebarViewStore.getState().requestFrameFocus();
      useForkSidebarViewStore.getState().sendFrameEvent('new-thread');
      return { done: true };
    case 'open-draft':
      await openDraft(request.payload.projectId, request.payload.worktree, device);
      return { done: true };
    case 'go-home':
      if (toggleHome() === 'return' && device === 'desktop') returnKeyboardToChat();
      return { done: true };
    case 'worktree-names':
      return worktreeNames();
    case 'get-usage':
      return readUsage(request.payload?.refresh === true);
    case 'open-usage':
      useUIStore.getState().setSettingsPage('usage');
      useUIStore.getState().setSettingsDialogOpen(true);
      return { done: true };
    case 'rename':
      await renameSession(request.payload.sessionId, request.payload.title);
      return { title: request.payload.title };
    case 'rename-task':
      return { title: await renameWorktreeTask(request.payload.directory, request.payload.title) };
    case 'home-settings':
      return { settings: request.payload.set ? useForkHomeStore.getState().setSettings(request.payload.set) : useForkHomeStore.getState().settings };
    case 'return-focus':
      returnKeyboardToChat();
      return { done: true };
    case 'page-status':
      usePhoneHomeStatusStore.setState({ status: { text: request.payload.text, attention: request.payload.attention } });
      return { done: true };
    case 'page-events':
      usePhoneHomeStatusStore.setState({ barEvents: request.payload.events });
      return { done: true };
    case 'switch-view':
      toggleSidebarView();
      return { done: true };
    case 'list-skills': {
      const directory = skillsDirectory(request.payload);
      const skills = await availableSkillsFor(directory);
      return {
        skills: skills.slice(0, 500).map((skill) => ({ name: skill.name, description: (skill.description ?? '').slice(0, 300), scope: skill.scope })),
        mentions: request.payload.text === undefined ? [] : await skillMentionsIn(request.payload.text, directory),
      };
    }
  }
};

const answerFrame = async (frame: HTMLIFrameElement, request: InboxFrameRequest, device: InboxFrameDevice) => {
  const target = frame.contentWindow;
  if (!target) return;
  try {
    const result = await answer(request, device);
    target.postMessage({ channel: INBOX_FRAME_CHANNEL, v: 2, replyTo: request.id, ok: true, result }, '*');
  } catch (error) {
    const known = error instanceof ChannelError || error instanceof NameError ? error : new ChannelError('FAILED', 'The request failed.');
    target.postMessage({ channel: INBOX_FRAME_CHANNEL, v: 2, replyTo: request.id, ok: false, error: { code: known.code, message: known.message } }, '*');
  }
};

export const useInboxFrameChannel = (enabled: boolean, paneRef: React.RefObject<HTMLElement | null>, device: InboxFrameDevice) => {
  React.useEffect(() => {
    if (!enabled) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.source === null) return;
      const frame = Array.from(document.querySelectorAll('iframe')).find((candidate) => candidate.contentWindow === event.source);
      const inboxName = useGuestsStore.getState().guests.find((guest) => guest.id === INBOX_GUEST_ID)?.name;
      if (!frame || !isInboxFrame({ inPane: Boolean(paneRef.current?.contains(frame)), title: frame.title }, inboxName)) return;
      const legacy = inboxFrameMessageSchema.safeParse(event.data);
      if (legacy.success) {
        if (device !== 'desktop') return;
        if (legacy.data.action === 'return-focus') returnKeyboardToChat();
        else toggleSidebarView();
        return;
      }
      const parsed = inboxFrameRequestSchema.safeParse(event.data);
      if (parsed.success) void answerFrame(frame, parsed.data, device);
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [enabled, paneRef, device]);

  const frameEvent = useForkSidebarViewStore((state) => state.frameEvent);
  React.useEffect(() => {
    if (!enabled || device !== 'desktop' || !frameEvent || frameEvent.at === 0) return;
    const target = paneRef.current?.querySelector('iframe')?.contentWindow;
    if (!target) return;
    target.postMessage({ channel: INBOX_FRAME_CHANNEL, v: 2, event: frameEvent.name, payload: { seq: frameEvent.seq } }, '*');
  }, [enabled, paneRef, frameEvent, device]);
};
