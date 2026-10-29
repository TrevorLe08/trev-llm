// A button in a reply's interface puts its prompt in the chat box (Composer listens), so the user sees and sends it
// with every check the chat box makes (model, cloud, streaming).
const EVENT = 'trev:compose';

export const compose = (text: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: text }));

export function onCompose(f: (text: string) => void) {
  const h = (e: Event) => f((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

// Reply in the right-click menu (components/layout/RightClickMenu.tsx): the text the user quotes, shown above the chat box.
// `away`: the menu then opens another chat, whose box takes the quote once it is there (takeReply), not the box shown now.
const REPLY = 'trev:reply';
let pending = '';

export const replyTo = (text: string, away = false) => {
  pending = text;
  window.dispatchEvent(new CustomEvent(REPLY, { detail: away }));
};

export const takeReply = () => {
  const t = pending;
  pending = '';
  return t;
};

// f(away) on every Reply: a chat box takes the quote unless away; a Studio item closes so the chat can be seen.
export function onReply(f: (away: boolean) => void) {
  const h = (e: Event) => f((e as CustomEvent<boolean>).detail);
  window.addEventListener(REPLY, h);
  return () => window.removeEventListener(REPLY, h);
}
