import { describe, expect, test } from 'bun:test';

import { parseDeepLink } from '@/apps/deepLinks';

import { FORK_APP_SCHEME } from './appLinks';

describe('fork: the iPhone app\'s own link scheme', () => {
  test('reads its links as the official scheme\'s, and still reads the official ones', () => {
    for (const path of ['new', 'sessions?filter=attention', 'view/instances', 'session/ses_abc']) {
      expect(parseDeepLink(`${FORK_APP_SCHEME}://${path}`)).toEqual(parseDeepLink(`openchamber://${path}`));
      expect(parseDeepLink(`openchamber://${path}`)).not.toBeNull();
    }
    expect(parseDeepLink('openchamber-other://new')).toBeNull();
  });
});
