/** 每个节点、每种操作分别防止重入和迟到写回，不触及其他任务。 */
export class SceneJobGate {
  private jobs = new Map<string, AbortController>();

  begin(key: string, fingerprint: string, read: () => string | undefined, external?: AbortSignal) {
    this.jobs.get(key)?.abort();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    external?.addEventListener('abort', cancel, { once: true });
    if (external?.aborted) controller.abort();
    this.jobs.set(key, controller);
    return {
      signal: controller.signal,
      owner: () => this.jobs.get(key) === controller,
      current: () => !controller.signal.aborted && this.jobs.get(key) === controller && read() === fingerprint,
      finish: () => {
        external?.removeEventListener('abort', cancel);
        if (this.jobs.get(key) === controller) this.jobs.delete(key);
      },
    };
  }

  cancel(key: string) { this.jobs.get(key)?.abort(); }
}
