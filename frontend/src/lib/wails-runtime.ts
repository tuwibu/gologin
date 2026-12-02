// Importing @wailsio/runtime also registers frameless dragging (--wails-draggable) and the event
// bridge, so this module must load at startup.
import { Application, Events, Window } from '@wailsio/runtime';

/** True inside the Wails WebView2 host; false in a plain browser (e.g. `vite` alone). */
export const isWails = (): boolean =>
  typeof window !== 'undefined' &&
  !!(window as { chrome?: { webview?: { postMessage?: unknown } } }).chrome?.webview?.postMessage;

// Go emits a single payload per event; it arrives as the callback's only argument.
export function EventsOn<T>(eventName: string, callback: (payload: T) => void): () => void {
  if (!isWails()) return () => {};
  return Events.On(eventName, (ev) => callback(ev.data as T));
}

export function Quit(): void {
  if (!isWails()) return;
  void Application.Quit();
}

export function WindowMinimise(): void {
  if (!isWails()) return;
  void Window.Minimise();
}

export function WindowToggleMaximise(): void {
  if (!isWails()) return;
  void Window.ToggleMaximise();
}
