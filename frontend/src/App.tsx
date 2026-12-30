import { useEffect, useState } from 'react';
import { RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';

import { TooltipProvider } from '@/components/ui/tooltip';
import { cancelDailyMaintenance } from '@/lib/daily-maintenance';
import { createQueryClient } from '@/lib/query-client';
import { router } from '@/router';
import { useAuthStore } from '@/stores/auth-store';

/**
 * One QueryClient per authentication session: cached financial responses are
 * never reused across accounts, and the previous cache is dropped from memory.
 * Late in-flight requests can only update their own, detached client.
 */
function SessionQueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  useEffect(
    () => () => {
      cancelDailyMaintenance(queryClient);
      queryClient.clear();
    },
    [queryClient],
  );
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

export function App() {
  const sessionRevision = useAuthStore((state) => state.sessionRevision);

  return (
    <TooltipProvider>
      <SessionQueryProvider key={sessionRevision}>
        <RouterProvider router={router} />
      </SessionQueryProvider>
      <Toaster
        richColors
        theme='dark'
        // Above the phone bar, so a message never covers its "+" button.
        mobileOffset={{ bottom: 'calc(env(safe-area-inset-bottom) + 5rem)' }}
      />
    </TooltipProvider>
  );
}
