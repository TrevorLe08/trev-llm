import type { HelpLang } from './sections.ts';
import { DEFAULT_HOTKEYS, type HotkeyId } from '../../lib/hotkeys.ts';

// The app's keyboard shortcuts, for the Help page (Shortcuts.tsx draws them as keys) and the agent's app_help (as a
// Markdown table, below). Plain data: the server reads it through guides.ts. The global ones are handled in
// components/layout/Sidebar.tsx; the others where they work (the message box, the agent's card, Search, notes).
export interface Shortcut {
  id?: HotkeyId; // a global one, which Help lets the user change (lib/hotkeys.ts)
  keys: string[][]; // each way to press it, e.g. [['Ctrl', 'K']]; ['1–4'] for a range
  label: Record<HelpLang, string>;
}
export interface ShortcutGroup {
  title: Record<HelpLang, string>;
  items: Shortcut[];
}

export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: { vi: 'Đi lại trong app', en: 'Getting around' },
    items: [
      { id: 'search', keys: [DEFAULT_HOTKEYS.search], label: { vi: 'Tìm chat, Trev, notebook', en: 'Search chats, Trevs and notebooks' } },
      { id: 'newChat', keys: [DEFAULT_HOTKEYS.newChat], label: { vi: 'Chat mới (ở Agent: task mới)', en: 'New chat (in Agent: new task)' } },
      { id: 'toChat', keys: [DEFAULT_HOTKEYS.toChat], label: { vi: 'Sang Chat (Trev, notebook, chat)', en: 'Switch to Chat (Trevs, notebooks, chats)' } },
      { id: 'toAgent', keys: [DEFAULT_HOTKEYS.toAgent], label: { vi: 'Sang Agent (Code)', en: 'Switch to Agent (Code)' } },
      { id: 'sidebar', keys: [DEFAULT_HOTKEYS.sidebar], label: { vi: 'Ẩn / hiện thanh bên', en: 'Hide or show the sidebar' } },
    ],
  },
  {
    title: { vi: 'Ô nhập tin nhắn', en: 'Message box' },
    items: [
      { keys: [['Enter']], label: { vi: 'Gửi', en: 'Send' } },
      { keys: [['Shift', 'Enter']], label: { vi: 'Xuống dòng', en: 'New line' } },
      { keys: [['/']], label: { vi: 'Lệnh (ở đầu ô) và skill (đầu ô hoặc sau dấu cách)', en: 'Commands (at the start) and skills (at the start or after a space)' } },
      { keys: [['↑'], ['↓']], label: { vi: 'Chọn trong menu lệnh', en: 'Move in the command menu' } },
      { keys: [['Tab'], ['Enter']], label: { vi: 'Dùng lệnh đang chọn', en: 'Use the picked command' } },
      { keys: [['Esc']], label: { vi: 'Đóng menu lệnh', en: 'Close the command menu' } },
    ],
  },
  {
    title: { vi: 'Thẻ hỏi và xin phép của agent', en: "The agent's questions and approvals" },
    items: [
      { keys: [['1–4']], label: { vi: 'Chọn một lựa chọn', en: 'Pick a choice' } },
      { keys: [['Enter']], label: { vi: 'Xác nhận', en: 'Confirm' } },
      { keys: [['Esc']], label: { vi: 'Thu gọn thẻ', en: 'Fold the card' } },
    ],
  },
  {
    title: { vi: 'Panel của lượt agent', en: "An agent run's panel" },
    items: [
      { keys: [['Ctrl', 'P']], label: { vi: 'Mở nhanh một file (tab Files)', en: 'Go to a file (Files tab)' } },
      { keys: [['Ctrl', 'Shift', 'Y']], label: { vi: 'Hiện / ẩn cây folder cạnh file đang xem', en: 'Show or hide the folder tree beside a file' } },
      { keys: [['Ctrl', 'Shift', '\\']], label: { vi: 'Mở rộng khung trình duyệt', en: 'Expand the browser view' } },
    ],
  },
  {
    title: { vi: 'Ô tìm kiếm', en: 'Search' },
    items: [
      { keys: [['↑'], ['↓']], label: { vi: 'Đi qua các kết quả', en: 'Move through the results' } },
      { keys: [['Enter']], label: { vi: 'Mở kết quả đang chọn', en: 'Open the picked result' } },
      { keys: [['Tab'], ['Shift', 'Tab']], label: { vi: 'Đổi loại (chat, Trev, notebook…)', en: 'Switch the kind (chats, Trevs, notebooks…)' } },
    ],
  },
  {
    title: { vi: 'Ghi chú và sơ đồ tư duy trong notebook', en: 'Notebook notes and mind maps' },
    items: [
      { keys: [['Ctrl', 'B']], label: { vi: 'In đậm (khi đang gõ ghi chú)', en: 'Bold (while writing a note)' } },
      { keys: [['Ctrl', 'I']], label: { vi: 'In nghiêng', en: 'Italic' } },
      { keys: [['Ctrl', 'K']], label: { vi: 'Chèn liên kết', en: 'Insert a link' } },
      { keys: [['Enter']], label: { vi: 'Tiếp tục danh sách hay trích dẫn', en: 'Go on with a list or a quote' } },
      { keys: [['Ctrl', 'Scroll']], label: { vi: 'Phóng to / thu nhỏ sơ đồ tư duy', en: 'Zoom a mind map' } },
    ],
  },
  {
    title: { vi: 'Slide và video trong Studio', en: 'Slides and video in Studio' },
    items: [
      { keys: [['←'], ['→']], label: { vi: 'Đổi trang slide, hoặc tua ±10 giây khi xem video', en: 'Previous or next slide, or seek ±10 s in a video' } },
      { keys: [['Space'], ['K']], label: { vi: 'Phát / tạm dừng video', en: 'Play or pause a video' } },
      { keys: [['F']], label: { vi: 'Toàn màn hình: trình chiếu slide (Present) hoặc xem video', en: 'Fullscreen: present the slides, or watch a video' } },
      { keys: [['Space'], ['Page Down']], label: { vi: 'Sang slide tiếp khi đang trình chiếu', en: 'Next slide while presenting' } },
      { keys: [['C']], label: { vi: 'Bật / tắt phụ đề (video)', en: 'Toggle subtitles (video)' } },
    ],
  },
];

