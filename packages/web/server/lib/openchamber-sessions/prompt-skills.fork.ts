import { z } from 'zod';

import { isRecord, isString } from '../shared/object-guards.js';
import type { SessionClient } from './opencode-client-contract.js';

type PromptInput = Parameters<SessionClient['session']['prompt']>[0];
type SkillAttachment = { id: string; name: string };
type ResolvedPromptSkills = { attached: SkillAttachment[]; unresolved: string[] };

const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9_:.-]{0,99}$/;

export const readSkillNamesFork = z.unknown().transform((value): string[] => [
  ...new Set((Array.isArray(value) ? value : []).filter(isString).filter((name) => SKILL_NAME.test(name))),
].slice(0, 20)).parse;

const parseListedSkills = z.unknown().transform((value) => (Array.isArray(value) ? value : []).flatMap((entry) => (
  isRecord(entry) && isString(entry.id) ? [{ id: entry.id, name: isString(entry.name) ? entry.name : null }] : []
))).parse;

const isSkillNotFound = z.unknown().transform((error) => (
  isRecord(error) && [error.message, error.detail].some((text) => isString(text) && text.includes('Skill not found'))
)).parse;

export const skillMentionInstructionFork = (names: readonly string[]): string | null => (names.length === 0
  ? null
  : `The user explicitly mentioned these skills in their message: ${names.map((name) => `$${name}`).join(', ')}. Use the corresponding skill tool when it is relevant to accomplishing the user's request.`);

export const resolvePromptSkillsFork = async (client: Pick<SessionClient, 'skill'>, names: readonly string[]): Promise<ResolvedPromptSkills> => {
  if (names.length === 0) return { attached: [], unresolved: [] };
  let known: ReturnType<typeof parseListedSkills>;
  try {
    known = parseListedSkills((await client.skill.list())?.data);
  } catch (error) {
    console.warn('[openchamber-sessions] could not list skills; naming them in an instruction instead:', isRecord(error) ? error.message : error);
    return { attached: [], unresolved: [...names] };
  }
  const resolved: ResolvedPromptSkills = { attached: [], unresolved: [] };
  for (const name of names) {
    const id = (known.find((skill) => skill.name === name) ?? known.find((skill) => skill.id === name))?.id;
    if (!id) resolved.unresolved.push(name);
    else if (!resolved.attached.some((skill) => skill.id === id)) resolved.attached.push({ id, name });
  }
  return resolved;
};

export const sendPromptWithSkillsFork = async (
  client: Pick<SessionClient, 'skill' | 'session'>,
  sessionID: string,
  promptInput: PromptInput,
  names: readonly string[],
): Promise<Awaited<ReturnType<SessionClient['session']['prompt']>>> => {
  if (names.length === 0) return client.session.prompt(promptInput);
  const admit = async (text: string | null) => {
    if (text) await client.session.synthetic({ sessionID, text, resume: false });
  };
  const skills = await resolvePromptSkillsFork(client, names);
  await admit(skillMentionInstructionFork(skills.unresolved));
  if (skills.attached.length === 0) return client.session.prompt(promptInput);
  try {
    return await client.session.prompt({ ...promptInput, skills: skills.attached.map((skill) => ({ id: skill.id })) });
  } catch (error) {
    if (!isSkillNotFound(error)) throw error;
    await admit(skillMentionInstructionFork(skills.attached.map((skill) => skill.name)));
    return client.session.prompt(promptInput);
  }
};
