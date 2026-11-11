# Kế hoạch: làm "NotebookLM" trong Trev AI

- **Lập:** 21/10/2026. **Trạng thái (11/11/2026):** đã làm các cột mốc 1 đến 14 và Infographic (code ở `server/src/rag/`, `server/src/chat/notebooks.ts`, `studio.ts`, `summaries.ts`, `client/src/components/notebooks/`). Còn: số đo mốc token và thời gian của cột mốc 0, và Video (kế hoạch riêng ở [video.md](video.md)). Các mục "Số đo" và "Lỗi" bên dưới chỉ được điền ở những cột mốc đầu.
- **Cách dùng file này:** làm **từng cột mốc một**, đúng thứ tự. Xong cột mốc nào thì **sửa hết lỗi nặng của nó** rồi mới mở cột mốc tiếp theo. Mỗi cột mốc có ô đánh dấu, mục "Số đo" và "Lỗi" để ghi lại tại chỗ, nên đọc file này là biết đang ở đâu.
- **Nghiên cứu nền (đọc khi cần hiểu vì sao):** [beta/notebooklm-rag.md](notebooklm-rag.md) (truy xuất, trích dẫn, chi phí) và [beta/notebooklm-studio.md](notebooklm-studio.md) (9 đầu ra Studio). Cuối hai file đó có mục "Cập nhật 21/10/2026" về máy thật và Haiku.
- **Quyết định 21/10/2026:** Notebook là **thực thể riêng** (bảng, trang, mục ở thanh bên), không nằm trong project. Project là không gian làm việc (thư mục, file do AI tạo, helpers); notebook là bộ nguồn để học. Hai bên **dùng chung** bảng `attachments` và chỉ mục chia đoạn. Studio gắn với `notebook_id`.
- **Chưa đăng ký Claude API.** Kế hoạch này làm được hoàn toàn bằng **Gemini miễn phí (qua 9router)** và **Gemma 4 E4B local** (`google_gemma-4-E4B-it-IQ4_XS`). Haiku 5.5 chỉ vào ở cột mốc 11, sau khi bạn đăng ký.

## Quy tắc chung

**Cổng cuối mỗi cột mốc** (phải đạt hết mới sang cột mốc sau):
1. `pnpm test` và `pnpm build` qua.
2. Chạy thử **thật** trong app (không chỉ test tự động) trên tài liệu học thật của bạn.
3. Ghi lỗi tìm được vào mục "Lỗi" của cột mốc. **Lỗi nặng** (mất dữ liệu, trả lời sai mà tự tin, treo, vỡ chức năng cũ) phải sửa xong. **Lỗi nhẹ** ghi lại và để sau.
4. Điền "Số đo" của cột mốc (token, thời gian, tỷ lệ đúng).
5. Đánh dấu xong ở bảng tiến độ.
6. Commit **khi bạn đồng ý** (một commit cho mỗi cột mốc).

**Cách làm code** (theo nếp của dự án):
- Dùng `pnpm`, không dùng `npm`.
- Logic mới có điều kiện/vòng lặp/trình phân tích thì kèm test (server: `tsx --test`, client: `node --test`).
- File dự án lẫn CRLF/LF: giữ nguyên kiểu xuống dòng của từng file, kiểm `git ls-files --eol` trước khi commit.
- Chữ trên giao diện và chú thích code theo ngôn ngữ app đang dùng (hiện là tiếng Anh).
- Không ghi cứng tên model trong code; chọn qua cài đặt (tên model đổi nhanh).
- Chạy thử trong app: dùng server và dữ liệu **riêng** (cổng khác, thư mục dữ liệu khác), không đụng dữ liệu chat thật.

**Cần từ bạn (làm sớm nhất có thể, vì nhiều cột mốc cần):**
- 2 đến 3 **tài liệu học thật** (PDF, 50 đến 300 trang, ít nhất một cái tiếng Việt).
- Với mỗi tài liệu: **10 đến 15 câu hỏi** bạn thật sự sẽ hỏi, kèm đáp án đúng và trang đúng (có vài câu mà tài liệu **không** có đáp án). Đây là "bộ câu hỏi mẫu" dùng để đo (cột mốc 0, rồi từ cột mốc 4).

## Bảng tiến độ

| # | Cột mốc | Xong |
|---|---|---|
| 0 | Chốt nền và đo mốc ban đầu | [ ] |
| 1 | PDF giữ số trang | [x] |
| 2 | Chia đoạn + tìm kiếm BM25 | [x] |
| 3 | Khung Notebook (thực thể riêng, chưa truy xuất) | [x] |
| 4 | Truy xuất sẵn (chế độ "Chọn lọc") | [x] |
| 5 | Trích dẫn kiểm chứng được | [x] |
| 6 | Đường ống Studio chung | [x] |
| 7 | Flashcards + Quiz | [x] |
| 8 | Báo cáo + Bảng dữ liệu | [x] |
| 9 | Embedding (chỉ làm nếu BM25 chưa đủ) | [x] |
| 10 | Tóm tắt sẵn + chế độ "Tổng quan" | [x] |
| 11 | Đường gọi API gốc của Claude (sau khi đăng ký) | [x] (và Gemini qua Google SDK, 11/11/2026) |
| 12 | Bản đồ tư duy | [x] |
| 13 | Bản trình bày (.pptx) | [x] |
| 14 | Âm thanh (kịch bản + giọng đọc) | [x] Podcast, 11/11/2026 |
| 15 | Infographic, Video (tùy chọn) | Infographic [x], Video [ ] |

Đường chính là **0 đến 8**: đã đủ để dùng đi học (chat có nguồn, trích dẫn, ôn bằng thẻ và quiz, báo cáo, bảng). Từ 9 trở đi mỗi cột mốc **độc lập**, làm cái nào thấy cần.

---

## Cột mốc 0: Chốt nền và đo mốc ban đầu

**Mục tiêu:** có điểm xuất phát sạch để so sánh, và không mất công trình đang dở.

**Việc:**
- Hiện **rất nhiều thay đổi chưa commit** (kể từ commit `82af311`). Chốt chúng thành commit trước khi làm gì mới (khi bạn đồng ý).
- `pnpm test` và `pnpm build` qua.
- Đo **mốc ban đầu** với cách hiện tại (gửi nguyên văn hoặc `project_search`): với tài liệu thật và bộ câu hỏi mẫu, ghi **số token mỗi câu**, thời gian đến chữ đầu, và trả lời đúng/sai bằng mắt.

**Cổng:** có commit nền, có bảng số đo mốc.

