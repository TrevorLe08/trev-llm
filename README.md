# Web GenAI

Web chat chạy local với model từ **LM Studio** và **9router** (OpenAI-compatible).

## Chạy

1. Bật LM Studio server (Developer → Start Server, cổng 1234) và/hoặc 9router (cổng 20128).
2. Cài và chạy:

```bash
pnpm install
pnpm dev
```

Mở http://localhost:5173. API chạy ở `127.0.0.1:3001` (đổi bằng biến `API_PORT`).

3. Nếu 9router bật yêu cầu API key: vào **Cài đặt** → nhập key → Lưu → Test kết nối.

## Chạy model local bằng llama.cpp (không cần LM Studio)

1. Cài llama.cpp: `winget install ggml.llamacpp` (web tự tìm `llama-server`).
2. Trang **Models** → chọn provider **llama.cpp** → thêm thư mục chứa file `.gguf` (dùng lại được thư mục model của LM Studio, ví dụ `E:\.lmstudio\models`), chọn GPU → Lưu cài đặt.
3. Web tự bật `llama-server` ở chế độ router (chỉ nghe 127.0.0.1, có API key ngẫu nhiên) khi cần, và tắt cùng web. Model được nạp khi chat hoặc bấm **Nạp**, có hiện % tiến độ.
4. **Cấu hình nạp** từng model (context, GPU offload, batch, Flash Attention, KV cache, mmap/mlock, giới hạn suy nghĩ, tham số khác) được ghi vào `server/data/llama/models.ini`. Đổi cấu hình khi model đang nạp thì lần dùng sau model tự nạp lại.
5. **Cấu hình** (system prompt, sampling) là riêng, áp dụng mỗi lần gửi tin.
6. Card NVIDIA: bản CUDA đọc prompt nhanh hơn rõ (RTX 5050, Nemotron 4B: ~2.750 so với ~1.850 tok/s). Tải `llama-<bản>-bin-win-cuda-13.4-x64.zip` và `cudart-llama-bin-win-cuda-13.4-x64.zip` từ [release llama.cpp](https://github.com/ggml-org/llama.cpp/releases), giải nén chung một thư mục (máy này: `server/data/llama/bin/cuda-b11680`), rồi ở trang Models nhập đường dẫn `llama-server.exe` và chọn GPU `CUDA0`. Không cần cài CUDA Toolkit, chỉ cần driver NVIDIA mới.

## MCP và Skills

Vào **Cài đặt → MCP / Skills**, rồi bật "Công cụ" ở ô nhập tin nhắn khi chat. Model phải hỗ trợ tool calling.

- **MCP**: stdio (chạy lệnh như `npx -y @modelcontextprotocol/server-filesystem <thư mục>`) hoặc HTTP (URL + header). Có thể dán JSON `mcpServers` giống Claude Desktop / LM Studio.
- **Skills**: thư mục có `SKILL.md` (front matter `name`, `description`) kèm tuỳ ý `scripts/`, `references/`, `assets/`. Thêm bằng upload `.zip` hoặc upload thư mục; skill được chép vào `server/data/skills/`. Bấm vào skill để xem mô tả và từng file. Gõ `/tên-skill` ở bất kỳ đâu trong tin nhắn (đầu ô hoặc sau dấu cách) để dùng. AI đọc skill bằng `skill_read` và chạy script bằng `skill_run` (python / node / powershell / bash / cmd, cwd là thư mục skill).
- Mỗi lần AI gọi tool MCP hoặc chạy script đều hỏi trước (Cho phép / Luôn cho phép / Từ chối). Danh sách "Luôn cho phép" quản lý ở tab **Quyền tool**. Đọc file trong skill không cần hỏi.

## Lệnh /compact

Gõ `/compact` (có thể thêm yêu cầu phía sau, ví dụ `/compact giữ lại các quyết định về code`) để model tóm tắt hội thoại. Từ tin nhắn sau, model chỉ nhận bản tóm tắt + các tin mới, đỡ tốn token. Bản tóm tắt hiện thành dải "Conversation compacted" bấm vào để xem; tin nhắn phía trên được làm mờ (vẫn đọc lại được). Muốn có lại toàn bộ lịch sử thì sửa một tin nhắn trước điểm gộp để rẽ nhánh.

## Cấu trúc

- `server/` — Express 5 + `node:sqlite`. Dữ liệu ở `server/data/` (app.db + file đính kèm).
  - `src/core/` — DB, lỗi HTTP, job chạy nền (SSE), kiểm tra mạng.
  - `src/models/` — provider, Auto, cài đặt từng model, llama.cpp, đọc GGUF, tách `<think>`.
  - `src/chat/` — sinh câu trả lời: `generate.ts` (Auto, vòng tool, lưu kết quả), `stream.ts` (đọc stream + watchdog), `history.ts` (dựng tin nhắn gửi model), `store.ts` (truy vấn hội thoại), `context.ts`, `tree.ts`, `schema.ts`.
  - `src/tools/` — MCP và skills.
  - `src/routes/` — các router Express, chỉ nhận request và gọi các module trên.
  - Test nằm cạnh module (`*.test.ts`).
- `client/` — React 19 + Vite + Tailwind v4 + zustand. Import trong client dùng `@/…` (= `client/src/`).
  - `src/api/` — gọi server (`client.ts`: `api`, `sse`), các query TanStack, trạng thái mạng, llama.cpp.
  - `src/state/` — zustand: `store.ts` (cài đặt giao diện, theme), `chat.ts` (gửi / stream / stop / nhánh), `models.ts` (chọn model, test, preset).
  - `src/pages/` — mỗi route một trang (`router.tsx` nối chúng lại).
  - `src/components/` — `chat/`, `layout/`, `models/`, `mcp/`, `skills/`, `profile/`; `ui/` là shadcn.
  - `src/lib/` — hàm thuần + test.

## Lệnh

- `pnpm test` — test của server và client.
- `pnpm build` — typecheck server, build client.
