/** Runs one async task at a time; a call made while one is running is ignored. */
export function createSingleFlight(): (task: () => Promise<void>) => Promise<void> {
  let running = false;
  return async (task) => {
    if (running) return;
    running = true;
    try {
      await task();
    } finally {
      running = false;
    }
  };
}
