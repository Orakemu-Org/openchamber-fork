export const FORK_APP_SCHEME = 'openchamber-inbox';

export const isForkAppLinkProtocol = (protocol: string): boolean => protocol === `${FORK_APP_SCHEME}:`;
