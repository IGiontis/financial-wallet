// Goals and contributions are two separate queries under a shared prefix. Each
// is fetched once no matter how many components ask for it, and each is
// refreshed on its own: a write that touches only goals does not re-read every
// contribution the user has ever made.

export const investmentKeys = {
  all: (userId: string) => ["investments", userId] as const,
  goals: (userId: string) => ["investments", userId, "goals"] as const,
  contributions: (userId: string) => ["investments", userId, "contributions"] as const,
};
