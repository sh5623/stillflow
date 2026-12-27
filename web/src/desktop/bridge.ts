interface Bridge {
  postMessage(message: { command: string; [key: string]: unknown }): Promise<unknown>;
}
const bridge = (window as Window & { webkit?: { messageHandlers?: { brain?: Bridge } } }).webkit
  ?.messageHandlers?.brain;
export const desktop = !!bridge;

export async function request<T>(command: string, values: Record<string, unknown> = {}) {
  if (!bridge) throw new Error("Open Stillflow for Mac.");
  return (await bridge.postMessage({ command, ...values })) as T;
}