// The guide as text (app_help and the page's intro): on the page the tables are drawn by Shortcuts.tsx instead.
export const shortcutsIntro = (lang: HelpLang) =>
  lang === 'vi'
    ? 'Phím tắt của Trev LLM. Trên macOS, **Ctrl** là **⌘ Cmd**. Phím tắt của một chỗ (ô nhập, thẻ của agent, ghi chú) chỉ chạy khi bạn đang ở đó; khi đang gõ ghi chú, **Ctrl + B** và **Ctrl + K** là của ghi chú. Các phím của **Đi lại trong app** đổi được: bấm vào phím ở bảng dưới rồi nhấn tổ hợp mới (có Ctrl hoặc Alt); nút ↺ đưa về phím mặc định.'
    : "Trev LLM's keyboard shortcuts. On macOS, **Ctrl** is **⌘ Cmd**. The shortcuts of one place (the message box, the agent's card, notes) work while you are in it; while you write a note, **Ctrl + B** and **Ctrl + K** are the note's. The keys of **Getting around** can be changed: click them in the table below and press the new keys (with Ctrl or Alt); ↺ puts back the default.";
export const shortcutsGuide = (lang: HelpLang) =>
  [
    shortcutsIntro(lang),
    ...SHORTCUTS.map((g) => [`## ${g.title[lang]}`, '', `| ${lang === 'vi' ? 'Việc' : 'Action'} | ${lang === 'vi' ? 'Phím' : 'Keys'} |`, '|---|---|', ...g.items.map((s) => `| ${s.label[lang]} | ${s.keys.map((k) => k.join(' + ')).join(lang === 'vi' ? ' hoặc ' : ' or ')} |`)].join('\n')),
  ].join('\n\n');
