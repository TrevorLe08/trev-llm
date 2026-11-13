# Báo cáo: nâng cấp harness của Agent mode

- **Ngày:** 13/11/2026 (thứ Sáu). Nhánh `main`, **chưa commit**.
- **Đợt 1:** xem harness còn thiếu công cụ nào so với Claude Code và DeepSeek Harness, rồi bổ sung (phần 1–2).
- **Đợt 2:** làm lại Undo để **xoá tin nhắn thì folder trở về trước tin nhắn đó**, và thêm **review file** kèm **cây folder** như giao diện Claude Code (phần 3).
- **Kết quả:** test server 229/229, client 101/101, `tsc` sạch ở cả hai phía. Đợt 2 đã thử trên app bằng một bản chạy tạm (dữ liệu riêng, model giả). **Chưa chạy lượt agent nào với model thật** (phần 7).

## 1. Đối chiếu công cụ

Nguồn so sánh: bảng công cụ chính thức của Claude Code và mã nguồn DeepSeek Harness (nhánh `master`, đọc ngày 13/11/2026; link ở phần 9).

| Khả năng | Claude Code | DeepSeek Harness | Trev trước | Trev sau |
|---|---|---|---|---|
| Đọc, ghi, sửa file | `Read` `Write` `Edit` | `tool-fs` | `ws_read` `ws_write` `ws_edit` | giữ nguyên |
| Tìm file, tìm nội dung | `Glob` `Grep` | `tool-fs-search` | `ws_list` `ws_search` | `ws_search` thêm `context` |
| Đọc PDF, Office | `Read` đọc PDF | `tool-office` | ❌ báo "binary" | ✅ `ws_read` |
| Xem ảnh | `Read` | `read-image` | `screenshot` | giữ nguyên |
| Chạy lệnh | `Bash` `PowerShell` | `tool-bash` `tool-pwsh` | `run_command` | giữ nguyên |
| **Lệnh chạy nền** | `run_in_background`, `TaskStop` | `tool-jobs` | ❌ | ✅ `background`, `command_output`, `command_stop` |
| **Đọc web, tìm web** | `WebFetch` `WebSearch` | `tool-web` | ❌ | ✅ `web_fetch` `web_search` |
| Kế hoạch, hỏi người dùng | `TodoWrite`, plan mode, `AskUserQuestion` | `tool-todo`, `plan-mode` | `todo_write`, Plan first, `ask_user` | giữ nguyên |
| Agent con | `Agent` (được ghi) | `subagent` | `sub_agent` (chỉ đọc) | giữ nguyên |
| MCP, skill | có | có | có | giữ nguyên |
| Luật riêng của folder | `CLAUDE.md` | chưa xem | `AGENTS.md`, `AGENT.md`, `CLAUDE.md` | giữ nguyên |
| Trí nhớ giữa các lượt | memory tự ghi | chưa xem | ❌ chỉ đọc luật | ✅ ghi vào file luật khi được bảo |
| Thông tin máy trong prompt | OS, shell, git | `time-context` | folder, ngày | ✅ thêm OS, shell, nhánh git |
| **Hoàn tác khi xoá tin nhắn** | rewind: khôi phục code và hội thoại | chưa xem | ❌ xoá tin nhắn không đụng file | ✅ folder về trước tin nhắn bị xoá |
| **Review file đã đổi** | khung diff, cây file có M/U | chưa xem | danh sách tên file, không có diff | ✅ danh sách M/U/D, diff, cây folder |
| Nén context | tự compact | `compaction` | bỏ kết quả cũ, tóm tắt | giữ nguyên |

## 2. Đợt 1: công cụ mới

### 2.1 Lệnh chạy nền

File mới `server/src/agent/background.ts`, tool khai báo trong `server/src/agent/tools.ts`. Trước đây tool `screenshot` dặn "khởi động dev server trước", nhưng `run_command` chặn đến hết 120 giây rồi giết tiến trình, nên agent không thể vừa chạy server vừa chụp trang.

