import { z } from 'zod';
import { registerStateSnapshot } from '../engine/commands/history';
import { defineCommand } from '../engine/commands/types';
import { useStore, newSession, selectSession, renameSession, togglePinSession, autoTitleSession } from './store';
import { setSessionsArchived } from './sessionArchive';
import { visibleSessions } from './spaceSession';

registerStateSnapshot(() => {
  const before = useStore.getState();
  const { sessions, activeSessionId, library, projects, documents, chatProfiles, composer, settings, assets, generations, ui } = before;
  return () => {
    const cur = useStore.getState();
    const restoredSessions: typeof sessions = {};
    for (const [id, s] of Object.entries(sessions)) {
      const live = cur.sessions[id];
      const commandCards = live ? live.feed.filter((item) => item.type === 'commands' && !s.feed.some((old) => old.id === item.id)) : [];
      const noAskChanged = live && live.noAskOverLimit !== s.noAskOverLimit;
      restoredSessions[id] = commandCards.length || noAskChanged
        ? { ...s, ...(commandCards.length ? { feed: [...s.feed, ...commandCards] } : {}), ...(noAskChanged ? { noAskOverLimit: live.noAskOverLimit } : {}) }
        : s;
    }
    useStore.setState({ sessions: restoredSessions, activeSessionId, library, projects, documents, chatProfiles, composer, settings, assets, generations, ui });
  };
});

/* The sessions as commands (ADR 0030, step 5). Each wraps the store function the interface already calls. */

const none = z.object({}).strict();
const title = z.string().trim().min(1).max(120);
const spaceKind = z.enum(['chat', 'node', 'designer', 'omni']);
const idStr = z.string().min(1).max(80);
const there = (id: string | undefined) => Boolean(id && Object.hasOwn(useStore.getState().sessions, id));
const noSession = (id: string) => `No session "${id}".`;

export const commands = [
  defineCommand({
    id: 'sessions.list',
    title: 'List sessions',
    description: 'The sessions, with which one is on screen (active), its projectId and openSpaces. Only the ones not archived, unless archived is true.',
    args: z.object({ archived: z.boolean().optional(), projectId: idStr.optional() }).strict(),
    effect: 'read',
    run: (_ctx, args) => {
      // check-commands: reads-active marks the session currently on screen.
      const st = useStore.getState();
      return visibleSessions(st.sessions)
        .filter((s) => (args.archived ? Boolean(s.archived) : !s.archived))
        .filter((s) => (!args.projectId || s.projectId === args.projectId))
        .map((s) => ({
          id: s.id,
          title: s.title,
          pinned: Boolean(s.pinned),
          archived: Boolean(s.archived),
          active: s.id === st.activeSessionId,
          ...(s.projectId ? { projectId: s.projectId } : {}),
          ...(s.openSpaces?.length ? { openSpaces: s.openSpaces } : {}),
        }));
    },
  }),
  defineCommand({
    id: 'sessions.new',
    title: 'New session',
    description: 'Creates a session starting with one space (chat, node, designer or omni) and optional projectId. When called by the agent it always creates in the background without leaving the current session. Returns {session}.',
    args: z.object({ title: title.optional(), space: spaceKind.optional(), projectId: idStr.optional(), switch: z.boolean().optional() }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      if (ctx.caller === 'agent' && args?.switch) return 'The agent cannot switch the active session on screen.';
      if (args?.projectId && !Object.hasOwn(useStore.getState().projects, args.projectId)) return `No project "${args.projectId}".`;
      return true;
    },
    debt: 'Changes the session on screen (newSession sets activeSessionId).',
    run: (ctx, args) => {
      const switchTo = ctx.caller === 'agent' ? false : (args.switch ?? true);
      const id = newSession({ title: args.title, space: args.space, projectId: args.projectId, switchTo });
      if (args.title) renameSession(id, args.title);
      return { session: id };
    },
  }),
  defineCommand({
    id: 'sessions.select',
    title: 'Show session',
    description: 'Puts this session on screen.',
    args: none,
    effect: 'write',
    needs: ['session'],
    available: (ctx) => (there(ctx.on.session) ? true : noSession(ctx.on.session!)),
    debt: 'Changes the session on screen (selectSession sets activeSessionId).',
    run: ({ on }) => selectSession(on.session!),
  }),
  defineCommand({
    id: 'sessions.rename',
    title: 'Rename session',
    description: 'Gives this session a new title, from 1 to 120 characters.',
    args: z.object({ title }).strict(),
    effect: 'write',
    needs: ['session'],
    available: (ctx) => (there(ctx.on.session) ? true : noSession(ctx.on.session!)),
    run: ({ on }, args) => renameSession(on.session!, args.title),
  }),
  defineCommand({
    id: 'sessions.pin',
    title: 'Pin session',
    description: 'Pins this session to the top of the list, or unpins it; it does nothing when it is already like that.',
    args: z.object({ pinned: z.boolean() }).strict(),
    effect: 'write',
    needs: ['session'],
    available: (ctx) => (there(ctx.on.session) ? true : noSession(ctx.on.session!)),
    run: ({ on }, args) => {
      const s = useStore.getState().sessions[on.session!];
      if (s && Boolean(s.pinned) !== args.pinned) togglePinSession(on.session!);
    },
  }),
  defineCommand({
    id: 'sessions.auto_title',
    title: 'Title session from text',
    description: 'Titles this session from the first request, unless the user renamed it. Returns {title}.',
    args: z.object({ text: z.string() }).strict(),
    effect: 'write',
    needs: ['session'],
    available: (ctx) => (there(ctx.on.session) ? true : noSession(ctx.on.session!)),
    run: ({ on }, args) => {
      autoTitleSession(on.session!, args.text);
      return { title: useStore.getState().sessions[on.session!]?.title ?? '' };
    },
  }),
  defineCommand({
    id: 'sessions.archive',
    title: 'Archive sessions',
    description: 'Archives these sessions (they leave the list) or brings them back, from 1 to 200 at a time.',
    args: z.object({ sessions: z.array(z.string().min(1)).min(1).max(200), archived: z.boolean() }).strict(),
    effect: 'write',
    available: (_ctx, args) => {
      const missing = args?.sessions?.find((id) => !there(id));
      return missing ? noSession(missing) : true;
    },
    run: (_ctx, args) => setSessionsArchived(args.sessions, args.archived),
  }),
];

/** Every exported action of the store modules: the command that runs it. A test keeps this list complete. */
export const SESSION_ACTIONS: Record<string, string> = {
  newSession: 'sessions.new',
  selectSession: 'sessions.select',
  renameSession: 'sessions.rename',
  togglePinSession: 'sessions.pin',
  autoTitleSession: 'sessions.auto_title',
  setSessionsArchived: 'sessions.archive',
  visibleSessions: 'sessions.list',
};