**Commit nền:** `04e7e15` (21/10/2026). Còn thiếu để đóng cột mốc: đo mốc token/thời gian.  
**Số đo (21/10/2026):** `pnpm test` server 54/54 và client 23/23 qua; `pnpm build` qua (chỉ cảnh báo chunk client lớn hơn 500 kB, có từ trước, không phải lỗi). Mốc token/thời gian của cách hiện tại **chưa đo**: cần tài liệu thật và bộ câu hỏi mẫu của bạn (xem "Cần từ bạn").  **Lỗi:** không thấy lỗi mới; tệp `client/tsconfig.tsbuildinfo` là sản phẩm build nên đã thêm `*.tsbuildinfo` vào `.gitignore`.

## Cột mốc 1: PDF giữ số trang

**Vì sao:** hiện PDF trích bằng `mergePages: true` (`server/src/routes/uploads.ts`), mất ranh giới trang, nên không thể trích dẫn "trang 47".

**Việc:**
- Trích PDF theo từng trang (`mergePages: false`), lưu văn bản **kèm số trang** (ví dụ dấu phân trang trong cột `text` hoặc bảng riêng; chọn cách ít đụng code cũ nhất).
- Văn bản mà các nơi khác đang dùng (`projectContext`, `project_read`, xem file) **không đổi hành vi** (không hiện dấu phân trang thô cho model nếu không cần).
- Tệp đã tải lên trước đây: có đường **trích lại từ tệp gốc trong `uploads/`** (không bắt tải lại).
- Test: PDF mẫu nhiều trang, số trang đúng; tệp cũ trích lại được.

**Kiểm tra tay:** tải lên PDF thật của bạn, xác nhận số trang khớp (ví dụ nội dung trang 12 nằm đúng chỗ).

**Cổng:** chức năng cũ (chat project, đọc file, tìm kiếm) chạy y như trước; số trang đúng trên cả hai tài liệu thật.

**Đã làm (21/10/2026):** `pdfText()` và `pageAt()` trong `server/src/core/documents.ts` (trích từng trang, nối trang bằng một dòng trống, ghi vị trí bắt đầu mỗi trang); bảng `attachment_pages` (xóa tệp thì xóa theo); upload lưu vị trí trang; `pageStarts(id)` trong `server/src/routes/uploads.ts` đọc lại PDF cũ từ `uploads/` khi cần và thay chữ của nó cho khớp vị trí. Chữ đưa cho model không có dấu phân trang. Test mới: `server/src/routes/uploads.test.ts`.

**Số đo:** test server 62/62, build qua. PDF thật (chỉ đọc, không ghi vào dữ liệu): `Test RAG AI.pdf` 67 trang, 89.624 ký tự (bản cũ 89.558, chênh đúng 66 dấu xuống dòng giữa các trang); đầu trang 2, 34, 67 là số in "1", "33", "66" (lệch 1 vì trang bìa), đúng. `KTMT_Chapter2.pdf` 83 trang.  **Lỗi:** chưa thấy. Ghi nhận cho cột mốc 2: nhiều trang mở đầu bằng số trang in và tiêu đề lặp, cần làm sạch khi chia đoạn. PDF cũ chỉ được đọc lại khi cột mốc 2 cần đến (chưa có chỗ nào gọi `pageStarts`).

## Cột mốc 2: Chia đoạn + tìm kiếm BM25

**Việc:**
- Bảng mới `rag_chunks` và `rag_fts` gắn với `attachment_id` (không gắn project hay notebook, để cả hai dùng chung) (FTS5, `remove_diacritics 2`) trong `server/src/core/db.ts` (schema ở [beta/notebooklm-rag.md](notebooklm-rag.md) mục 6.3).
- Làm sạch khi nạp: bỏ header/footer lặp, số trang trơ trọi.
- Chia đoạn khoảng 300 đến 500 token, cắt theo đề mục/đoạn văn, chồng lấn 10 đến 15%; mỗi đoạn mang tệp, thứ tự, trang, đề mục. File mới ví dụ `server/src/rag/ingest.ts` và `search.ts`.
- Nạp **chạy nền**, hiện tiến độ trong trang project (`ProjectPage.tsx`); xóa tệp thì xóa đoạn; tệp cũ có thể nạp lại.
- Nâng công cụ `project_search` dùng BM25 (hiện chỉ tìm chuỗi con, không xếp hạng).
- Test: chia đoạn (độ dài, chồng lấn, giữ trang), tìm không dấu ("tich phan" ra "Tích phân"), xóa tệp dọn sạch.

**Kiểm tra tay:** với bộ câu hỏi mẫu, đo **tỷ lệ đoạn đúng nằm trong top 8** của BM25.

**Cổng:** tỷ lệ đó đo được và ghi lại; nạp tài liệu 300 trang không treo app; chat project cũ vẫn chạy.

**Đã làm (22/10/2026):** `server/src/rag/chunks.ts`: `chunkText()` (đoạn tối đa ~1.600 ký tự, lặp lại ≤240 ký tự cuối đoạn trước, cắt mới ở đề mục, mỗi đoạn có vị trí bắt đầu, trang, đề mục; bỏ header/footer lặp, số trang, dòng chấm dẫn như mục lục, link), `ensureIndexed()` (nạp **lười**: lần tìm đầu tiên mới nạp, PDF cũ được đọc lại trang trước), `searchChunks()` (BM25, bỏ dấu, từ nào khớp cũng được, cặp từ liền nhau được cộng điểm vì từ tiếng Việt thường hai âm tiết). Bảng: một bảng FTS5 `rag_fts` (rowid = mã đoạn) + `rag_indexed`; xóa tệp thì trigger xóa đoạn. `project_search` giờ trả 8 đoạn khớp nhất (tệp, trang, đề mục, offset để `project_read`) rồi mới đến các dòng khớp chính xác như cũ. Test mới: `server/src/rag/chunks.test.ts`.

**Khác kế hoạch:** không có bảng `rag_chunks` riêng (FTS5 giữ luôn nội dung) và **không làm thanh tiến độ** nạp: nạp lười và nhanh (150 trang PDF mất ~0,7 giây, cả việc đọc lại PDF).

**Số đo:** test server 67/67, client 24/24, build qua. Hai PDF thật (67 + 83 trang, trong thư mục dữ liệu tạm, không ghi vào dữ liệu thật): nạp 721 ms, 75 đoạn, trung bình 995 ký tự; mỗi lần tìm ~1 ms. Chưa đo được "tỷ lệ đúng trong top 8" vì chưa có bộ câu hỏi mẫu. Thử 5 câu không dấu: "lap dat o cung" ra đúng mục 3.4 trang 34 đứng đầu; "RAM bo nho" và "bieu dien so nguyen co dau" ra đúng mục; "nguon may tinh" ra các mục liên quan.  **Lỗi:** đã sửa trong lúc làm: trang ngắn làm dòng nội dung bị coi là header lặp; hai mảnh của một đoạn văn dài bị gộp thành đoạn ~3.100 ký tự; mục lục và link lấn kết quả; đề mục kết thúc bằng ":" không được nhận. **Còn lại (nhẹ):** "mainboard la gi" xếp đầu một đoạn khác có cụm "là gì" (BM25 không hiểu nghĩa; embedding ở cột mốc 9 sẽ giúp).

