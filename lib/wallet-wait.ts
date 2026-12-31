// End only this UI attempt. The phone may still deliver an old response later.
export async function walletWait<T>(
  work: Promise<T>,
  signal: AbortSignal,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void = () => {};
  const stop = new Promise<never>((_, reject) => {
    cancel = () => reject(Error("Wallet request cancelled"));
    timer = setTimeout(() => reject(Error(timeoutMessage)), timeoutMs);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
  });
  try {
    const result = await Promise.race([work, stop]);
    if (signal.aborted) throw Error("Wallet request cancelled");
    return result;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
