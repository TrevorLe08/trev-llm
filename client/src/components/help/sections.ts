import { Bot, Boxes, CircleHelp, FileOutput, FolderKanban, Gauge, LayoutDashboard, MessageSquare, NotebookText, Plug, Puzzle, Rocket, ScanSearch, Shapes, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';

export type HelpLang = 'vi' | 'en';

export interface HelpSection {
  id: string; // the address: /help/<id>
  icon: LucideIcon;
  title: Record<HelpLang, string>;
  summary: Record<HelpLang, string>;
}

// In reading order. The guides' text is in guides.ts, under the same ids.
export const SECTIONS: HelpSection[] = [
  { id: 'quick-start', icon: Rocket, title: { vi: 'Bắt đầu nhanh', en: 'Quick start' }, summary: { vi: 'App dùng AI để học: làm được gì, thêm provider, chọn model và gửi tin nhắn đầu tiên.', en: 'An app that uses AI to study: what it does, adding a provider, picking a model, your first message.' } },
  { id: 'chat', icon: MessageSquare, title: { vi: 'Chat hiệu quả', en: 'Chatting well' }, summary: { vi: 'Đính kèm, Thinking, Tools, lệnh /, nhánh và tìm kiếm.', en: 'Attachments, Thinking, Tools, / commands, branches and search.' } },
  { id: 'context', icon: Gauge, title: { vi: 'Token và context', en: 'Tokens and context' }, summary: { vi: 'Đọc ô Context, dùng /compact và tiết kiệm token.', en: 'Read the Context panel, use /compact and save tokens.' } },
  { id: 'projects', icon: FolderKanban, title: { vi: 'Trevs', en: 'Trevs' }, summary: { vi: 'Instructions, Sources và file do AI tạo cho việc dài hơi.', en: 'Instructions, Sources and AI-made files for long work.' } },
  { id: 'notebooks', icon: NotebookText, title: { vi: 'Notebooks', en: 'Notebooks' }, summary: { vi: 'Hỏi đáp có trích dẫn từ tài liệu, OCR, tóm tắt và Studio.', en: 'Cited answers from your documents, OCR, summaries and Studio.' } },
  { id: 'agent', icon: Bot, title: { vi: 'Agent', en: 'Agent' }, summary: { vi: 'Giao việc nhiều bước trên một folder, các notebook hay ngay trong app, duyệt, Undo.', en: 'Multi-step tasks in a folder, your notebooks or the app itself, approval, Undo.' } },
  { id: 'embedding', icon: ScanSearch, title: { vi: 'Embedding (tìm theo nghĩa)', en: 'Embedding (search by meaning)' }, summary: { vi: 'Notebook tìm đoạn văn theo nghĩa: bật, tạo vector, chọn model local hay cloud.', en: 'Notebooks find passages by meaning: turn it on, make the vectors, pick a local or cloud model.' } },
  { id: 'files', icon: FileOutput, title: { vi: 'AI tạo file', en: 'AI-made files' }, summary: { vi: 'Word, Excel, PowerPoint, PDF và quy ước slide.', en: 'Word, Excel, PowerPoint, PDF and slide conventions.' } },
  { id: 'interactive', icon: LayoutDashboard, title: { vi: 'Giao diện thông minh', en: 'Interactive answers' }, summary: { vi: 'Biểu đồ, máy tính, checklist, quiz ngay trong chat.', en: 'Charts, calculators, checklists and quizzes in the chat.' } },
  { id: 'models', icon: Boxes, title: { vi: 'Models và icon', en: 'Models and icons' }, summary: { vi: 'Tab Text, Embedding, Image, Voice; sao, Test, cài đặt từng model, icon và llama.cpp.', en: 'Text, Embedding, Image and Voice tabs; stars, Test, per-model settings, icons and llama.cpp.' } },
  { id: 'privacy', icon: ShieldCheck, title: { vi: 'Riêng tư', en: 'Privacy' }, summary: { vi: 'Local và Cloud, Local only, khóa app.', en: 'Local vs Cloud, Local only, app lock.' } },
  { id: 'personalization', icon: Sparkles, title: { vi: 'Cá nhân hóa', en: 'Personalization' }, summary: { vi: 'Hồ sơ, giọng văn và định dạng câu trả lời.', en: 'Profile, tone and answer format.' } },
  { id: 'mcp', icon: Plug, title: { vi: 'MCP', en: 'MCP' }, summary: { vi: 'Nối công cụ ngoài cho AI và kiểm soát quyền.', en: 'Connect outside tools and control permissions.' } },
  { id: 'skills', icon: Puzzle, title: { vi: 'Skills', en: 'Skills' }, summary: { vi: 'Dạy AI một quy trình, gọi bằng /tên-skill.', en: 'Teach the AI a routine, call it with /skill-name.' } },
  { id: 'troubleshooting', icon: CircleHelp, title: { vi: 'Xử lý sự cố', en: 'Troubleshooting' }, summary: { vi: 'Model không trả lời, không thấy model, quên mật khẩu…', en: 'Model will not answer, no models listed, forgot password…' } },
  { id: 'ui-gallery', icon: Shapes, title: { vi: 'Thư viện giao diện thông minh', en: 'Interactive UI gallery' }, summary: { vi: 'Minh họa sống từng loại giao diện trong chat và Studio của notebook, bấm thử được ngay.', en: 'A live example of every interface in the chat and in a notebook’s Studio, to click right here.' } },
];