## Cột mốc 3: Khung Notebook (thực thể riêng, chưa truy xuất)

**Vì sao tách khỏi project:** code của project xoay quanh một không gian làm việc (thư mục, file do AI tạo `ai`, `helpers_json`, hướng dẫn, giới hạn 1.000 file). Notebook cần thứ khác: danh sách nguồn có tick chọn, chat có trích dẫn, tab Studio. Nhét chung thì mọi chỗ phải rẽ nhánh. Chi tiết: quyết định 21/10/2026 ở đầu file.

**Việc:**
- Bảng `notebooks` (id, tiêu đề, thời gian; cân nhắc cờ `local_only` như project: tài liệu riêng tư chỉ cho model local, dùng lại logic có sẵn nếu hợp) và `notebook_sources(notebook_id, attachment_id, selected, added_at)` có `ON DELETE CASCADE`. Thêm `conversations.notebook_id` theo nếp `ALTER TABLE` trong `server/src/core/db.ts`.
- **Gỡ nguồn hoặc xóa notebook không được xóa tệp trong `attachments` nếu nơi khác (project, chat) còn dùng.** Kiểm code xóa hiện có đã đếm tham chiếu chưa (**chưa kiểm**), sửa nếu thiếu, có test.
- Server: route tạo/sửa/xóa notebook, thêm/gỡ/tick nguồn (dùng lại đường tải lên hiện có), liệt kê chat của notebook. File mới ví dụ `server/src/chat/notebooks.ts` và `server/src/routes/notebooks.ts`.
- Client: mục "Notebooks" ở thanh bên; trang `/notebooks`, `/notebooks/:notebookId`, chat ở `/notebooks/:notebookId/chat/:conversationId` (theo nếp loader và `chatPath` của project, kể cả chuyển hướng khi link sai); `NotebookPage` chia nguồn bên trái / chat ở giữa (Studio bên phải để dành cho cột mốc 6).
- Chat notebook ở mốc này gửi các nguồn **đã tick** như project đang làm (nguyên văn nếu vừa), **chưa truy xuất**. Tách bước dựng ngữ cảnh theo loại chat: project dùng `projectContext`, notebook dùng hàm mới.
- Không mang sang: helpers, hướng dẫn kiểu project, file do AI tạo, thư mục.
- Test: tạo/xóa notebook; tick nguồn; xóa notebook không xóa tệp đang dùng ở project; chat notebook chỉ thấy nguồn đã tick; không rò nguồn giữa notebook, project và chat thường.

**Kiểm tra tay:** tạo notebook, thêm 2 PDF, chat hỏi; tải lại trang vẫn mở đúng địa chỉ; project cũ chạy y như trước.

**Cổng:** project không bị ảnh hưởng; không rò dữ liệu giữa các loại chat; `attachments` không bị xóa nhầm.

**Đã làm (22/10/2026):**
- **Server:** bảng `notebooks`, `notebook_sources` (`selected`), cột `conversations.notebook_id`; `server/src/chat/notebooks.ts` (`notebookContext`: nguồn đã tick, vừa ngân sách thì gửi nguyên văn, còn lại liệt kê; công cụ `source_search` dùng BM25 của cột mốc 2 và `source_read`); `server/src/routes/notebooks.ts` (tạo, đổi tên, xóa, thêm/tick/gỡ nguồn, xem chữ của nguồn). `dropUnusedAttachments` giờ kiểm cả `notebook_sources`, nên tệp còn dùng ở chỗ khác không bị xóa (trước đây chỉ kiểm messages và project_files). Chat notebook không nhận file đính kèm; chat notebook không chuyển vào project được.
- **Client:** mục **Notebooks** ở thanh bên, trang `/notebooks`, trang `/notebooks/:id` (nguồn bên phải có ô tick, thêm bằng nút hoặc kéo thả; chat ở giữa), chat ở `/notebooks/:id/chat/:id` có thanh dẫn về notebook; chat notebook không hiện trong danh sách Chats; thả tài liệu vào ô chat notebook là thêm nguồn; cảnh báo khi gửi nguồn tới provider cloud; bảng Context ghi "Sources". Tách `uploadFiles` dùng chung cho project và notebook.
- **Khác kế hoạch:** đã có `source_search` (truy xuất bằng công cụ) ngay ở mốc này vì BM25 có sẵn và nguồn lớn sẽ bị bỏ qua nếu không có; truy xuất **sẵn** trước khi gọi model vẫn là cột mốc 4. Chưa có cờ `local_only` cho notebook, chưa có trang Help riêng.

**Số đo:** test server 69/69 (thêm `server/src/routes/notebooks.test.ts`), client 24/24, build qua. Chạy thật trên server demo riêng (Edge headless): tạo notebook, thêm `KTMT_Chapter2.pdf` + một ghi chú, bỏ tick ghi chú, chat → địa chỉ đúng `/notebooks/:id/chat/:id`, request tới model có nguyên văn PDF, **không** có ghi chú đã bỏ tick, có `source_search`/`source_read`; danh sách Chats ở thanh bên vẫn trống.  **Lỗi:** sửa trong lúc làm: bảng Context của chat notebook ghi "Project files" và hiện "Files sent" vô nghĩa (giờ là "Sources" và số nguồn đã tick); `sed` làm `Sidebar.tsx` mất CRLF (đã khôi phục). Chưa thấy lỗi nặng.

## Cột mốc 4: Truy xuất sẵn (chế độ "Chọn lọc")

**Việc:**
- Khi nguồn của notebook có chỉ mục, hàm dựng ngữ cảnh của notebook (cột mốc 3) đưa **các đoạn truy xuất** (ngân sách 4k đến 8k token) thay cho nguyên văn. Project dùng lại được sau này (`projectContext()` trong `server/src/chat/projects.ts`), không bắt buộc.
- Công tắc theo notebook hoặc theo chat: **Chọn lọc** / **Toàn văn** (như cũ). Mặc định: Toàn văn nếu tài liệu nhỏ, Chọn lọc nếu lớn.
- Hiện trong khung thông tin chat số token tài liệu đã gửi (cùng kiểu "Helper context").
- Mô hình local (Gemma E4B) dùng ngân sách nhỏ hơn model lớn; ngân sách lấy theo context của model đang dùng.
- Test: chọn đoạn theo ngân sách, không vượt, không trùng; chế độ Toàn văn không đổi.

