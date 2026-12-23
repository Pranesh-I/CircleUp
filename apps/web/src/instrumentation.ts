export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { requireConfig } = await import("./server/startup");
    requireConfig();
  }
}
