import { lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';

export const LazyForkPhoneGuestPane = lazyWithChunkRecovery(() =>
  import('./ForkPhoneGuestPane').then((module) => ({ default: module.ForkPhoneGuestPane })),
);
