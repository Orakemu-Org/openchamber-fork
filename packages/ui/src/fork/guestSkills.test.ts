import { beforeEach, describe, expect, test } from 'bun:test';

import { useSkillsStore, type DiscoveredSkill } from '@/stores/useSkillsStore';

import { guestMessageSkills, skillMentionsIn } from './guestSkills';

const DIR = '/work/demo';
const skill = (name: string, scope: DiscoveredSkill['scope'] = 'project'): DiscoveredSkill => ({ id: name, name, path: `${DIR}/.opencode/skills/${name}/SKILL.md`, scope, source: 'opencode' });

describe('fork: skills on messages the Inbox sends', () => {
  beforeEach(() => {
    useSkillsStore.setState({ skillsByDirectory: { [DIR]: [skill('writer'), skill('review-helper', 'user')] }, policiesByDirectory: { [DIR]: [] } });
  });

  test('finds the $mentions of skills the composer offers for that directory, and only those', async () => {
    expect(await skillMentionsIn('Use $writer and $review-helper, not $nope or $5 or cost$writer', DIR)).toEqual(['writer', 'review-helper']);
  });

  test('builds the composer skills option, with its instruction sentence for names OpenCode cannot attach', async () => {
    const skills = await guestMessageSkills('Please $writer this', DIR);
    expect(skills?.names).toEqual(['writer']);
    expect(skills?.instructionFor(['writer'])).toContain('$writer');
  });

  test('changes nothing for text without a known mention', async () => {
    expect(await guestMessageSkills('Plain text, $5 only', DIR)).toBeUndefined();
    expect(await guestMessageSkills('No sigil at all', DIR)).toBeUndefined();
  });
});