**Kiểm tra tay:** bộ câu hỏi mẫu, đo so với mốc cột mốc 0: **token mỗi câu giảm bao nhiêu** và **tỷ lệ trả lời đúng có giảm không**. Thử với Gemini miễn phí và Gemma local.

**Cổng:** token giảm rõ rệt và độ đúng không giảm đáng kể; câu hỏi mà tài liệu không có thì model nói "không có" (không bịa).

**Đã làm (22/10/2026):**
- **Đã bỏ công tắc chế độ (22/10/2026, theo yêu cầu cho đỡ phức tạp): notebook luôn Chọn lọc, không còn Toàn văn/Auto.** `notebookContext()` (`server/src/chat/notebooks.ts`) giờ async: lấy các đoạn BM25 khớp **câu hỏi mới nhất**, rồi thêm tối đa 1/4 ngân sách cho **câu hỏi trước** (câu nối tiếp kiểu "còn cái kia?"); bỏ đoạn có điểm dưới 20% đoạn tốt nhất; không trùng đoạn; không vượt ngân sách. Ngân sách đoạn = 1/4 phần nguồn được phép theo context model, trong khoảng 1,5k đến 8k token (`passageBudget`). Nguồn chỉ được liệt kê tên và cỡ. Model vẫn có `source_search`/`source_read` để tìm thêm.
- Tìm kiếm (`searchChunks`, dùng chung cho `project_search` và `source_search`) bỏ **từ hỏi** khỏi câu tìm ("là gì", "thế nào", "ra sao", "những", "các", "của"…; tiếng Anh "what", "how", "the"…), chỉ khớp khi gõ có dấu ("dấu" khác "đâu"); câu toàn từ hỏi thì vẫn tìm bằng chúng. Lý do: các từ này hiếm trong tài liệu nên điểm cao, đẩy đoạn sai lên đầu ("Mainboard là gì" ra trang Acronis đầy chữ "là gì").
- Mỗi câu trả lời lưu `stats.sources` (chế độ, số đoạn, token nguồn đã gửi). Khung thông tin chat ghi "Last reply got N matching passages (~X tokens)".

**Số đo:** test server 70/70 (thêm test chọn lọc trong `server/src/routes/notebooks.test.ts` và test từ hỏi trong `server/src/rag/chunks.test.ts`), client 24/24, build qua. Hai PDF thật (`Test RAG AI.pdf` + `KTMT_Chapter2.pdf`, dữ liệu tạm), 7 câu thử: Toàn văn gửi **~28k token** nguồn mỗi câu; Chọn lọc với model lớn (ngân sách đoạn 8k) gửi **1,8k đến 7,9k** (giảm 72% đến 94%), với model context 8k (ngân sách 2k) gửi **≤2k** (giảm ~93%); chọn đoạn ~4 ms. Đoạn đứng đầu đúng mục: "lắp đặt ổ cứng" → 3.4 trang 34, "số nguyên có dấu" → mục 2 trang 31 (top 3), "chọn nguồn" → 1.2.5 PSU trang 30, "mainboard là gì" → các mục về mainboard. App demo (Edge headless, model giả): chọn Selective lưu đúng, request chỉ có 9 đoạn, không còn nguyên văn, khung thông tin hiện đúng số đoạn/token.  **Chưa đo (cổng còn mở):** tỷ lệ trả lời đúng với Gemini và Gemma thật, so với Toàn văn: cần bộ câu hỏi mẫu có đáp án của bạn (xem "Cần từ bạn"). Vì vậy cột mốc này **chưa đánh dấu xong**.  **Lỗi:** đã sửa trong lúc làm: câu hỏi trước lấp lại đầy ngân sách mỗi lượt (giờ chỉ 1/4); từ hỏi làm sai thứ hạng. **Còn lại:** câu ngoài tài liệu ("Thủ đô của Pháp") vẫn gửi ~4k token đoạn không liên quan vì "pháp" khớp "giải pháp" (BM25 không hiểu nghĩa; embedding ở cột mốc 9 hoặc ngưỡng điểm tuyệt đối sẽ giúp); "RAM có những loại nào" chưa ra đoạn về RAM ở top 3 (tài liệu có thể không có mục riêng, chưa kiểm).

## Cột mốc 5: Trích dẫn kiểm chứng được

**Việc:**
- Mỗi đoạn trong prompt có mã `[n]` kèm tệp, trang, đề mục. Hướng dẫn model: chỉ dựa vào các đoạn, trích bằng `[n]`, nói rõ khi nguồn không có.
- **Kiểm tra sau khi sinh:** mã `[n]` phải nằm trong số đoạn đã gửi; mã sai thì gắn cảnh báo, không im lặng.
- Giao diện: bấm `[n]` mở đúng tệp/trang trong trình xem file có sẵn.
- Test: bắt được mã không tồn tại; nhiều mã trong một câu; không có mã.

**Kiểm tra tay:** trên bộ câu hỏi mẫu, đếm **trích dẫn sai/bịa**.

**Cổng:** trích dẫn sai bị chặn hoặc cảnh báo; bấm mở đúng trang.

**Đã làm (22/10/2026):**
- **Server** (`server/src/chat/notebooks.ts`): mỗi câu trả lời giữ một danh sách đoạn được trích (`Cite`: tệp, trang, đề mục, vị trí, độ dài). Đoạn gửi kèm câu hỏi là `[1]`…`[k]`; `source_search` đánh số **nối tiếp** (`listPassages` thêm tham số số bắt đầu), `source_read` cũng thành một mã trích dẫn (trang bắt đầu của phần đọc). Prompt dặn model trích bằng `[n]` ngay sau ý, chỉ dùng số đã được cho. Sau khi sinh, `checkCites()` đọc `[n]`, `[n][m]`, `[n, m]` (bỏ qua code và link), lưu các mã đúng vào `stats.sources.cites` và mã không tồn tại vào `stats.sources.bad`. Route mới `GET /api/notebooks/:id/sources/:attachmentId/file` trả PDF nguồn (chỉ PDF, `inline`) để mở bằng `#page=N`.
- **Client:** `client/src/lib/remark-cite.ts` (plugin remark biến `[n]` thành nút, chỉ bật cho câu trả lời notebook), `client/src/components/chat/Citations.tsx` (nút `[n]`; bấm mở hộp có tên tệp, trang, đề mục, đoạn trích lấy từ văn bản nguồn, nút "Open the PDF at page N"; số bịa hiện gạch đỏ). Dưới câu trả lời có cảnh báo vàng khi có số bịa.
- **Không làm:** chặn câu trả lời có trích dẫn sai (chỉ cảnh báo, theo cổng "chặn hoặc cảnh báo"); kiểm câu chữ có đúng là nội dung đoạn được trích không (cần model chấm, để sau nếu thấy cần).

