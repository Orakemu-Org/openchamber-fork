// Fork test: a programmatic first message attaches the `$skill` names its
// caller found, the way the chat composer does (OpenChamber Inbox starts).
import { describe, expect, test } from 'vitest';

import { serviceHostCallSchema } from '@openchamber/sdk/schemas';

import {
  readSkillNamesFork,
  resolvePromptSkillsFork,
  sendPromptWithSkillsFork,
  skillMentionInstructionFork,
} from './prompt-skills.fork.js';

const client = (skills) => ({ skill: { list: async () => ({ data: skills }) } });
const listed = [{ id: 'review-helper', name: 'review-helper' }, { id: 'pkg:writer', name: 'writer' }];

describe('fork: skills on a programmatic first message', () => {
  test('maps names to OpenCode skill ids by name, then by id; others stay unresolved', async () => {
    expect(await resolvePromptSkillsFork(client(listed), ['writer', 'review-helper', 'unknown', 'writer'])).toEqual({
      attached: [{ id: 'pkg:writer', name: 'writer' }, { id: 'review-helper', name: 'review-helper' }],
      unresolved: ['unknown'],
    });
    expect(await resolvePromptSkillsFork({ skill: { list: async () => { throw new Error('down'); } } }, ['writer'])).toEqual({ attached: [], unresolved: ['writer'] });
  });

  const sessionClient = (skills, prompt) => {
    const calls = [];
    return {
      calls,
      client: {
        ...client(skills),
        session: {
          prompt: async (input) => {
            calls.push(['prompt', input.skills]);
            return prompt(input);
          },
          synthetic: async (input) => calls.push(['synthetic', input.text]),
        },
      },
    };
  };

  test('sends the skills with the prompt, and admits the composer\'s sentence for unresolved names first', async () => {
    const { client: c, calls } = sessionClient(listed, async () => ({ id: 'm1' }));
    expect(await sendPromptWithSkillsFork(c, 's1', { sessionID: 's1', text: 'Use $writer $unknown' }, ['writer', 'unknown'])).toEqual({ id: 'm1' });
    expect(calls).toEqual([
      ['synthetic', skillMentionInstructionFork(['unknown'])],
      ['prompt', [{ id: 'pkg:writer' }]],
    ]);
  });

  test('falls back to the sentence when OpenCode refuses a skill, as the composer does', async () => {
    const { client: c, calls } = sessionClient(listed, async (input) => {
      if (input.skills) throw Object.assign(new Error('Skill not found: writer'), { status: 400 });
      return { id: 'm2' };
    });
    await sendPromptWithSkillsFork(c, 's1', { sessionID: 's1', text: 'Use $writer' }, ['writer']);
    expect(calls).toEqual([
      ['prompt', [{ id: 'pkg:writer' }]],
      ['synthetic', skillMentionInstructionFork(['writer'])],
      ['prompt', undefined],
    ]);
  });

  test('changes nothing without names, and rethrows other errors', async () => {
    const quiet = sessionClient([], async () => ({ id: 'm3' }));
    quiet.client.skill.list = async () => { throw new Error('never asked'); };
    await sendPromptWithSkillsFork(quiet.client, 's1', { sessionID: 's1', text: 'Plain' }, []);
    expect(quiet.calls).toEqual([['prompt', undefined]]);
    const busy = sessionClient(listed, async () => { throw new Error('busy'); });
    await expect(sendPromptWithSkillsFork(busy.client, 's1', { sessionID: 's1', text: 'x' }, ['writer'])).rejects.toThrow('busy');
  });

  test('reads only plain names, at most 20, and the service schema takes them', () => {
    expect(readSkillNamesFork(['a', 'a', ' bad', 'x:y', 7, 'b-c_d.e'])).toEqual(['a', 'x:y', 'b-c_d.e']);
    expect(readSkillNamesFork(undefined)).toEqual([]);
    expect(readSkillNamesFork('a')).toEqual([]);
    expect(readSkillNamesFork(Array.from({ length: 30 }, (_, i) => `s${i}`))).toHaveLength(20);
    expect(serviceHostCallSchema.safeParse({ method: 'sessions.start', input: { prompt: 'Use $writer', projectId: 'p', skills: ['writer'] } }).success).toBe(true);
    expect(serviceHostCallSchema.safeParse({ method: 'sessions.start', input: { prompt: 'x', projectId: 'p', skills: Array.from({ length: 21 }, () => 'a') } }).success).toBe(false);
  });

  test('the sentence is the composer\'s, word for word', () => {
    expect(skillMentionInstructionFork(['a', 'b'])).toBe("The user explicitly mentioned these skills in their message: $a, $b. Use the corresponding skill tool when it is relevant to accomplishing the user's request.");
    expect(skillMentionInstructionFork([])).toBeNull();
  });
});
