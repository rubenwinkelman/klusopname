export type UploadTask = () => Promise<void>;

export class BackgroundUploadQueue {
  private queue: UploadTask[] = [];
  private running = false;
  private totalCount = 0;
  private completedCount = 0;
  private failedCount = 0;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  getStats(): { pending: number; total: number; completed: number; failed: number } {
    return {
      pending: this.totalCount - this.completedCount - this.failedCount,
      total: this.totalCount,
      completed: this.completedCount,
      failed: this.failedCount,
    };
  }

  enqueue(task: UploadTask): void {
    this.totalCount++;
    this.queue.push(task);
    this.notify();
    if (!this.running) {
      void this.process();
    }
  }

  private async process(): Promise<void> {
    this.running = true;
    while (this.queue.length > 0) {
      const task = this.queue.shift()!;
      let ok = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await task();
          ok = true;
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        }
      }
      if (ok) {
        this.completedCount++;
      } else {
        this.failedCount++;
      }
      this.notify();
    }
    this.running = false;
    this.notify();
  }

  async waitForAll(): Promise<{ failed: number }> {
    if (!this.running && this.queue.length === 0) {
      return { failed: this.failedCount };
    }
    return new Promise((resolve) => {
      const unsub = this.subscribe(() => {
        if (!this.running && this.queue.length === 0) {
          unsub();
          resolve({ failed: this.failedCount });
        }
      });
    });
  }
}