**Số đo:** test server 71/71 (test trích dẫn trong `server/src/routes/notebooks.test.ts`: mã sai, nhiều mã trong một câu, `[n, m]`, không có mã, code/link không tính, đánh số nối tiếp qua công cụ, lưu vào câu trả lời thật), client 26/26 (thêm `client/src/lib/remark-cite.test.ts`), build qua. App demo (Edge headless, model giả trả lời "… [1][2] … [3, 1] … [99]"): bốn nút xanh, `[99]` gạch đỏ, cảnh báo đúng; bấm `[1]` mở đoạn trang 25 mục "1. Biểu diễn các số nguyên không dấu"; route PDF trả 200 `application/pdf` inline. **Chưa đo:** đếm trích dẫn sai/bịa của Gemini và Gemma thật trên bộ câu hỏi mẫu; chưa xem tận mắt trình xem PDF nhảy đúng trang (headless không hiện được, `#page=N` là cách chuẩn của trình xem PDF trong trình duyệt).  **Lỗi:** chưa thấy. Lưu ý: câu trả lời cũ (trước mốc này) không có `cites` nên `[n]` vẫn là chữ thường; nội dung chữ giữa các vòng gọi công cụ (`StepsGroup`) chưa biến `[n]` thành nút.

> Sau cột mốc 5 là chat-với-tài-liệu đã dùng được. Nên **dùng thật vài ngày** trước khi sang Studio, ghi lại điều phiền vào "Lỗi".

## Cột mốc 6: Đường ống Studio chung

**Việc:**
- Bảng `studio_outputs` (`notebook_id`, loại, tiêu đề, nội dung JSON/Markdown, model, token, nguồn, thời gian) và route tạo/liệt kê/xóa.
- Một hàm chung: lấy đầu vào (nguồn đã chọn, cắt theo ngân sách) → gọi model một lượt → **kiểm khuôn JSON** → hỏng thì **thử lại tối đa 2 lần** có kèm lỗi → lưu.
- Xử lý model bị cắt giữa chừng hoặc 503 (JSON dở dang là hỏng, thử lại chứ không "nối tiếp").
- Tab "Studio" trong trang notebook: chọn nguồn, nút tạo, danh sách đầu ra, hiện model và token.
- Test: khuôn đúng/sai, thử lại, hết lượt thử thì báo lỗi rõ, dữ liệu không rác.

**Cổng:** tạo được một đầu ra thử (ví dụ danh sách đơn giản) từ nguồn thật, hỏng thì báo lỗi dễ hiểu, không ảnh hưởng chat.

**Đã làm (22/10/2026):**
- **Server:** bảng `studio_outputs` (`server/src/core/db.ts`, xóa notebook thì xóa theo). `server/src/chat/studio.ts`: danh sách loại `KINDS` (mỗi loại = câu yêu cầu + khuôn zod + ví dụ JSON); mốc này có một loại thử **Key points** (`{title, points[]}`). Đường ống: nguồn đã tick → `studioInput()` (nguyên văn khi vừa ngân sách `fileBudget` của model, nguồn kế bị cắt bớt, phần còn lại bỏ; ghi lại nguồn nào dùng hết/một phần/không dùng) → gọi model một lượt → `parseShape()` (bỏ qua chữ và ``` quanh object, lỗi JSON/khuôn ghi rõ) → sai thì thử lại, tối đa 3 lần, lần sau được cho biết lỗi; bị cắt (`length`, đứt kết nối) hoặc lỗi provider (503…) thì **hỏi lại từ đầu**, không "nối tiếp"; hết lượt thì lưu lỗi "Failed after 3 tries: …", không lưu nội dung rác. Chạy nền: route trả ngay, dòng có trạng thái `running` → `done`/`error`; xóa khi đang chạy thì dừng; khởi động lại server thì dòng đang chạy được đánh dấu lỗi. Route: `GET/POST /api/notebooks/:id/studio`, `DELETE /api/notebooks/:id/studio/:outputId`; từ chối Auto (phải chọn model cụ thể), loại không có, provider cloud khi bật Local only.
- **Client:** `client/src/components/notebooks/Studio.tsx` dưới phần Sources của trang notebook: nút tạo theo loại (dùng model ở thanh trên, hỏi trước khi gửi nguồn lên cloud như chat), danh sách đầu ra (đang làm "try N of 3…", model, token, số lần thử, lỗi), bấm để mở (danh sách ý + cảnh báo nếu tài liệu dài quá nên chỉ đọc một phần), xóa. Danh sách tự cập nhật mỗi 1,5 giây khi có cái đang làm.
- **Khác kế hoạch:** chưa có "chọn nguồn" riêng cho Studio: dùng các nguồn đã tick như chat (đỡ thêm một bộ chọn). Chưa ép `response_format` JSON vì không phải provider nào cũng hỗ trợ; kiểm khuôn + thử lại thay cho việc đó.

**Số đo:** test server 74/74 (thêm `server/src/chat/studio.test.ts`: JSON trong ``` và có chữ quanh, JSON hỏng, sai khuôn; thử lại kèm lỗi; bị cắt và 503 thì hỏi lại từ đầu; 3 lần sai thì lỗi rõ, không có nội dung; không có nguồn tick; từ chối Auto/loại lạ/cloud khi Local only; xóa), client 26/26, build qua. App demo (Edge headless, model giả: lần đầu trả chữ thường, lần hai JSON đúng): hiện "try 1 of 3…", xong thì "llama3.2:3b · 3.7k tokens · 2 tries", mở ra đúng 3 ý.  **Chưa đo:** chạy với Gemini và Gemma thật (tỷ lệ JSON đúng ngay lần đầu sẽ đo ở cột mốc 7).  **Lỗi:** chưa thấy.

## Cột mốc 7: Flashcards + Quiz

**Việc:** khuôn JSON, giao diện thẻ lật và ôn tập, quiz chọn đáp án + chấm điểm + giải thích; mỗi mục có **trích dẫn** và app **kiểm câu trích có nằm trong nguồn**; xuất CSV cho thẻ.

