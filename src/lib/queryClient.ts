import { QueryClient } from "@tanstack/react-query";

// Module-level singleton so non-React code (AuthProvider.signOut) can purge
// the cache on sign-out — without this, the previous user's queries remain
// cached on shared devices until a refetch happens (audit phase 4, finding 2.2).
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 1000 * 60 * 2, // 2 minutes
      retry: 1,
    },
  },
});
