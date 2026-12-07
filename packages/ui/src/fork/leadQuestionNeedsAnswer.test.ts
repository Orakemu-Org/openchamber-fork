import { describe, expect, test } from 'bun:test';

import { buildSidebarWorkFacts, EMPTY_SIDEBAR_LIVE_FACTS } from '@/components/session/sidebar/sections/workFacts';
import type { Metadata, Session } from '@/lib/opencode/model';

const question = (id: string): Metadata => ({
  id, title: `Title ${id}`, about: 'What this is about', question: 'Which one?',
  options: [{ label: 'Keep' }, { label: 'Drop' }], recommended: 'Keep', sessionId: 'ses_child', at: 7,
});

const leadWith = (questions: Metadata[], answered: string[] = []): Metadata => ({
  openchamber: {
    lead: {
      at: 1,
      digest: { questions, tracks: [{ id: 'sync', title: 'Sync', line: 'tests running', sessionId: 'ses_child' }], news: [], suggestions: [], updatedAt: 10 },
      dismissed: [],
      answered,
    },
  },
});

const session = (id: string, metadata: Metadata, parentID?: string): Session => ({
  id, projectID: 'p', directory: '/p', title: 'Lead', cost: 0, parentID,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 }, metadata,
});

const needsAnswer = (root: Session, children: Session[] = []) => buildSidebarWorkFacts(
  { kind: 'session', key: `session:${root.id}`, projectId: 'p', rootSessionId: root.id },
  {
    sessionById: new Map([root, ...children].map((record) => [record.id, record])),
    childrenMap: new Map([[root.id, children]]),
    runKeyBySessionId: new Map(),
    live: EMPTY_SIDEBAR_LIVE_FACTS,
    planSessionIds: new Set(),
    folderByMember: new Map(),
  },
).needsAnswer;

describe('a lead with an open digest question needs an answer', () => {
  test('an open question counts, an answered one does not', () => {
    expect(needsAnswer(session('lead_open', leadWith([question('relay')])))).toBe(true);
    expect(needsAnswer(session('lead_answered', leadWith([question('relay')], ['relay@7'])))).toBe(false);
    expect(needsAnswer(session('lead_none', leadWith([])))).toBe(false);
  });

  test('a child that copied the lead mark does not make its parent need an answer', () => {
    const root = session('plain_root', {});
    const child = session('copied_child', leadWith([question('relay')]), 'plain_root');
    expect(needsAnswer(root, [child])).toBe(false);
  });
});
