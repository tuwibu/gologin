import * as App from '../../bindings/gologin/app.js';

/** Error thrown by every `api.*` call; `message` is the Go error text, ready to show in a toast. */
export class AppError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AppError';
  }
}

function messageOf(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  const m = (err as { message?: unknown } | null)?.message;
  return typeof m === 'string' ? m : 'Unknown error';
}

type AppBindings = typeof App;
type Api = {
  [K in keyof AppBindings]: AppBindings[K] extends (...a: infer A) => Promise<infer R> ? (...a: A) => Promise<R> : never;
};

/**
 * Generated Wails bindings (`App.*`) with failures normalised to `AppError`.
 * Usage: `const list = await api.ListProfiles(filter)` — same names/args as bindings/gologin/app.ts.
 */
export const api = Object.fromEntries(
  Object.entries(App).map(([name, fn]) => [
    name,
    async (...args: unknown[]) => {
      try {
        return await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
      } catch (err) {
        throw new AppError(messageOf(err), { cause: err });
      }
    },
  ]),
) as Api;

/** Message of any thrown value, for toasts. */
export function errorMessage(err: unknown, fallback: string): string {
  return messageOf(err) || fallback;
}