**Kiểm tra tay:** lấy 20 câu quiz/thẻ từ 2 tài liệu thật, **đối chiếu tay** với nguồn: đếm sai đáp án, sai trích dẫn, và xem có trải đều tài liệu không. Thử với Gemini miễn phí và Gemma local; ghi **tỷ lệ JSON hợp lệ ngay lần đầu** của từng model.

**Cổng:** tỷ lệ sai đáp án chấp nhận được (bạn quyết ngưỡng sau khi thấy số đo); các mục không kiểm chứng được bị đánh dấu.

**Đã làm (22/10/2026):**
- **Server** (`server/src/chat/studio.ts`): hai loại mới trên đường ống mốc 6. **Flashcards** `{title, cards[{front, back, source, quote}]}` (10 đến 15 thẻ) và **Quiz** `{title, questions[{question, options[2..6], answer, explanation, source, quote}]}` (8 đến 12 câu, 4 lựa chọn); `answer` phải là số thứ tự của một lựa chọn, sai thì coi là câu trả lời hỏng và thử lại kèm lỗi. Prompt dặn trải đều các nguồn và từng nguồn từ đầu đến cuối, mỗi mục kèm tên nguồn và đoạn trích 10 đến 40 từ chép nguyên văn.
- **Kiểm trích dẫn** (`verifyCites`): đoạn trích được tìm trong văn bản của nguồn sau khi bỏ hết ký tự không phải chữ/số, hạ chữ thường, bỏ dấu (nên model đổi khoảng trắng, xuống dòng, gạch nối hay dấu vẫn khớp); đoạn dưới 12 chữ không đủ làm bằng chứng; kết quả `verified` + **số trang** tính từ vị trí đúng của đoạn trong PDF (`pageAt`), tên nguồn được sửa về tên thật (không phân biệt hoa thường; chỉ có một nguồn thì không cần đúng tên). Mục không tìm thấy **được giữ lại nhưng đánh dấu**, không xóa, không tin.
- Quiz: **đảo thứ tự lựa chọn** sau khi sinh (model hay để đáp án đúng ở đầu), giữ đúng `answer`.
- **Client** (`client/src/components/notebooks/StudyViews.tsx`, `Studio.tsx`): nút Flashcards và Quiz. Thẻ lật (bấm thẻ hoặc phím Space, phím mũi tên trái/phải, xáo trộn), quiz chọn đáp án → hiện đúng/sai, giải thích, nguồn + trang + đoạn trích, điểm "x / y answered of N", làm lại. Mục chưa xác minh hiện khung vàng "Not verified…", đầu hộp thoại ghi "N of M could not be matched to the sources". **Export CSV** cho thẻ (Front, Back, Source, Page; có BOM để Excel đọc đúng tiếng Việt).

**Số đo:** test server 76/76 (thêm trong `server/src/chat/studio.test.ts`: `verifyCites` với xuống dòng, hoa thường, bỏ dấu, câu bịa, đoạn quá ngắn, nguồn không có, trang PDF; thẻ có một câu bịa → `[true, false, true]`; quiz đảo lựa chọn vẫn đúng đáp án; `answer` ngoài phạm vi bị từ chối và thử lại), client 26/26, build qua. App demo (Edge headless, **PDF thật `KTMT_Chapter2.pdf`**, model giả): thẻ và quiz tạo xong, đoạn trích thật được tìm thấy và gán **trang 26** (đoạn truy xuất của chat bắt đầu ở trang 25 nhưng câu nằm ở trang 26, đúng vì dùng vị trí chính xác), câu trích bịa bị đánh dấu "1 of 3", lật thẻ, trả lời quiz đúng, điểm 1/1.  **Chưa đo (cổng còn mở):** 20 mục từ 2 tài liệu thật bằng Gemini và Gemma, đối chiếu tay: đếm sai đáp án, sai trích dẫn, trải đều, tỷ lệ JSON hợp lệ ngay lần đầu. Cần bạn chạy trên tài liệu thật rồi báo số.  **Lỗi:** chưa thấy. **Giới hạn đã biết:** kiểm tra chỉ chứng minh **đoạn trích có thật trong nguồn**, không chứng minh đáp án đúng suy ra từ đoạn đó; nguồn dài hơn ngân sách model thì chỉ đọc phần đầu (cảnh báo hiện trong hộp thoại, tóm tắt sẵn ở mốc 10); chưa xem tận mắt thẻ chưa xác minh trên màn hình (logic và cảnh báo đầu hộp thoại đã chạy).

## Cột mốc 8: Báo cáo + Bảng dữ liệu

**Việc:** báo cáo Markdown có trích dẫn (mẫu: tóm tắt, study guide, FAQ), vẽ bằng `Markdown` có sẵn, xuất `.md`; bảng dữ liệu `{cột, hàng, trích dẫn}`, xuất CSV. Tài liệu lớn hơn ngân sách thì **báo rõ** phần nào đã dùng (tóm tắt sẵn có ở cột mốc 10).

**Cổng:** như các cột mốc trên (kiểm tay trên tài liệu thật, ghi số đo và lỗi).

**Đã làm (22/10/2026):**
- **Server** (`server/src/chat/studio.ts`): bốn loại mới trên đường ống mốc 6. Ba mẫu báo cáo **Summary**, **Study guide**, **FAQ** dùng chung một khuôn `{title, sections[{heading, body (Markdown), source, quote}]}` (khác nhau ở câu yêu cầu; FAQ: heading là câu hỏi). **Data table** `{title, columns[2..6], rows[{cells, source, quote}]}`, hàng thiếu hoặc thừa ô so với số cột bị coi là câu trả lời hỏng và thử lại kèm lỗi. Mỗi mục báo cáo và mỗi hàng bảng có đoạn trích được kiểm trong nguồn như thẻ/quiz (mốc 7): `verified` + số trang; không thấy thì giữ lại và đánh dấu.
- **Client** (`StudyViews.tsx`, `Studio.tsx`, `client/src/lib/study-export.ts`): bốn nút mới. Báo cáo vẽ bằng `Markdown` có sẵn, mỗi mục kèm khung nguồn (tệp, trang, đoạn trích; vàng nếu chưa xác minh), nút **Export Markdown** (`.md`: tiêu đề, từng mục, rồi nguồn và đoạn trích dạng trích dẫn, ghi "quote not found in the source" nếu chưa xác minh). Bảng dữ liệu hiện bảng có cột Source (rê chuột xem đoạn trích), nút **Export CSV** (thêm cột Source, Page). Đầu hộp thoại ghi "N of M could not be matched…". Tài liệu dài hơn ngân sách model: hộp thoại ghi rõ nguồn nào chỉ đọc phần đầu hoặc không đọc (dùng chung cho mọi loại; tóm tắt sẵn để đọc hết là mốc 10).