- `run_command` có thêm `background: true`: khởi động rồi trả về ngay, kèm id (`bg1`, `bg2`…) và những gì lệnh in ra trong 3 giây đầu.
- `command_output { id, wait_s }`: trả phần output **mới** từ lần đọc trước và trạng thái. `wait_s` (tối đa 60) chờ output mới. Không có `id` thì liệt kê các lệnh nền của folder.
- `command_stop { id }`: tắt lệnh cùng cả cây tiến trình con.
- Giới hạn: mỗi folder 5 lệnh đang chạy; giữ 200.000 ký tự output gần nhất; mỗi lần đọc trả 10.000 ký tự cuối.
- Lệnh nền gắn với **folder** và sống qua các lượt. Nó tắt khi agent gọi `command_stop`, khi bấm **Stop** trong lượt đã khởi động nó, hoặc khi app thoát.
- `finish` tự thêm dòng "Still running in the background: …" nếu còn lệnh đang chạy.

### 2.2 Web

File mới `server/src/agent/web.ts`, nối vào `server/src/chat/generate.ts`.

- `web_fetch { url, from }`: đọc một trang thành chữ (HTML giữ tiêu đề, danh sách, link dạng Markdown; đọc được text, JSON, XML, PDF). Mỗi lần trả 12.000 ký tự, `from` để đọc tiếp.
- `web_search { query }`: tìm bằng trang HTML của DuckDuckGo (không cần key), trả tối đa 8 kết quả, bỏ quảng cáo.
- Có trong mọi lượt agent, kể cả lượt không có folder.
- Giới hạn: chỉ `http`/`https`; từ chối địa chỉ có sẵn tên và mật khẩu; tối đa 5 MB mỗi trang; hết giờ sau 30 giây; chuyển hướng tối đa 5 lần.

### 2.3 `ws_read`, `ws_search` và prompt

- `ws_read` đọc chữ của **PDF, Word, PowerPoint, Excel** (dùng lại `core/documents.ts`), tối đa 50 MB. File ảnh thì báo "dùng `screenshot`".
- **Sửa một lỗi cũ:** `ws_read` trả 300 dòng rồi cắt ở 12.000 ký tự, và phần bị cắt không đọc lại được. Giờ nó dừng ở đúng dòng vừa đủ và ghi dòng để đọc tiếp.
- `ws_search` có `context` (0–5 dòng trước và sau mỗi kết quả, như `grep -C`).
- Prompt có thêm: hệ điều hành, shell, nhánh git của folder; luật dùng lệnh nền và web; và **trí nhớ**: khi người dùng bảo "nhớ là…", agent ghi vào file luật của folder (`AGENTS.md`), file này vốn được đọc đầu mỗi lượt.

## 3. Đợt 2: Undo khi xoá tin nhắn, và review file

### 3.1 Xoá tin nhắn thì folder trở về trước tin nhắn đó

Trước đây xoá tin nhắn chỉ xoá chữ trong chat; file agent đã sửa vẫn nằm nguyên. Giờ, trong một lượt agent có folder:

- Xoá một tin nhắn thì tin đó và mọi thứ sau nó bị xoá, **và** folder được đưa về ảnh chụp trước câu trả lời đầu tiên bị xoá: file các lượt đó đã sửa hoặc xoá được đưa lại, file chúng tạo ra bị xoá.
- **File bạn tự sửa sau lượt chạy được giữ nguyên**, và app báo tên những file đó.
- Hộp xác nhận có ba nút: **Cancel**, **Delete, keep files** (chỉ xoá tin nhắn), **Delete and restore files**.
- Sau khi xoá có thông báo, ví dụ "Deleted. Folder restored: 2 file(s) put back, 1 new file(s) deleted".
- Lượt đang chạy thì phải Stop trước (server trả lỗi 409).
- **Trường hợp có nhánh:** nếu một nhánh khác của chat còn giữ một lượt chạy **sau** lượt bị xoá, khôi phục sẽ cuốn luôn việc của lượt còn giữ. Khi đó app **không đụng tới file**, vẫn xoá tin nhắn và báo lý do; muốn hoàn tác thì dùng tab Files.
- Lượt không có ảnh chụp (máy thiếu Git, folder quá lớn): tin nhắn vẫn bị xoá, thông báo ghi rõ file không được khôi phục.

