import { collectInlineSkillMentions } from '@/components/chat/composer/input/composerMentionTokens';
import type { SkillMentions } from '@/lib/opencode/client';
import { buildSkillMentionInstruction } from '@/lib/skillMentionInstruction';
import { selectAvailableSkillsForDirectory, selectSkillsLoadedForDirectory, useSkillsStore, type DiscoveredSkill } from '@/stores/useSkillsStore';

export const availableSkillsFor = async (directory: string | null): Promise<DiscoveredSkill[]> => {
  if (!selectSkillsLoadedForDirectory(useSkillsStore.getState(), directory)) {
    await useSkillsStore.getState().loadSkills(directory);
  }
  return selectAvailableSkillsForDirectory(useSkillsStore.getState(), directory);
};

export const skillMentionsIn = async (text: string, directory: string | null): Promise<string[]> => {
  if (!/[$¥￥＄]/.test(text)) return [];
  const skills = await availableSkillsFor(directory);
  return collectInlineSkillMentions(text, new Set(skills.map((skill) => skill.name)));
};

export const guestMessageSkills = async (text: string, directory: string | null): Promise<SkillMentions | undefined> => {
  try {
    const names = await skillMentionsIn(text, directory);
    return names.length > 0 ? { names, instructionFor: buildSkillMentionInstruction } : undefined;
  } catch {
    return undefined;
  }
};