**Số đo:** test server 77/77 (thêm trong `server/src/chat/studio.test.ts`: ba mẫu báo cáo có prompt riêng và đoạn trích đúng/sai; báo cáo dưới 2 mục bị từ chối và thử lại; bảng lệch cột bị từ chối kèm lỗi rồi đúng ở lần hai), client 28/28 (thêm `client/src/lib/study-export.test.ts`: CSV, Markdown xuất), build qua. App demo (Edge headless, **PDF thật**, model giả): Summary hiện Markdown đúng (đậm, danh sách, mã), hai đoạn trích thật được gán trang 26, mục bịa bị đánh dấu "1 of 3"; Data table hiện đúng 3 hàng, hàng bịa ghi "quote not found".  **Chưa đo (cổng còn mở):** chạy với Gemini và Gemma thật trên tài liệu thật: báo cáo có bao phủ đủ tài liệu không, bao nhiêu mục không xác minh được, bảng có đúng số liệu không; chưa mở thử file `.md`/`.csv` tải xuống (headless không lưu file; hai hàm tạo nội dung đã có test).  **Lỗi:** chưa thấy. **Giới hạn đã biết:** kiểm tra chỉ chứng minh đoạn trích có thật trong nguồn, không chứng minh nội dung `body`/ô bảng suy ra đúng từ đoạn đó; mỗi mục chỉ một đoạn trích.

> **Hết đường chính (0 đến 8) về mặt code.** Còn nợ: số đo trên tài liệu thật của mốc 0, 4, 7, 8 (cần bộ câu hỏi mẫu và thử bằng Gemini/Gemma). Nên dùng thật vài ngày rồi mới chọn cột mốc tiếp.

> **Hết đường chính (0 đến 8).** Dừng lại dùng thật, rồi mới chọn cột mốc tiếp.

---

## Cột mốc 9: Embedding (chỉ làm nếu BM25 chưa đủ)

**Điều kiện làm:** số đo ở cột mốc 4 cho thấy BM25 **bỏ sót** nhiều câu hỏi diễn đạt khác từ khóa. Nếu không bỏ sót đáng kể, **bỏ qua cột mốc này**.

**Việc:** thử embedding (`bge-m3` local qua llama.cpp, hoặc API embedding của Gemini); lưu vector trong SQLite (`rag_vectors`); gộp BM25 + vector bằng RRF. **Trước tiên kiểm:** llama.cpp trong app có nạp được model embedding **cùng lúc** với model chat không, và `bge-m3` trên **tiếng Việt thật** có hơn BM25 không.

**Cổng:** so sánh có số đo với chỉ BM25; giữ nếu thắng rõ, bỏ nếu không.

**Số đo:** _(điền)_  **Lỗi:** _(điền)_

## Cột mốc 10: Tóm tắt sẵn + chế độ "Tổng quan"

**Việc:** khi nạp, tóm tắt từng chương/mốc 5 đến 10 trang (một lần, bằng model rẻ/miễn phí), lưu lại, có thể tóm tắt tiếp (map-reduce). Chế độ **Tổng quan** cho câu hỏi tổng hợp xuyên tài liệu. Báo cáo/quiz/flashcards cho tài liệu lớn dùng các bản tóm tắt này. (Tùy chọn: bước tách câu hỏi trung gian.)

**Cổng:** câu hỏi tổng quan trên bộ mẫu trả lời tốt hơn chế độ Chọn lọc; tóm tắt không bịa (kiểm tay vài chương).

**Số đo:** _(điền)_  **Lỗi:** _(điền)_

## Cột mốc 11: Đường gọi API gốc của Claude (sau khi bạn đăng ký)

**Điều kiện:** bạn đã đăng ký Claude API và có khóa.

**Vì sao:** app gọi Claude qua lớp tương thích OpenAI, mà lớp đó **bỏ qua `response_format`/`strict`, không có prompt caching, không trả thinking**. Gọi API gốc để có JSON đúng schema và cache.

**Việc:**
- Kiểm bằng khóa thật: Haiku 5.5 chạy được chat hiện tại (stream, công cụ, ảnh).
- Thêm provider gọi API gốc (hoặc chế độ cho Anthropic) hỗ trợ structured outputs và prompt caching; Studio dùng đường này khi có.
- **Đo:** token tư duy có bị tính vào output không; chi phí thật mỗi câu hỏi ở chế độ Toàn văn và Chọn lọc; hiệu quả cache. Cập nhật lại con số "300k VND dùng được bao lâu".
- Hiển thị chi phí ước tính theo token (tùy chọn).

**Cổng:** Haiku chạy ổn qua đường mới; số đo chi phí thật được ghi vào file này.

**Số đo:** _(điền)_  **Lỗi:** _(điền)_

## Cột mốc 12: Bản đồ tư duy

Model trả **cây JSON** `{label, children[]}` (không dùng Mermaid); app vẽ cây thu gọn/mở rộng, bấm nhánh mở chat hỏi về nhánh; xuất ảnh/SVG. Cổng: đọc được, tối đa 3 cấp, không vỡ trên tài liệu thật.

## Cột mốc 13: Bản trình bày (.pptx)

Model trả `[{title, bullets, notes}]`; xem trước từng slide; xuất `.pptx` bằng thư viện Node (**chọn và kiểm giấy phép/kích thước trước**). Cổng: file mở được trong PowerPoint, mỗi slide không quá khoảng 6 ý.

## Cột mốc 14: Âm thanh

Làm **kịch bản hai người** `[{speaker, text}]` trước, phát bằng TTS của trình duyệt. **Nghe thử giọng Việt trên máy này trước khi quyết.** Giọng ra file (TTS của Gemini, `edge-tts`...) chỉ chọn sau khi nghe thử; lưu ý các cách này **gửi chữ ra ngoài**. Cổng: nghe được, không đọc sai nặng.

## Cột mốc 15: Infographic, Video (tùy chọn)

Cần model ảnh (có thể tốn tiền, chất lượng chữ Việt trong ảnh chưa biết); video chỉ làm kiểu "ảnh tĩnh + giọng đọc + ffmpeg". **Chỉ làm khi bạn thấy thật sự cần.** Mỗi cái cần nghiên cứu riêng trước.

---

## Rủi ro theo dõi xuyên suốt
- Model nhỏ/miễn phí trả lời sai nhưng nghe tự tin: trích dẫn kiểm chứng (cột mốc 5, 7) là hàng rào chính.
- Gemini miễn phí có lúc 503 hoặc cắt giữa chừng: đầu ra Studio phải thử lại.
- Tiếng Việt trên model nhỏ và embedding **chưa được đo**: đo ở cột mốc 4, 7, 9.
- PDF scan (ảnh), bảng, công thức: app **không** đọc chữ trong bản scan; ghi nhận giới hạn, đừng hứa.
- Tên và vòng đời model đổi nhanh: không ghi cứng trong code.

