import { createContext, useContext } from 'react';

// A button in a reply's interface puts its prompt in the chat box (Composer listens), so the user sees and sends it
// with every check the chat box makes (model, cloud, streaming).
const EVENT = 'trev:compose';

// `add`: after what is typed there already, instead of in its place
export const compose = (text: string, add = false) => window.dispatchEvent(new CustomEvent(EVENT, { detail: { text, add } }));

// Only the latest answer's interface writes into the chat box: in an older one (UiOld, set by MessageItem) these
// buttons show but are off, so a block from earlier in the chat cannot put words in the user's mouth now. Ticking,
// flipping and sorting still work there.
export const UiOld = createContext(false);
export const OLD_TITLE = "Only the latest answer's buttons write into the chat box";
export const useCompose = () => (useContext(UiOld) ? null : compose);

// A page with no chat box that opens one (a skill's Use now): the text waits for that box to take it when it mounts.
let waiting = '';
export const composeAway = (text: string) => void (waiting = text);
export const takeCompose = () => {
  const t = waiting;
  waiting = '';
  return t;
};

export function onCompose(f: (text: string, add: boolean) => void) {
  const h = (e: Event) => {
    const { text, add } = (e as CustomEvent<{ text: string; add: boolean }>).detail;
    f(text, add);
  };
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