Nằm ở: `messages.delete` trong `server/src/routes/conversations.ts` (tham số `?files=keep` để giữ file), `deleteMessage` trong `client/src/state/chat.ts`, nút thứ hai của hộp thoại ở `client/src/components/layout/AskDialog.tsx`.

### 3.2 Tab Files: review thay đổi

File mới `client/src/components/agent/FilesTab.tsx`, thay cho danh sách tên file cũ.

- **Danh sách file đã đổi** so với lúc trước một lượt: chữ **U** (file mới), **M** (đã sửa), **D** (đã xoá), tên file, thư mục chứa nó, số dòng thêm và bớt. Dòng đầu ghi tổng, ví dụ "4 files changed +8 −4".
- **Ô chọn mốc so sánh:** "Since the first run began", "Since run 2 began"… Danh sách đang hiện chính là những gì **Undo all** sẽ hoàn tác, nên bấm Undo không còn bất ngờ.
- **Lấy từ ảnh chụp Git**, không phải từ các bước của agent, nên có cả file do **lệnh** tạo, sửa hay xoá (trước đây chỉ thấy file sửa bằng `ws_write`/`ws_edit`). Danh sách cũng tự cập nhật mỗi 5 giây khi lượt đang chạy.
- **Bấm một file** để mở hộp review: tên file, trạng thái, **đường dẫn theo từng thư mục** (`src › lib › strings.js`), tab **Changes** là diff (dòng đỏ bị bỏ, dòng xanh được thêm, có số dòng), tab **File** là file như hiện giờ (Markdown được trình bày, ảnh hiện đúng ảnh). Có nút **Undo this file**.
- **Cây folder** bên dưới, có ô lọc theo tên: file đã đổi được tô màu kèm chữ U/M/D, file đã xoá bị gạch ngang, folder chứa file đã đổi có chấm. Folder như `node_modules` hiện tên nhưng không mở ra.
- Lượt không có ảnh chụp thì tab ghi rõ, và chỉ liệt kê file agent đã ghi.

API mới trong `server/src/routes/conversations.ts`:

| Đường dẫn | Trả về |
|---|---|
| `GET /conversations/:id/changes?from=&path=` | các lượt có ảnh chụp, danh sách file đã đổi, và diff của một file nếu có `path` |
| `GET /conversations/:id/files` | cây folder (tối đa 5.000 mục) |
| `GET /conversations/:id/file?path=` | chữ của một file; thêm `raw` để lấy ảnh |

Trong `server/src/agent/snapshot.ts` thêm hàm `review`, và một hàng đợi theo từng lượt để review, chụp ảnh và Undo không giẫm lên nhau (trước đây hai lệnh git chạy cùng lúc có thể vướng khoá).

## 4. An toàn

| Rủi ro | Cách chặn |
|---|---|
| Xoá tin nhắn làm mất việc của người dùng | File người dùng tự sửa sau lượt chạy được giữ; có nút "Delete, keep files"; có nhánh khác chạy sau thì không khôi phục |
| Đọc file ngoài folder qua API mới | Mọi đường dẫn qua `inDir` (chặn `..`, đường dẫn tuyệt đối, link ra ngoài) |
| Trang HTML hoặc SVG do agent viết chạy script dưới danh nghĩa app | `file?raw` **chỉ** trả ảnh (png, jpg, gif, webp, bmp, ico), kèm `nosniff`. File khác chỉ trả dạng chữ |
| Model nhét dữ liệu vào URL để gửi ra ngoài | `web_fetch` hỏi duyệt **theo tên miền**; `web_search` hỏi một lần. Chỉ chế độ **Never ask** là không hỏi |
| Trang web chuyển hướng sang chỗ khác | Chuyển sang **tên miền khác** thì dừng; agent phải gọi lại và xin duyệt lại |
| Người dùng muốn không gì rời máy | Bật **Local only mode**, hoặc gắn Trev local only: lượt đó không có tool web |
| Lệnh nền bị bỏ quên | Tối đa 5 lệnh mỗi folder; tắt khi Stop, khi app thoát; `finish` liệt kê lệnh còn chạy |

