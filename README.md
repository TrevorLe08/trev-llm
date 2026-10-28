# Trev AI 🍌

Web chat chạy local với model từ **llama.cpp** (chạy trên máy), **9router** và API key của OpenAI, Gemini, Claude, OpenRouter. Trong app có trang **Help** (sidebar, `/help`): 15 hướng dẫn chi tiết kèm hình minh họa (mục cuối là thư viện giao diện thông minh vẽ sống, bấm thử được), mỗi phần một địa chỉ riêng (`/help/projects`, `/help/notebooks`, `/help/interactive`…), bằng tiếng Việt và tiếng Anh. Nội dung ở `client/src/components/help/guides.ts`, hình ở `client/public/help-img/`.

## Chạy

1. Bật 9router (cổng 20128) nếu dùng, hoặc cài llama.cpp để chạy model trên máy (mục bên dưới). Dùng API key của hãng thì xem mục "Dùng API key".
2. Cài và chạy:

```bash
pnpm install
pnpm dev
```

Mở http://localhost:7331. API chạy ở `127.0.0.1:7332` (đổi bằng biến `API_PORT`).

3. Nếu 9router bật yêu cầu API key: vào **Cài đặt** → nhập key → Lưu → Test kết nối.

## Dùng API key của OpenAI, Gemini, Claude…

Settings → Providers → **Add provider** → bấm **OpenAI**, **Google Gemini**, **Anthropic Claude** hoặc **OpenRouter** để điền sẵn địa chỉ, rồi dán API key (có link lấy key ngay dưới ô) → Add → **Test connection**.

- Các hãng này được gọi qua endpoint tương thích OpenAI của chính họ, nên chat, công cụ, ảnh và helper đều dùng được như 9router. App tự xử lý vài khác biệt:
  - Claude: không gửi `temperature` và `top_p` (Claude 4.7 trở lên từ chối các giá trị này); danh sách model lấy bằng header `x-api-key`.
  - OpenAI: `max_tokens` được gửi thành `max_completion_tokens` (model reasoning của OpenAI cần vậy).
  - Danh sách model của OpenAI và Gemini bỏ các model không chat được (embedding, giọng nói, tạo ảnh, video).
- Ô **Context** trong chat hiện `đã dùng / giới hạn` và phần còn lại: Gemini lấy từ danh sách model riêng của Google (`inputTokenLimit`), Claude lấy `max_input_tokens`, OpenRouter báo sẵn. Riêng OpenAI không công bố context trong danh sách model, nên với OpenAI ô này chỉ hiện số token đã dùng.
- Key lưu trên máy này (`server/data/app.db`, không mã hóa) và không bao giờ gửi về trình duyệt.
- Giới hạn: lớp tương thích OpenAI của Claude không trả phần suy nghĩ và bỏ qua `reasoning_effort`; Anthropic ghi rõ lớp này chủ yếu để thử nghiệm. Gemini ghi lớp này vẫn đang beta.
- Các provider này luôn là **Cloud**, nên Local only và hộp hỏi lại khi gửi file vẫn áp dụng.

## Chạy model local bằng llama.cpp

