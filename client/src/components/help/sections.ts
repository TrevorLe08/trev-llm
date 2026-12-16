import { Bot, Boxes, CircleHelp, FileOutput, FolderKanban, Gauge, Keyboard, LayoutDashboard, MessageSquare, NotebookText, Plug, Puzzle, Rocket, ScanSearch, Shapes, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';

export type HelpLang = 'vi' | 'en';

export interface HelpSection {
  id: string; // the address: /help/<id>
  group: 0 | 1 | 2; // the Help index's heading it sits under (GROUPS)
  icon: LucideIcon;
  title: Record<HelpLang, string>;
  summary: Record<HelpLang, string>;
}

// The Help index's headings.
export const GROUPS: Record<HelpLang, string>[] = [
  { vi: 'Bắt đầu', en: 'Getting started' },
  { vi: 'Học và làm việc', en: 'Studying and working' },
  { vi: 'Thiết lập', en: 'Setting up' },
];

// In reading order. The guides' text is in guides.ts, under the same ids.
export const SECTIONS: HelpSection[] = [
  { id: 'quick-start', group: 0, icon: Rocket, title: { vi: 'Bắt đầu nhanh', en: 'Quick start' }, summary: { vi: 'App dùng AI để học: làm được gì, thêm provider, chọn model và gửi tin nhắn đầu tiên.', en: 'An app that uses AI to study: what it does, adding a provider, picking a model, your first message.' } },
  { id: 'chat', group: 0, icon: MessageSquare, title: { vi: 'Chat hiệu quả', en: 'Chatting well' }, summary: { vi: 'Đính kèm, Thinking, Tools, lệnh /, nhánh, tìm kiếm và tạo ảnh.', en: 'Attachments, Thinking, Tools, / commands, branches, search and pictures.' } },
  { id: 'context', group: 0, icon: Gauge, title: { vi: 'Token và context', en: 'Tokens and context' }, summary: { vi: 'Đọc ô Context, dùng /compact, tiết kiệm token và giới hạn chi tiêu cho API key trả phí.', en: 'Read the Context panel, use /compact, save tokens and cap what a paid API key spends.' } },
  { id: 'shortcuts', group: 0, icon: Keyboard, title: { vi: 'Phím tắt', en: 'Keyboard shortcuts' }, summary: { vi: 'Tìm kiếm, chat mới, chuyển Chat và Agent, ô nhập, thẻ của agent, ghi chú.', en: 'Search, new chat, switching Chat and Agent, the message box, the agent card, notes.' } },
  { id: 'projects', group: 1, icon: FolderKanban, title: { vi: 'Trevs', en: 'Trevs' }, summary: { vi: 'Instructions, Sources và file do AI tạo cho việc dài hơi.', en: 'Instructions, Sources and AI-made files for long work.' } },
  { id: 'notebooks', group: 1, icon: NotebookText, title: { vi: 'Notebooks', en: 'Notebooks' }, summary: { vi: 'Hỏi đáp có trích dẫn từ tài liệu, ghi chú, /tutor, OCR, tóm tắt và Studio.', en: 'Cited answers from your documents, notes, /tutor, OCR, summaries and Studio.' } },
  { id: 'agent', group: 1, icon: Bot, title: { vi: 'Agent', en: 'Agent' }, summary: { vi: 'Việc nhiều bước trong project (nhiều folder), notebook hay trong app: duyệt, review file, Undo, worktree và Git, lệnh nền, trình duyệt, web, Ultracode.', en: 'Multi-step jobs in a local project (multiple folders), your notebooks or the app: approvals, file review, Undo, worktrees and Git, background commands, browser, web, Ultracode.' } },
  { id: 'embedding', group: 1, icon: ScanSearch, title: { vi: 'Embedding (tìm theo nghĩa)', en: 'Embedding (search by meaning)' }, summary: { vi: 'Notebook tìm đoạn văn theo nghĩa: bật, tạo vector, chọn model local hay cloud.', en: 'Notebooks find passages by meaning: turn it on, make the vectors, pick a local or cloud model.' } },
  { id: 'files', group: 1, icon: FileOutput, title: { vi: 'AI tạo file', en: 'AI-made files' }, summary: { vi: 'Word, Excel, PowerPoint, PDF và quy ước slide.', en: 'Word, Excel, PowerPoint, PDF and slide conventions.' } },
  { id: 'interactive', group: 1, icon: LayoutDashboard, title: { vi: 'Giao diện thông minh', en: 'Interactive answers' }, summary: { vi: 'Biểu đồ, máy tính, checklist, quiz ngay trong chat.', en: 'Charts, calculators, checklists and quizzes in the chat.' } },
  { id: 'ui-gallery', group: 1, icon: Shapes, title: { vi: 'Thư viện giao diện thông minh', en: 'Interactive UI gallery' }, summary: { vi: 'Minh họa sống từng loại giao diện trong chat và Studio của notebook, bấm thử được ngay.', en: 'A live example of every interface in the chat and in a notebook’s Studio, to click right here.' } },
  { id: 'models', group: 2, icon: Boxes, title: { vi: 'Models và icon', en: 'Models and icons' }, summary: { vi: 'Chat models và Roles (Embedding, Image, Voice, Vision OCR, Title, Decision, Agent); sao, Test, giá, cài đặt từng model, icon và llama.cpp.', en: 'Chat models and Roles (Embedding, Image, Voice, Vision OCR, Title, Decision, Agent); stars, Test, prices, per-model settings, icons and llama.cpp.' } },
  { id: 'privacy', group: 2, icon: ShieldCheck, title: { vi: 'Riêng tư', en: 'Privacy' }, summary: { vi: 'Local và Cloud, Local only, khóa app.', en: 'Local vs Cloud, Local only, app lock.' } },
  { id: 'personalization', group: 2, icon: Sparkles, title: { vi: 'Cá nhân hóa', en: 'Personalization' }, summary: { vi: 'Hồ sơ, giọng văn, định dạng câu trả lời và giao diện app.', en: 'Profile, tone, answer format and the app’s look.' } },
  { id: 'mcp', group: 2, icon: Plug, title: { vi: 'MCP', en: 'MCP' }, summary: { vi: 'Nối công cụ ngoài cho AI và kiểm soát quyền.', en: 'Connect outside tools and control permissions.' } },
  { id: 'skills', group: 2, icon: Puzzle, title: { vi: 'Skills', en: 'Skills' }, summary: { vi: 'Dạy AI một quy trình, gọi bằng /tên-skill; chọn nơi dùng (Chat, Agent) và chế độ thủ công.', en: 'Teach the AI a routine, call it with /skill-name; pick where it works (Chat, Agent) and manual mode.' } },
  { id: 'troubleshooting', group: 2, icon: CircleHelp, title: { vi: 'Xử lý sự cố', en: 'Troubleshooting' }, summary: { vi: 'Model không trả lời, không thấy model, quên mật khẩu…', en: 'Model will not answer, no models listed, forgot password…' } },
];