Hai điều cần biết: Undo **không** hoàn tác những gì lệnh làm ngoài folder (cài gói, file ở chỗ khác), và trang `localhost` không hỏi duyệt khi `web_fetch`.

## 5. File đã đổi

| File | Thay đổi |
|---|---|
| `server/src/agent/background.ts` | **mới** – lệnh nền |
| `server/src/agent/web.ts` | **mới** – `web_fetch`, `web_search` |
| `server/src/agent/tools.ts` | tool lệnh nền, đọc tài liệu, `context`, prompt; export `walk`, `readText` |
| `server/src/agent/snapshot.ts` | `review`, hàng đợi git theo lượt |
| `server/src/agent/screenshot.ts` | export `LOCAL` |
| `server/src/chat/generate.ts` | nối tool web, tắt khi local only |
| `server/src/routes/conversations.ts` | xoá tin nhắn kèm khôi phục; ba API review |
| `client/src/components/agent/FilesTab.tsx` | **mới** – tab Files, cây folder, hộp review |
| `client/src/lib/patch.ts` | **mới** – đọc diff của git, dựng cây folder |
| `client/src/components/agent/RunPanel.tsx` | dùng tab Files mới |
| `client/src/state/chat.ts` | `deleteMessage` hỏi và khôi phục |
| `client/src/components/layout/AskDialog.tsx` | nút thứ hai (`alt`) |
| `client/src/components/chat/MessageItem.tsx`, `SummaryItem.tsx` | gọi `deleteMessage` mới |
| `client/src/lib/tool-label.ts`, `tool-view.ts` | nhãn các bước mới; export `langOf` |
| `client/src/components/help/guides.ts` | trang Help → Agent (tiếng Việt và tiếng Anh) |
| `beta/agent-mode.md` | hai dòng trạng thái |
| Test | `server/tests/agent/harness.test.ts` (mới), `server/tests/agent/agent.test.ts`, `client/tests/lib/patch.test.ts` (mới), `client/tests/lib/tool-label.test.ts` |

Không thêm thư viện nào.

> **Lưu ý khi commit:** `.gitignore` có `server/tests/` và `client/tests/`, nên `git status` không hiện hai file test mới. Các test cũ ở đó vẫn được git theo dõi, vậy muốn commit thì chạy:
> `git add -f server/tests/agent/harness.test.ts client/tests/lib/patch.test.ts`

## 6. Kiểm thử

- **Test tự động:** server 229/229, client 101/101. `tsc --noEmit` sạch ở cả hai phía.
- **Đợt 1** (`harness.test.ts`, chạy thật trên Windows): lệnh nền (khởi động, đọc, tắt cả cây tiến trình, hiện trong `finish`); `ws_search` với `context`; `ws_read` đọc `.docx` và `.pdf` thật; `web_fetch` trên một server dựng trong test; đọc kết quả tìm kiếm từ HTML mẫu. Đã thử `web_search` và `web_fetch` với web thật.
- **Đợt 2** (`agent.test.ts`, một test mới):
  - review liệt kê đúng file A/M/D kèm số dòng, đổi mốc so sánh, trả đúng diff;
  - cây folder, đọc file, chặn đường dẫn ra ngoài, `raw` từ chối file không phải ảnh;
  - xoá tin nhắn thứ hai chỉ hoàn tác lượt thứ hai;
  - xoá câu trả lời đầu đưa folder về như trước chat, giữ file người dùng đã sửa;
  - `files=keep` chỉ xoá tin nhắn.
