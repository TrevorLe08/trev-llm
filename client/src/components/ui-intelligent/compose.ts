// A button in a reply's interface puts its prompt in the chat box (Composer listens), so the user sees and sends it
// with every check the chat box makes (model, cloud, streaming).
const EVENT = 'trev:compose';

export const compose = (text: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: text }));

export function onCompose(f: (text: string) => void) {
  const h = (e: Event) => f((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}