1. Cài llama.cpp: `winget install ggml.llamacpp` (web tự tìm `llama-server`).
2. Trang **Models** → chọn provider **llama.cpp** → thêm thư mục chứa file `.gguf` (file tải bằng app khác cũng dùng được), chọn GPU → Lưu cài đặt.
3. Web tự bật `llama-server` ở chế độ router (chỉ nghe 127.0.0.1, có API key ngẫu nhiên) khi cần, và tắt cùng web. Model được nạp khi chat hoặc bấm **Nạp**, có hiện % tiến độ.
4. **Cấu hình nạp** từng model (context, GPU offload, batch, Flash Attention, KV cache, mmap/mlock, giới hạn suy nghĩ, tham số khác) được ghi vào `server/data/llama/models.ini`. Đổi cấu hình khi model đang nạp thì lần dùng sau model tự nạp lại.
5. **Cấu hình** (system prompt, sampling) là riêng, áp dụng mỗi lần gửi tin.
6. Card NVIDIA: bản CUDA đọc prompt nhanh hơn rõ (RTX 5050, Nemotron 4B: ~2.750 so với ~1.850 tok/s). Tải `llama-<bản>-bin-win-cuda-13.4-x64.zip` và `cudart-llama-bin-win-cuda-13.4-x64.zip` từ [release llama.cpp](https://github.com/ggml-org/llama.cpp/releases), giải nén chung một thư mục (máy này: `server/data/llama/bin/cuda-b11680`), rồi ở trang Models nhập đường dẫn `llama-server.exe` và chọn GPU `CUDA0`. Không cần cài CUDA Toolkit, chỉ cần driver NVIDIA mới.

## Icon của model

Mỗi model có icon để dễ nhận ra: app tự đoán hãng theo tên (`gemini/…` → Gemini, `groq/openai/gpt-oss…` → OpenAI, `…nemotron…` → NVIDIA…), không đoán được thì hiện robot. Đổi icon ở trang **Models**: bấm icon cạnh ngôi sao → chọn **Logos** (hơn 330 logo của LobeHub, chia **Popular / Models / Providers / Apps** và có ô tìm) hoặc **Emoji** (chọn sẵn hoặc gõ/dán emoji bất kỳ); **Auto** quay lại icon tự đoán. Icon hiện ở trang Models, ô chọn model, avatar câu trả lời và ô chọn model của helper.

**Provider** cũng có icon, chọn y như vậy: Settings → Providers → bấm icon bên trái ô Name (provider mới thì chọn lúc thêm). Tự đoán theo tên và địa chỉ (`Google Gemini`, `api.openai.com`, OpenRouter, Groq, Ollama…); 9router và llama.cpp không có logo riêng nên hiện robot cho tới khi bạn chọn. Icon provider hiện ở ô chọn provider (thanh trên, trang Models, helper). Logo lấy từ [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT); logo là nhãn hiệu của từng hãng.

## MCP và Skills

Vào **Cài đặt → MCP / Skills**, rồi bật "Công cụ" ở ô nhập tin nhắn khi chat. Model phải hỗ trợ tool calling.

- **MCP**: stdio (chạy lệnh như `npx -y @modelcontextprotocol/server-filesystem <thư mục>`) hoặc HTTP (URL + header). Có thể dán JSON `mcpServers` giống Claude Desktop.
- **Skills**: thư mục có `SKILL.md` (front matter `name`, `description`) kèm tuỳ ý `scripts/`, `references/`, `assets/`. Thêm bằng upload `.zip` hoặc upload thư mục; skill được chép vào `server/data/skills/`. Bấm vào skill để xem mô tả và từng file. Gõ `/tên-skill` ở bất kỳ đâu trong tin nhắn (đầu ô hoặc sau dấu cách) để dùng. AI đọc skill bằng `skill_read` và chạy script bằng `skill_run` (python / node / powershell / bash / cmd, cwd là thư mục skill).
- Mỗi lần AI gọi tool MCP hoặc chạy script đều hỏi trước (Cho phép / Luôn cho phép / Từ chối). Danh sách "Luôn cho phép" quản lý ở tab **Quyền tool**. Đọc file trong skill không cần hỏi.

## Lệnh /compact

Gõ `/compact` (có thể thêm yêu cầu phía sau, ví dụ `/compact giữ lại các quyết định về code`) để model tóm tắt hội thoại. Từ tin nhắn sau, model chỉ nhận bản tóm tắt + các tin mới, đỡ tốn token. Bản tóm tắt hiện thành dải "Conversation compacted" bấm vào để xem; tin nhắn phía trên được làm mờ (vẫn đọc lại được). Muốn có lại toàn bộ lịch sử thì sửa một tin nhắn trước điểm gộp để rẽ nhánh.

## Projects

Sidebar → **Projects** → nút thư mục "+" để tạo project. Mỗi project có **Instructions** và **Sources** (file nguồn).

- **Sources:** thêm từng file hoặc cả **folder** (nút Add → Folder, hoặc kéo thả). Nhận PDF, Word `.docx`, Excel `.xlsx`, PowerPoint `.pptx`, text, Markdown, CSV, code, LaTeX… và **ảnh**. Không đọc chữ trong bản scan hay hình; không hỗ trợ `.doc`/`.xls`/`.ppt` cũ.
  - Tối đa 1000 file, 200 MB mỗi project. Folder giữ nguyên đường dẫn và hiện dạng cây.
  - Tải lại cùng folder thì file trùng đường dẫn được thay bằng bản mới.
  - Tự bỏ qua `node_modules`, `.git`, `dist`, `build`, `.venv`…
- **Sắp xếp:** rê chuột vào file hoặc folder → bút chì để đổi tên. Gõ đường dẫn có folder (`docs/bao-cao.md`) để chuyển file vào đó. Add → **New folder** để tạo folder, kể cả folder rỗng. Bạn chỉ đổi tên, chuyển và xóa; nội dung file thì không sửa trong app.
- **Model nhận file thế nào:**
  - File nằm vừa một nửa context của model (tối đa ~100k token) được gửi nguyên văn.
  - Còn lại, model chỉ thấy danh sách file và tự mở bằng công cụ `project_search`, `project_read`, `project_list`. Cần model hỗ trợ tool calling; công cụ này luôn bật trong chat của project, không cần nút Tools.
  - Ảnh: ≤ 10 ảnh và model có vision thì gửi kèm; nhiều hơn thì model mở bằng `project_view_image`.
- **Giao diện thông minh:** trong cả 3 kiểu chat (thường, project, notebook), AI có thể trả lời bằng giao diện tương tác thay vì chỉ chữ: thẻ số liệu, biểu đồ cột/đường/tròn, bảng sắp xếp được, máy tính có thanh trượt, checklist ô tròn (thêm/xóa việc được), mốc thời gian có icon, so sánh lựa chọn, danh sách địa điểm, form hỏi lại, bộ học theo cấp độ (flashcard + quiz chấm điểm cuối bài), sơ đồ tư duy và tab gộp các khối. AI viết một khối ` ```ui ` chứa JSON, app tự vẽ bằng component trong `client/src/components/ui-intelligent` và không chạy code nào của AI. Nút trong giao diện chỉ đưa câu hỏi vào ô chat để bạn tự gửi. Khối sai dạng (hoặc lỗi khi vẽ) thì hiện thành code kèm lý do. Tắt ở Settings → Personalization → **Interactive answers** để tiết kiệm khoảng 1.000 token mỗi tin nhắn. Tiến độ học, việc đã tick… chỉ giữ trong lúc mở trang.
- **AI tạo file:** AI tạo được file chữ, code, Word, Excel, PowerPoint và PDF (xem `plan-files.md`). AI chỉ viết Markdown, app tự dựng file nên chữ Việt luôn đúng dấu.
  - Trong chat của project, file được lưu vào project bằng `project_create_file`, xem trước được (pptx có ảnh từng slide).
  - Trong chat thường và chat notebook, `create_file` luôn bật. File nằm dưới câu trả lời để tải về và bị xóa cùng chat. File tạo trong notebook có thêm mục Sources cho các trích dẫn `[n]`.
  - Kết quả Studio dạng báo cáo và bảng tải về được dưới dạng Word, Excel hoặc PDF, không tốn token.
  - AI chỉ tạo mới, không bao giờ sửa hay xóa file có sẵn. Trùng đường dẫn thì file mới tự đổi tên thành `a (2).py`.
  - Nhờ AI sửa một file thì AI tạo **bản sao đã sửa** cạnh bản gốc (ví dụ `app (2).py`) và nói đã đổi gì. Bản gốc giữ nguyên; thấy ổn thì bạn xóa bản cũ và đổi tên bản mới.
  - File hiện ở mục **Created by AI**, bấm vào để xem (code có tô màu), tải về, hoặc **Use as a source**.
  - File AI tạo không được gửi nguyên văn cho các chat sau, chỉ được liệt kê; model đọc lại bằng `project_read` khi cần.
  - Tải về luôn là file đính kèm, trình duyệt không mở trực tiếp, để file `.html` do AI viết không chạy được trong app.
  - Tải script do AI viết (`.bat`, `.ps1`, `.sh`, `.py`, `.js`, `.html`…) sẽ hỏi lại trước. File AI tạo không bao giờ tự chạy; rủi ro chỉ đến khi bạn tự chạy nó, nên hãy đọc code trước (script có thể bị cài lệnh độc qua prompt injection trong tài liệu nguồn).
- **Notebooks (đang làm, xem `plan-notebook.md`):** mục **Notebooks** ở thanh bên. Một notebook gồm các **nguồn** (PDF, Word, PowerPoint, Excel, text; tối đa 300) và các chat hỏi đáp về chúng, tách riêng khỏi project. Mỗi câu hỏi chỉ gửi các đoạn nguồn khớp với nó (ít token hơn nhiều so với gửi nguyên văn); AI vẫn tìm thêm được bằng `source_search`.
  - Tick nguồn nào thì chat đọc nguồn đó. Nguồn vừa ngữ cảnh thì gửi nguyên văn; nguồn lớn hơn thì AI tìm bằng `source_search` (BM25, bỏ dấu, có số trang) và đọc bằng `source_read`.
  - Thả tài liệu vào ô chat của notebook là thêm nguồn; chat notebook không nhận file đính kèm.
  - Nhờ AI trong chat ("tạo 20 flashcard về chương 2") thì AI gửi yêu cầu sang Studio bằng `studio_create`, kết quả hiện ở cột Studio như khi bấm nút.
  - Khi bật Interactive answers, Summary, Study guide và FAQ có thể kèm khối ` ```ui ` trong từng phần; khối được kiểm bằng chính `parse.ts` của client trước khi lưu. Tắt thì Studio làm như thường, không tốn thêm token.
  - Xóa nguồn hay xóa notebook không xóa tệp mà project, chat hoặc notebook khác còn dùng.
- **Helpers (model phụ):** panel **Helpers** ở trang project → Add. Mỗi helper là một model cố định do bạn chọn (provider + model), kèm tên, "When to use it" và hướng dẫn riêng (tùy chọn). Tối đa 5 helper.
  - Trong chat của project, AI chính giao việc cho helper bằng tool `delegate`, tối đa 3 việc mỗi câu trả lời (nhiều hơn khi bạn cho phép bằng `/helper` hoặc `/helpers`). Helper tự đọc file nguồn rồi trả chữ về cho AI chính, AI chính viết câu trả lời cuối.
  - **Tự gọi bằng `/helper`:** trong chat của project có helper, gõ `/helper <tên> <việc>` (menu gợi ý tên) để helper chắc chắn chạy với đúng việc bạn viết, không phụ thuộc AI chính. Lệnh này chỉ có trong project; ở chat thường nó là chữ thường và AI không biết gì về helper. Sai tên hoặc thiếu việc thì báo lỗi, không gửi gì.
  - **Nhiều helper do bạn cho phép:** `/helper reader,writer <yêu cầu>`, `/helper reader*3 <yêu cầu>` (một helper nhận nhiều việc), `/helper all <yêu cầu>` (mỗi helper một việc): bạn chọn helper, AI chính tự chia yêu cầu và viết việc riêng cho từng helper (chỉ giao cho các helper đã chọn); tối đa 20 việc, chạy tối đa 4 việc cùng lúc. `/helper <tên> <việc>` với một tên thì chạy đúng việc bạn viết. `/helpers <N> <yêu cầu>` cho phép AI chính tự chia và giao tối đa N việc (N đến 20). Không có hai lệnh này, AI chính tự gọi **tối đa 3 việc** mỗi câu trả lời để khỏi tốn token ngoài ý muốn.
  - Helper bị lỗi thì AI chính không chờ và không gọi lại helper đó: nó tự làm tiếp bằng công cụ của project và nói rõ phần helper không làm được.
  - Helper **chỉ đọc**: không tạo hay sửa file, không gọi helper khác, không dùng MCP hay skill.
  - Giới hạn: mỗi việc tối đa 8 vòng tool và 5 phút, AI chính tự gọi tối đa 3 việc mỗi câu trả lời. Khi helper đang chạy, thẻ tool hiện nó đang làm gì (ví dụ `read notes.md…`); xong thì hiện thời gian và số token. Mục **Helper context** ở panel phải của chat project cộng số việc và token theo từng helper (thay cho mục Files sent, vì chat project không đính kèm file). Bấm Stop thì helper dừng luôn.
  - Helper dùng system prompt và tham số lưu ở trang Models cho model đó. Với model biết suy nghĩ, chọn được mức **Thinking** riêng cho helper (Off / Low / Medium / High); để Default thì theo cài đặt của model.
  - Chat dùng model local mà giao việc cho helper cloud thì hỏi lại trước, vì file nguồn sẽ ra ngoài qua helper. Project **Local only** không lưu được helper cloud; bật Local only sau khi đã có helper cloud thì helper đó hiện "Blocked" và chat bỏ qua nó.
  - Nên dùng khi AI chính mạnh/đắt còn helper rẻ hoặc chạy local: mỗi helper đọc lại file riêng nên tổng token tăng.
- **Chat trong project không đính kèm file:** kéo file vào ô chat thì file được thêm vào project.
- Chat trong project có địa chỉ riêng `/projects/<projectId>/chat/<chatId>`; chat thường là `/chat/<chatId>`. Link cũ tự chuyển sang đúng địa chỉ.
- Chat thường có thể chuyển **vào** một project (menu "…" → Move to project), nhưng chat trong project thì ở luôn trong project đó: không gỡ ra hay chuyển sang project khác. Xóa project thì **xóa luôn các chat bên trong**.

Chat thường chỉ nhận ảnh và tài liệu (PDF, Word, Excel, PowerPoint, txt, md, csv). Code và folder đưa vào project.

## Riêng tư: AI local và AI cloud

- Mỗi provider được gắn nhãn **Local** (chạy trên máy này, dữ liệu không ra ngoài) hoặc **Cloud** (gửi qua internet). Đổi ở Settings → Providers → "Where it runs". 9router tính là cloud vì nó chuyển tiếp lên các model online.
- Dưới ô chat luôn có dòng cho biết tin nhắn đi đâu. Gửi file đính kèm, hoặc mở chat trong project có file, bằng model cloud sẽ hỏi lại trước.
- **Local only:** bật cho từng project (panel phải của trang project) hoặc cho toàn app (Settings → Privacy). Khi bật, server từ chối mọi yêu cầu tới provider cloud.
- Tên, bio và custom instructions chỉ gửi cho model local, trừ khi bật "Share profile & custom instructions with cloud models" trong Settings → Privacy.
- **Khóa app (tùy chọn):** Settings → Privacy → App lock. Khi đã đặt mật khẩu, app và API chỉ mở sau khi nhập mật khẩu; khởi động lại server là khóa lại. Quên mật khẩu thì chạy `pnpm --dir server reset-lock`. Khóa app **không mã hóa** dữ liệu trên ổ: muốn mã hóa thì bật BitLocker / Device encryption của Windows.
- Xóa chat, tin nhắn hoặc project thì xóa luôn file đính kèm không còn dùng. SQLite ghi đè vùng đã xóa (`secure_delete`). File tải lên mà chưa gửi sẽ tự xóa sau 1 ngày.
- Ảnh trỏ tới trang web khác trong câu trả lời của AI chỉ tải khi bạn bấm, để tránh rò rỉ dữ liệu qua URL ảnh.

## Personalization

Settings → Personalization: chọn giọng văn, độ ấm áp, emoji, bảng biểu, tiêu đề/gạch đầu dòng và viết custom instructions. Cài đặt lưu trong trình duyệt và được gửi kèm mọi tin nhắn.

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