- **Trên app** (bản chạy tạm với dữ liệu riêng và model giả, không đụng dữ liệu thật): một lượt sửa `app.js`, tạo `strings.js`, xoá `old-notes.md` bằng lệnh; lượt hai tạo `CHANGELOG.md`.
  - Tab Files hiện "4 files changed +8 −4" với đủ U/M/D, kể cả file bị lệnh xoá; cây folder có chấm ở `docs` và `src`.
  - Mở `app.js` thấy diff đỏ/xanh và đường dẫn `src › app.js`.
  - Xoá tin nhắn thứ hai: `CHANGELOG.md` biến mất. Xoá tin nhắn đầu: folder trên đĩa trở lại đúng 4 file ban đầu, `app.js` như cũ, `old-notes.md` quay lại.
  - Lần thử này lộ ra hộp xác nhận ba nút bị tràn ngang 15 px; đã nới hộp và kiểm lại.

## 7. Chưa kiểm tra

- **Chưa chạy lượt agent nào bằng model thật** (tốn token của bạn nên tôi không tự chạy). Chưa biết model nhỏ có dùng `background` đúng lúc không.
- Trường hợp chat có nhánh (không khôi phục, chỉ báo) mới đọc lại code, chưa có test riêng và chưa thử trên app.
- Tab Files trên folder lớn (hàng nghìn file) chưa đo; mỗi lần làm mới chạy `git add -A` trong kho riêng của app.
- Tab Files ở màn hình hẹp (panel thành ngăn kéo) chưa xem.
- Lệnh nền trên macOS/Linux chưa chạy thử.
- DuckDuckGo có thể chặn khi gọi dồn dập; khi đó `web_search` báo "không có kết quả".

## 8. Chưa làm, và vì sao

| Hạng mục | Vì sao chưa làm |
|---|---|
| **Regenerate** và **sửa tin nhắn rồi gửi lại** cũng khôi phục folder | Hai thao tác này tạo nhánh mới chứ không xoá gì, nên folder vẫn giữ việc của lượt cũ. Bạn chỉ yêu cầu phần xoá; nên quyết định riêng vì nó đổi hành vi của nút Regenerate |
| Hoàn tác riêng một lượt ở giữa (giữ các lượt sau) | Ảnh chụp là một chuỗi thẳng: Undo luôn là "từ lượt này trở đi". Tách riêng một lượt cần áp ngược từng bản vá và xử lý xung đột |
| Nút tắt **lệnh nền** trên giao diện | Hiện chỉ agent tắt được (hoặc Stop, hoặc thoát app) |
| Tìm trong nội dung file ở cây folder | Ô lọc mới lọc theo tên. Agent đã có `ws_search` |
| Sửa file ngay trong hộp review | Hộp chỉ để xem và Undo |
| Tìm web bằng API có key | DuckDuckGo HTML không cần key nhưng dễ vỡ; có thể thay bằng một MCP search server |
| Agent con được ghi, LSP, shell giữ trạng thái, `apply_patch`, hook, worktree | Như đợt 1: tốn công hoặc ngoài phạm vi app học tập chạy một mình |

## 9. Nguồn

- [Claude Code – Tools reference](https://code.claude.com/docs/en/tools-reference) (đọc 13/11/2026)
- [DeepSeek Harness trên GitHub](https://github.com/deepseek-ai/deepseek-harness), giấy phép MIT, đang ở giai đoạn developer preview (đọc cây thư mục và mã các gói `fs`, `shell`, `jobs`, `web` ngày 13/11/2026)
- [The New Stack – DeepSeek Harness open source plugins](https://thenewstack.io/deepseek-harness-open-source-plugins/)
- [Composio – DeepSeek Harness vs Claude Code](https://composio.dev/content/deepseek-harness-vs-claude-code)
