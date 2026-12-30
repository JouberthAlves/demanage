import { QueryClient } from '@tanstack/react-query';

import { shouldRetryReadRequest } from '@/lib/query-retry';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: shouldRetryReadRequest,
      },
      // Offline, the default holds a save until the network is back and the
      // form just spins. Failing right away lets it say so and keep the text.
      mutations: { networkMode: 'always' },
    },
  });
}
