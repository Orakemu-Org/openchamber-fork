import React from 'react';

import { forgetRelayDocuments } from '@/lib/guests/frame-url';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';

let connection: string | null | undefined;

export const noteEventStreamReady = (connectionId: string | null): void => {
  if (connection !== undefined && connectionId !== connection) forgetRelayDocuments();
  connection = connectionId;
};

export const useRelayDocumentsPerConnection = (): void => {
  React.useEffect(() => subscribeOpenchamberEvents((event) => {
    if (event.type === 'event-stream-ready') noteEventStreamReady(event.connectionId);
  }), []);
};