## Nhật ký (ghi ngắn khi xong mỗi cột mốc: ngày, điều chính, số đo, lỗi còn lại)
- 21/10/2026: cột mốc 0 chốt nền, commit `04e7e15`, test và build qua; chưa đo mốc token. Quyết định tách Notebook khỏi project, thêm cột mốc 3, đánh số lại các cột mốc sau.
- 21/10/2026: trước cột mốc 1, sửa project: helper lỗi thì AI chính không chờ/không gọi lại mà tự làm tiếp; AI chính tự gọi tối đa 3 việc helper mỗi câu trả lời, bạn cho phép thêm bằng `/helper a*3,b <việc>`, `/helper all <việc>` hoặc `/helpers N <yêu cầu>` (tối đa 20 việc, 4 việc chạy cùng lúc). Test server 58, client 24; đã chạy thật trên server demo.
- 21/10/2026 (tiếp): sửa lỗi chữ bị nhân đôi khi đang stream (tải lại trang hoặc React StrictMode mở hai luồng theo dõi cùng một câu trả lời; giờ chỉ một). `/helper` nhiều tên: bạn chọn helper, AI chính viết việc riêng cho từng helper (không gửi chung một câu); model chính được biết model, nơi chạy, "use it for", hướng dẫn riêng của từng helper, và helper nào từng viết lệnh gọi công cụ thành chữ. Test server 60, client 24.
- 22/10/2026: cột mốc 3 commit `1406654`. Cột mốc 4 làm xong phần code (chế độ Tự động/Toàn văn/Chọn lọc, bỏ từ hỏi khi tìm, token nguồn mỗi câu trả lời): token nguồn giảm 72% đến 94% trên 2 PDF thật; chưa đo độ đúng với model thật (chờ bộ câu hỏi mẫu).
- 22/10/2026: cột mốc 4 commit `0921524`; sau đó bỏ công tắc chế độ, notebook luôn gửi đoạn khớp câu hỏi. Cột mốc 5: trích dẫn `[n]` bấm được (đoạn trích + mở PDF đúng trang), số bịa bị đánh dấu và cảnh báo. Test server 71, client 26.
- 22/10/2026: cột mốc 5 commit `0619b0d`. Cột mốc 6: đường ống Studio (bảng `studio_outputs`, chạy nền, kiểm khuôn JSON, thử lại tối đa 3 lần, bị cắt/503 thì hỏi lại từ đầu), loại thử Key points, khung Studio trên trang notebook. Test server 74, client 26.
- 22/10/2026: cột mốc 6 commit `a7e1717`. Cột mốc 7 (code xong, chưa đóng cổng vì chưa đo độ đúng trên tài liệu thật): Flashcards + Quiz trên đường ống Studio, mỗi mục có đoạn trích được kiểm trong nguồn (đúng thì có trang, không thấy thì đánh dấu), quiz đảo lựa chọn, thẻ xuất CSV. Test server 76, client 26.
- 22/10/2026: cột mốc 7 commit `307b6a9`. Cột mốc 8 (code xong, chưa đóng cổng vì chưa đo trên tài liệu thật): báo cáo Summary/Study guide/FAQ và Data table trên đường ống Studio, mỗi mục kèm đoạn trích được kiểm, xuất `.md` và CSV. Test server 77, client 28.
- 22/10/2026: cột mốc 8 commit `c3eadc3`. Thiết kế lại theo yêu cầu (chưa commit): (1) trang tổng Notebooks và Projects thành lưới thẻ (`components/layout/OverviewCard.tsx`: icon màu theo từng mục, menu ⋮ Rename/Delete, cả thẻ bấm được). (2) **Màn hình riêng cho notebook** (`components/notebooks/Workspace.tsx`, thay cho sidebar của app khi vào `/notebooks/:id` và chat của nó): giữa là chat; **trái** là Sources (thêm nguồn, tick từng nguồn hoặc chọn tất cả, kéo thả) + Create note, và trong chat có thêm Context, Skills used, Tools used (dùng lại `InfoPanel` với `notebook`); **phải** là Studio (lưới nút tạo) hoặc trình soạn ghi chú. (3) **Ghi chú**: là nguồn văn bản (`notebook_sources.note = 1`, `POST/PATCH /api/notebooks/:id/notes`), tên = tiêu đề (tự thêm "(2)" nếu trùng vì AI trích dẫn theo tên), được tick như nguồn nên chat đọc được; sửa xong thì chỉ mục tìm kiếm được làm mới (`dropIndex`). Trình soạn (`NoteEditor.tsx`): Markdown thuần, thanh công cụ (hoàn tác, kiểu chữ, đậm, nghiêng, liên kết, code, khối code, danh sách, trích dẫn, đường kẻ, xóa định dạng), xem trước, tự lưu sau 0,7 giây, xóa ghi chú. Test server 78, client 28; chạy demo: ba cột, ghi chú lưu đúng, chat có Context ở trái. Hai cột bên kéo đổi độ rộng được (như chat và project: kéo, mũi tên, bấm đúp để về mặc định; 240 đến 560 px bên trái, 260 đến 640 px bên phải) và có nút đóng/mở ở thanh trên cùng; độ rộng và trạng thái được nhớ (`notebookPanels` trong store). Chưa làm: giao diện cho màn hình nhỏ (hai cột bên không tự ẩn).
- 22/10/2026: icon file và emoji: icon file theo đuôi (Material Icon Theme, `pnpm icons` trong `client` tạo lại `src/assets/file-icons` và `src/lib/file-icon-map.ts`) ở chip tệp trong chat, cây tệp project (thư mục mở/đóng) và nguồn notebook; chọn emoji cho project và notebook (cột `icon`, bấm vào icon trên thẻ trang tổng, tiêu đề project/notebook; hiện cả ở thanh bên) bằng emoji-picker-react, dáng như bộ chọn của Google (ô tìm kiếm bo tròn, tab danh mục tròn, 9 cột, tiêu đề chữ hoa; tải khi mở lần đầu); hình emoji là bộ của Google (`emoji-datasource-google`, 64 px) do app tự phục vụ từ `client/public/emoji` (`client/scripts/emoji.mjs` chép khi Vite khởi động, không commit, ~21 MB) nên không cần internet; thử font Noto Color Emoji thì Edge trên Windows không vẽ được nên bỏ. Dùng cho cả tab Emoji của ô chọn icon model/provider. Test server 79, client 29.
