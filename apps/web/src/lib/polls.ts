/** The server's limits. */
export const QUESTION_LENGTH = 200;
export const OPTION_LENGTH = 100;
export const LEAST_OPTIONS = 2;
export const MOST_OPTIONS = 10;

/** What is wrong with a poll, if anything. Empty fields are left out. */
export function checkPoll(question: string, options: string[]): { question?: string; options?: string; body: { question: string; options: string[] } } {
  const written = options.map((text) => text.trim()).filter(Boolean);
  const isTwice = new Set(written.map((text) => text.toLocaleLowerCase())).size < written.length;
  return {
    question: question.trim() ? undefined : "Enter a question.",
    options: written.length < LEAST_OPTIONS ? "Enter at least two options." : isTwice ? "Two options are the same." : undefined,
    body: { question: question.trim(), options: written },
  };
}
