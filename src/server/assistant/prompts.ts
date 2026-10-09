// Pure constants (safe to import from client components).
export const SUGGESTED_PROMPTS = [
  "Show me all overdue projects assigned to the development team and summarize the biggest risks",
  "Which tasks are overdue for Maya Chen?",
  "What is the workload of the Development team?",
  "Who are the top 5 customers by revenue?",
] as const;

export const MAX_QUESTION_LENGTH = 500;
export const REFUSED_MESSAGE = "I can only read your workspace data. I can't create, change or delete anything.";
