// Two separate queries under a shared prefix, each refreshed on its own: a write that touches only goals does not re-read
// every contribution the user has ever made.

export const investmentKeys = {
  all: (userId: string) => ["investments", userId] as const,
  goals: (userId: string) => ["investments", userId, "goals"] as const,
  contributions: (userId: string) => ["investments", userId, "contributions"] as const,
};
