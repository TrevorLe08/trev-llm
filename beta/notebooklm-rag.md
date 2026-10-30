# NotebookLM: cơ chế, đối chiếu với Gemini, và cách tích hợp vào Trev AI

- **Ngày viết:** 21/10/2026 (thứ Tư).
- **Trạng thái (30/10/2026):** **đã làm** cả 8 bước của 6.10: trang PDF, OCR, BM25 (FTS5), embedding + RRF, trích dẫn có kiểm, tóm tắt sẵn (Overview), câu hỏi trung gian (`server/src/rag/queries.ts`), rerank tùy chọn (`server/src/rag/rerank.ts`), prompt caching Claude và tiền mỗi câu trả lời (giá nhập ở Models). Đo theo 6.11: `pnpm --filter server rag-eval data/rag-eval/cntt.json` (bộ 41 câu cho notebook CNTT: lần đầu tìm đúng 36/38, MRR 0,89, chỉ từ khóa).
- **Mục tiêu của dự án:** làm một bản "NotebookLM clone" trong Trev AI: nạp tài liệu (hàng trăm trang), hỏi đáp có trích dẫn, tốn ít token, dùng được với model miễn phí, model local và API trả phí (Claude).
- **Cách đọc:** phần 1 đến 4 là sự kiện bên ngoài (có thể đã lỗi thời, xem ngày ở trên). Phần 5 là hiện trạng của app. Phần 6 trở đi là thiết kế. Nếu chỉ cần biết sẽ làm gì thì đọc phần 6.

---

## 1. Câu hỏi gốc

NotebookLM đọc được tài liệu cả trăm, cả nghìn trang. Làm sao nó không tốn token "theo cấp số nhân" qua từng lượt chat như chatbot thông thường, và ta bắt chước được đến đâu?

Câu hỏi này kèm hai bản trả lời của Gemini (xem phần 3): một bản giải thích cơ chế, một sơ đồ cho trường hợp chạy AI local.

## 2. Nghiên cứu độc lập: điều đã xác nhận và chưa xác nhận

### 2.1 Đã xác nhận (nguồn chính thức của Google)
Bài "Chat in NotebookLM: A powerful, goal-focused AI research partner" (Google Labs, 29/10/2025):

- Chat dùng **toàn bộ cửa sổ 1 triệu token của Gemini** trên mọi gói. Trí nhớ hội thoại tăng hơn 6 lần.
- Có bước **truy xuất và xếp hạng (retrieval and ranking)**: câu hỏi gốc được tách thành các **câu hỏi trung gian**, hệ thống "khám phá nguồn từ nhiều góc" rồi tổng hợp một câu trả lời.
- Với notebook lớn, Google nói dùng "context engineering" để câu trả lời bám đúng phần liên quan.
- Hội thoại được lưu tự động và khôi phục được.

**Kết luận:** NotebookLM là kiểu **lai (hybrid)**: truy xuất đoạn liên quan **và** ngữ cảnh dài. Nó không chỉ là cache, và không chỉ là RAG thuần.

### 2.2 Google chưa công bố
- Chia đoạn (chunking) thế nào, mỗi đoạn dài bao nhiêu.
- Lấy bao nhiêu đoạn mỗi câu hỏi, xếp hạng bằng gì (embedding, BM25, reranker?).
- Khi nào dùng ngữ cảnh dài và khi nào dùng truy xuất.
- Có dùng context caching hay không.
- **Mỗi câu hỏi tốn bao nhiêu token.**
- Kiến trúc của Gemini (GQA, FlashAttention, v.v.): không có tài liệu công khai cho Gemini. Chỉ có tài liệu cho Gemma (bản mở của Google), có dùng GQA và attention cục bộ/toàn cục.

### 2.3 Tiền đề cần cẩn thận
"NotebookLM tốn ít token hơn chatbot thông thường" **không có số liệu công khai**. Người dùng NotebookLM không trả tiền theo token, nên so sánh theo hóa đơn là không có nghĩa. Điều đúng và học được: **ý tưởng truy xuất** giúp giảm token mỗi câu hỏi, và ta tự làm được.

### 2.4 Context caching của API Gemini (khác với NotebookLM)
- Gemini API có **caching ngầm** (bật mặc định ở dòng 2.5 trở lên, không đảm bảo tiết kiệm) và **caching tường minh** (đảm bảo tiết kiệm, có phí lưu trữ, có ngưỡng token tối thiểu).
- Giảm khoảng 75% giá phần đã cache (theo Google); nguồn thứ cấp nói 75% đến 90%.
- Có báo cáo trên diễn đàn Google AI (cuối 6/2026, một model Gemini 3.x flash-lite) rằng hóa đơn vẫn tính giá đầy đủ dù số liệu báo token cache. **Chưa xác nhận.**
- Quy tắc: **luôn tính chi phí ở giá không cache**, coi cache là phần thưởng nếu có.

## 3. Đối chiếu hai câu trả lời của Gemini

### 3.1 Bản giải thích cơ chế (nói về "4 trụ cột")

| Ý của Gemini | Tình trạng | Ghi chú |
|---|---|---|
| Chatbot thường tốn `O(số lượt × độ dài tài liệu)` vì gửi lại mỗi lượt | **Đúng** với API không trạng thái | Chính là lý do app hiện tại tốn token khi gửi nguyên tài liệu |
| Trụ 1: Context caching, prefill một lần, KV cache lưu ở SSD | Cơ chế **có thật ở API**; việc **NotebookLM dùng nó** và chuyện lưu KV cache ra SSD **không có nguồn** | Xem 2.4 |
| Trụ 2: Hierarchical chunking, "Dynamic Dual-Routing", Stage 1/Stage 2 | **Không tìm thấy nguồn** | Ý chung (lai) khớp với bài của Google; tên gọi và hai tầng có vẻ do Gemini tự dựng |
| Trụ 3: GQA, FlashAttention, RingAttention trong Gemini | **Chưa xác nhận** | Chỉ có tài liệu cho Gemma. Đây cũng là việc của nhà cung cấp, ta không làm được |
| Trụ 4: Nén cấu trúc, mục lục ngữ nghĩa, bỏ header/footer lặp | **Không có nguồn** | Nhưng là kỹ thuật hợp lý, **ta tự làm được** lúc nạp tài liệu |
| "1000 trang ≈ 300.000 đến 500.000 token" | Hợp lý | Phụ thuộc ngôn ngữ; tiếng Việt thường nhiều token hơn tiếng Anh |

### 3.2 Sơ đồ chạy local (BM25 + vector, LanceDB/Chroma, bge-m3, Qwen2.5-7B)

Máy của dự án: **RTX 5050 Laptop, 8 GB VRAM** (kiểm bằng `nvidia-smi`; Windows đang dùng khoảng 1,1 GB). README ghi máy đạt khoảng **2.750 token/giây** đọc prompt với model 4B bằng bản CUDA.

| Ý của Gemini | Kết luận |
|---|---|
| Truy xuất lai BM25 + vector | **Đúng hướng.** BM25 làm được bằng SQLite có sẵn (xem 6.3) |
| Vector DB: LanceDB hoặc Chroma | **Không cần.** Chroma chạy kèm Python, LanceDB thêm một module native. Vài chục nghìn đoạn thì lưu vector dạng blob trong SQLite và so khớp bằng JS là đủ nhanh |
| Embedding `bge-m3` | **Hợp lý.** Trang chính thức: hơn 100 ngôn ngữ, vector 1024 chiều, nhận đầu vào đến 8.192 token, MIT. Không nêu riêng tiếng Việt, nên phải **thử trên tài liệu thật** |
| Embedding `nomic-embed-text-v1.5` | **Không nên cho tiếng Việt** (bản tiếng Anh). Bản đa ngôn ngữ là `nomic-embed-text-v2-moe` (khoảng 100 ngôn ngữ) nhưng chỉ nhận 512 token mỗi đoạn |
| "bge-m3 chỉ ~300 MB VRAM" | **Hơi lạc quan.** 568 triệu tham số; bản Q4 khoảng 380 MB (SmartTasks), Q8/fp16 lớn hơn. Chưa tra được số Q8 cụ thể |
| Lấy 15 đến 25 đoạn (15k đến 30k token) | **Quá nhiều** cho model 7B chạy máy này (xem dòng dưới) |
| TTFT chỉ 2 đến 4 giây với 20k token | **Không đạt trên máy này.** Model 7B nặng gần gấp đôi 4B nên ước tính ~1.500 token/giây, tức 20k token ≈ **13 giây**, 30k ≈ **20 giây**; 6k token ≈ **4 giây**. Đây là ước tính, chưa đo trên Qwen2.5-7B |
| VRAM 5,2 đến 5,5 GB | **Gần đúng, hơi thấp.** Qwen2.5-7B (28 lớp, 4 đầu KV, kích thước đầu 128 theo config chính thức) tốn 56 KiB KV cache mỗi token. 20k token = ~1,1 GB (fp16) hoặc ~0,56 GB (Q8). Cộng trọng số Q4 (~4,5 GB, số nhớ chưa tra) và vùng đệm: tổng ~5,7 đến 6,5 GB. Vẫn vừa 8 GB |

### 3.3 Những thứ sơ đồ của Gemini thiếu
- Chế độ cho **câu hỏi tổng quan** (so sánh xuyên suốt tài liệu).
- Bước **tách câu hỏi trung gian** (điều Google nói họ làm).
- **Kiểm tra trích dẫn** (model 7B hay bịa số trang).
- Bước **làm sạch khi nạp** (header/footer lặp, số trang, đề mục).

## 4. Chi phí: vì sao app đang tốn và tiết kiệm được bao nhiêu

Giá chính thức Anthropic (mỗi triệu token, tra 21/10/2026): **Haiku 5.5** 0,10 USD vào / 0,50 USD ra (prompt đến 100.000 token; vượt thì **0,50 USD vào / 2,50 USD ra** cho riêng request đó); **Sonnet 5.5** 2 USD vào / 10 USD ra. Tín dụng API Claude **hết hạn sau 1 năm, không hoàn tiền**.

Ví dụ: tài liệu 300 trang ≈ 150k token (giả định ~500 token/trang; tiếng Việt có thể nhiều hơn). Chi phí **phần tài liệu** mỗi câu hỏi:

| Cách gửi | Haiku 5.5 | Sonnet 5.5 |
|---|---|---|
| Nhồi cả tài liệu (150k token) | ~0,075 USD (vượt ngưỡng 100k) | ~0,30 USD |
| Truy xuất ~5k token | ~0,0005 USD | ~0,01 USD |

Giảm khoảng **30 lần** (Sonnet) đến **150 lần** (Haiku, vì còn tránh được bậc giá trên 100k). Chưa tính tiền câu trả lời (output đắt gấp 5 lần input).

## 5. Hiện trạng của Trev AI (điều liên quan)

- **File nguồn của project** được lưu trong bảng `attachments` (cột `text` là chữ đã trích) và liên kết qua `project_files`. Code ở `server/src/chat/projects.ts`.
- `projectContext()` gửi **nguyên văn** các tài liệu nếu vừa trong **nửa context** của model, tối đa `MAX_BUDGET = 100_000` token. Mỗi tin nhắn đều trả phí này.
- Nếu nhiều hơn, model chỉ thấy danh sách file và tự gọi công cụ `project_search` (tìm **chuỗi con** trong từng dòng, tối đa 100 kết quả, không xếp hạng) và `project_read` (đọc tối đa 40.000 ký tự mỗi lần). Mỗi **vòng công cụ gửi lại cả hội thoại**, nên đắt hơn truy xuất sẵn.
- PDF được trích bằng `unpdf` với **`mergePages: true`** (`server/src/routes/uploads.ts`): **mất ranh giới trang**, nên hiện chưa trích dẫn theo số trang được.
- Chưa có chỉ mục tìm kiếm, chưa có embedding, chưa đếm chi phí bằng tiền.
- Claude được gọi qua lớp tương thích OpenAI của Anthropic; **chưa kiểm chứng** lớp này có hỗ trợ prompt caching hay không (khả năng cao là không).
- Helpers (model phụ) là một cách giảm token cho model chính, nhưng mỗi helper tự đọc lại file nên tổng token tăng.

## 6. Thiết kế đề xuất: "Sources" kiểu NotebookLM

### 6.1 Nguyên tắc
1. **Truy xuất sẵn rồi gọi model một lần**, không để model tự gọi công cụ nhiều vòng cho câu hỏi thường.
2. Mọi thứ chạy được **không cần dịch vụ ngoài**: SQLite có sẵn, embedding local, không thêm vector DB.
3. Đoạn đưa vào prompt **nhỏ (4k đến 8k token)** và **có trích dẫn kiểm chứng được**.
4. Chọn model theo việc: rẻ/miễn phí cho đọc, mạnh cho việc khó.
5. Có đường lui: câu tổng quan dùng chế độ khác; nếu truy xuất chưa sẵn sàng thì app chạy như hiện tại.

### 6.2 Đường ống nạp tài liệu (khi thêm file vào project)
1. **Trích văn bản kèm cấu trúc:** PDF dùng `mergePages: false` để giữ **số trang**; Markdown/Office giữ **đề mục**.
2. **Làm sạch:** bỏ header/footer lặp lại trên nhiều trang, số trang, watermark, chữ ký lặp.
3. **Chia đoạn:** khoảng 300 đến 500 token mỗi đoạn, cắt theo đề mục/đoạn văn, chồng lấn nhẹ (khoảng 10 đến 15%) để không đứt ý. Mỗi đoạn mang: tệp, thứ tự, trang, đề mục gần nhất.
4. **Lập chỉ mục:** thêm vào bảng FTS5 (BM25) và tính **embedding** (xem 6.7), lưu vào SQLite.
5. **Tóm tắt sẵn (cho chế độ tổng quan):** tóm tắt từng chương/mốc 5 đến 10 trang bằng model miễn phí **một lần**, lưu lại; có thể tóm tắt tiếp thành tóm tắt cả tài liệu (map-reduce).
6. Chạy nền và hiện tiến độ; việc nạp không chặn chat. Xóa file thì xóa luôn các đoạn.

### 6.3 Lưu trữ (đề xuất, trong `server/src/core/db.ts`)

```sql
CREATE TABLE rag_chunks (
  id INTEGER PRIMARY KEY,
  attachment_id TEXT NOT NULL,        -- attachments.id
  ord INTEGER NOT NULL,               -- thứ tự trong tệp
  page INTEGER,                       -- trang (PDF) hoặc NULL
  heading TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  tokens INTEGER NOT NULL
);
CREATE VIRTUAL TABLE rag_fts USING fts5(
  text, heading, content='rag_chunks', content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TABLE rag_vectors (
  chunk_id INTEGER PRIMARY KEY, model TEXT NOT NULL, dim INTEGER NOT NULL, vec BLOB NOT NULL
);
CREATE TABLE rag_summaries (
  attachment_id TEXT NOT NULL, level INTEGER NOT NULL, ord INTEGER NOT NULL, text TEXT NOT NULL
);
```

**Đã kiểm chứng:** `node:sqlite` của dự án có FTS5 và `bm25()`; tùy chọn `remove_diacritics 2` giúp tìm **"tich phan" khớp "Tích phân"**. Vector bge-m3 1024 chiều ≈ 4 KB mỗi đoạn; 20.000 đoạn ≈ 80 MB; so khớp bằng JS ước tính vài chục mili giây (chưa đo). Nếu đổi embedding model thì phải tính lại (cột `model` để biết).

### 6.4 Truy xuất khi người dùng hỏi
1. **Tách câu hỏi trung gian** (như bài của Google): một model rẻ hoặc miễn phí viết lại câu hỏi thành 2 đến 4 truy vấn độc lập (có xét lịch sử chat để giải nghĩa "nó", "phần đó").
2. Với mỗi truy vấn: lấy top N bằng **BM25** và top N bằng **vector**.
3. **Gộp** bằng RRF (reciprocal rank fusion), bỏ trùng.
4. (Tùy chọn) **Xếp hạng lại (rerank)** top 20 xuống 6 đến 10 đoạn bằng một model rẻ hoặc reranker.
5. Cắt theo **ngân sách token**, không theo số đoạn: mặc định 4k đến 8k.

### 6.5 Ba chế độ trả lời
| Chế độ | Dùng khi | Gửi gì cho model |
|---|---|---|
| **Chọn lọc** (mặc định) | Câu hỏi cụ thể ("trang nào nói về X?") | 6 đến 10 đoạn đã truy xuất |
| **Tổng quan** | "Tóm tắt", "so sánh các luận điểm xuyên suốt" | Các bản tóm tắt sẵn (map-reduce), hoặc cả tài liệu cho model context dài miễn phí (Gemini 1M) |
| **Toàn văn** (như hiện tại) | Tài liệu nhỏ, vừa trong ngân sách | Nguyên văn như app đang làm |

Cách chọn chế độ: ban đầu để **người dùng chọn** hoặc dùng quy tắc đơn giản (từ khóa tổng quan); tự động hóa sau khi có số đo.

### 6.6 Dựng prompt và trích dẫn
- Mỗi đoạn đưa vào prompt có **mã tham chiếu** ngắn, ví dụ `[3]`, kèm tên file, trang, đề mục.
- Hướng dẫn model (lời cho model, tiếng Anh): trả lời **chỉ dựa trên các đoạn**, trích bằng `[mã]`, nói rõ khi nguồn không có thông tin, không đoán.
- **Kiểm tra sau khi sinh:** mỗi `[mã]` model dùng phải nằm trong số đoạn đã đưa; nếu model trích dẫn đoạn văn thì phải **thật sự nằm** trong đoạn đó. Mã sai thì gắn cảnh báo hoặc bỏ.
- Giao diện: bấm `[3]` mở đúng trang/đoạn (app đã có trình xem file).

### 6.7 Embedding: các lựa chọn
| Lựa chọn | Ưu | Nhược |
|---|---|---|
| **`bge-m3` chạy local** qua llama.cpp (`llama-server` có chế độ embedding) | Miễn phí, tài liệu không rời máy, đa ngôn ngữ | Mất VRAM/CPU; cần thử nạp **cùng lúc** với model chat trong chế độ router của app (**chưa biết có được không**); cần thêm tiền tố câu hỏi/tài liệu theo hướng dẫn của model |
| **API embedding của Gemini** (có tầng miễn phí) | Nhanh, không tốn tài nguyên máy | Tài liệu đi ra ngoài; có giới hạn tốc độ; **cần xác nhận** điều khoản dữ liệu của tầng miễn phí |
| **Chỉ BM25** (không có embedding) | Đơn giản nhất, bắt đầu được ngay | Kém ở câu hỏi diễn đạt khác từ khóa |

**Đề xuất:** làm **BM25 trước** (đã chạy được), sau đó thêm embedding local bằng `bge-m3`, **thử trên tài liệu tiếng Việt thật** để xem có đáng không.

### 6.8 Vai trò model và ngân sách
- **Embedding và tóm tắt lúc nạp:** local hoặc model miễn phí.
- **Trả lời mặc định:** Gemini miễn phí (nhanh, tiếng Việt tốt, context lớn).
- **Tài liệu riêng tư:** model local (ví dụ Qwen 7B). Ngân sách đoạn **4k đến 8k** token để TTFT khoảng 4 đến 6 giây trên máy này.
- **Câu khó:** Claude (Haiku mặc định, Sonnet khi cần). Với 6k token tài liệu mỗi câu, Sonnet chỉ ~0,012 USD.
- Hiển thị cho người dùng **số token đã gửi** và (nếu làm) ước tính tiền.

### 6.9 Chỗ sửa trong code (dự kiến)
| Việc | Chỗ |
|---|---|
| Bảng mới, FTS5 | `server/src/core/db.ts` |
| Trích văn bản giữ trang | `server/src/routes/uploads.ts` (`mergePages: false`), `server/src/core/documents.ts` |
| Làm sạch, chia đoạn, nạp chỉ mục | file mới, ví dụ `server/src/rag/ingest.ts` (+ test) |
| Truy xuất (BM25, vector, RRF) | file mới, ví dụ `server/src/rag/search.ts` (+ test) |
| Gọi embedding | file mới, ví dụ `server/src/rag/embed.ts` (local hoặc API) |
| Đưa đoạn vào prompt thay vì nguyên văn | `projectContext()` trong `server/src/chat/projects.ts` |
| Nâng cấp công cụ `project_search` để dùng chỉ mục | `projectTools()` cùng file |
| Kiểm tra trích dẫn | `server/src/chat/generate.ts` hoặc sau bước sinh |
| Tiến độ nạp, cài đặt chế độ | Trang project (`client/src/pages/ProjectPage.tsx`) |
| Hiện nguồn trích dẫn | `client/src/components/chat/` (cạnh trình xem file) |

### 6.10 Các bước làm, theo thứ tự (mỗi bước dùng được độc lập)
1. **PDF giữ trang** và lưu cấu trúc (đề mục, trang). Test.
2. **Chia đoạn + FTS5/BM25.** Nâng `project_search` dùng BM25 (đã tốt hơn tìm chuỗi con hiện nay, kể cả tìm không dấu). Test.
3. **Truy xuất sẵn cho chế độ Chọn lọc:** lấy top đoạn theo ngân sách rồi đưa vào prompt, thay cho vòng công cụ. Đo token trước và sau.
4. **Trích dẫn** `[mã]` + kiểm tra + giao diện bấm mở trang.
5. **Embedding + gộp RRF.** Thử `bge-m3` trên tài liệu thật, so với chỉ BM25.
6. **Câu hỏi trung gian** (tách truy vấn).
7. **Chế độ Tổng quan:** tóm tắt sẵn lúc nạp, map-reduce.
8. (Sau cùng) **cache và đếm tiền**.

### 6.11 Cách đo và tiêu chí hoàn thành
Làm một **bộ câu hỏi mẫu** (30 đến 50 câu trên 2 đến 3 tài liệu thật, có đáp án và trang đúng; gồm câu cụ thể, câu cần ghép nhiều chỗ, câu tổng quan, câu mà tài liệu **không** có đáp án). Đo:
- **Tỷ lệ tìm đúng đoạn** (đáp án có nằm trong các đoạn lấy ra không).
- **Độ đúng của trích dẫn** (mã và trang có đúng không).
- **Token mỗi câu** (mục tiêu: dưới 8k cho chế độ Chọn lọc, so với nguyên văn).
- **Thời gian đến chữ đầu tiên** với model local.
- **Tỷ lệ "không có trong tài liệu"** trả lời đúng (không bịa).

Hoàn thành khi: `pnpm test` và `pnpm build` qua; chế độ Chọn lọc tốn ít token hơn nhiều so với toàn văn trên cùng bộ câu hỏi mà **không giảm đáng kể** tỷ lệ tìm đúng; trích dẫn sai bị chặn hoặc cảnh báo.

## 7. Rủi ro
- Truy xuất sai đoạn thì trả lời sai nhưng nghe tự tin. Phải có kiểm tra trích dẫn và câu "không có trong tài liệu".
- Truy xuất yếu ở câu hỏi tổng hợp toàn tài liệu (cần chế độ Tổng quan).
- PDF bảng, công thức, hình, bản scan: khó chia đoạn; app hiện **không** đọc chữ trong bản scan.
- Tiếng Việt: chất lượng embedding và model nhỏ chưa được đo.
- Chi phí nạp: tóm tắt và embedding cả tài liệu lớn tốn thời gian (và token nếu dùng API).
- Model 7B với 20k token nhiễu: chất lượng tụt; đừng tăng ngân sách đoạn tùy tiện.
- Nếu đổi embedding model phải tính lại toàn bộ vector.

## 8. Cần thử / chưa biết
- Chế độ router của llama.cpp trong app có nạp được model embedding cùng model chat không.
- `bge-m3` trên tiếng Việt có tốt không (cần đo).
- Tốc độ thật của Qwen2.5-7B trên RTX 5050 (hiện chỉ là ước tính từ số đo của model 4B).
- Điều khoản dữ liệu của tầng miễn phí Gemini nếu gửi tài liệu riêng tư.
- Lớp tương thích OpenAI của Claude có prompt caching không; nếu cần caching phải gọi API gốc.
- Google có đưa chức năng tương tự vào API không (để dùng trực tiếp).
- Có model local mới tốt hơn Qwen2.5-7B cho tiếng Việt không.
- Mức nạp tối thiểu và thuế khi mua tín dụng Claude từ Việt Nam (chưa tra).

## 9. Nguồn
- Google Labs, Chat in NotebookLM (29/10/2025): https://blog.google/technology/google-labs/notebooklm-custom-personas-engine-upgrade/ (đã đọc)
- Trang hỗ trợ NotebookLM (chỉ là mục lục): https://support.google.com/notebooklm/answer/14276569?hl=en
- Bảng giá chính thức Anthropic: https://platform.claude.com/docs/en/about-claude/pricing
- Hết hạn tín dụng API Claude: https://support.claude.com/en/articles/8977456-how-do-i-purchase-credits-for-the-claude-api và https://www.anthropic.com/legal/credit-terms
- Gemini implicit caching: https://developers.googleblog.com/en/gemini-2-5-models-now-support-implicit-caching/ và https://techcrunch.com/2025/05/08/google-launches-implicit-caching-to-make-accessing-its-latest-ai-models-cheaper/
- Thread cache lỗi (chưa xác nhận): https://discuss.ai.google.dev/t/gemini-3-1-flash-lite-implicit-cache-stopped-applying-cost-savings-june-30-2026/173779
- Gemma 3 Technical Report (GQA ở Gemma, không phải Gemini): https://arxiv.org/pdf/2503.19786
- Qwen2.5-7B-Instruct config: https://huggingface.co/Qwen/Qwen2.5-7B-Instruct/raw/main/config.json
- bge-m3: https://huggingface.co/BAAI/bge-m3
- nomic-embed-text-v1.5: https://huggingface.co/nomic-ai/nomic-embed-text-v1.5
- bge-m3 GGUF (SmartTasks): https://huggingface.co/smarttasks/bge-m3-GGUF

**Nhật ký tra cứu (tóm tắt):** đã chạy các truy vấn về cơ chế NotebookLM, RAG so với ngữ cảnh dài, caching của Gemini API, kiến trúc Gemini/Gemma, embedding đa ngôn ngữ; đã mở bài của Google Labs, config của Qwen, trang bge-m3; kiểm cục bộ `nvidia-smi`, FTS5 trong `node:sqlite`, README và code của dự án. Đã loại: các blog có vẻ do AI viết, tài liệu Scribd, và các con số "99,7% needle-in-haystack" không dẫn nguồn Google.


---

## Cập nhật 21/10/2026: model thật trên máy, và dùng Haiku 5.5 làm model chính

Ghi sau khi người dùng nói: Qwen2.5-7B chỉ là ví dụ của Gemini; máy thật dùng Gemma 4, và định dùng Haiku 5.5 làm model chính. **Mọi chỗ trong file này (và trong file kia cùng thư mục) nói "Qwen2.5-7B" hãy đọc là Gemma 4 E4B.**

**Model local thật:** `google_gemma-4-E4B-it-IQ4_XS` chạy bằng llama.cpp (lấy từ cấu hình và lịch sử chat của app, không phải ước tính).
- Số đo trong lịch sử chat: sinh **36 đến 47 token/giây**. Một lượt prompt 32.052 token mất **20 giây** đến chữ đầu khi nguội (khoảng 1.600 token/giây); các lượt sau chỉ **0,3 đến 0,6 giây** (khả năng cao nhờ cache prompt của llama.cpp, chưa kiểm).
- Với ngân sách đoạn 4k đến 8k token: khoảng 3 đến 5 giây nếu nguội. Vẫn hợp lý.
- Gemma 4 (nguồn thứ cấp, bản sao model card; chưa mở trang Google): các bản nhỏ có ngữ cảnh 128K, hơn 140 ngôn ngữ, gọi hàm gốc. **Chưa có số đo tiếng Việt.**
- E4B nhỏ hơn 7B, nên JSON/quiz kém tin cậy hơn: dùng cho tài liệu riêng tư và đầu ra đơn giản, luôn có kiểm khuôn và thử lại.

**Haiku 5.5 (docs Anthropic, đã đọc tóm tắt):** ra 7/10/2026, ngữ cảnh 1M, đầu ra tối đa 128k. Giá 0,10 USD vào / 0,50 USD ra mỗi triệu token khi prompt đến 100k; trên 100k thì 0,50 / 2,50.
- Với 300k VND (khoảng 11,4 USD, tỷ giá giả định 26.300): nhồi 100k token mỗi câu tốn khoảng 0,01 USD tiền input, tức khoảng **1.000 câu**; truy xuất 6k token thì vài nghìn đến hàng chục nghìn câu.

**Hệ quả cho thiết kế:**
1. Chế độ **Toàn văn** trở nên hợp lý với Haiku cho tài liệu đến khoảng 100k token, nên bước truy xuất (RAG) có thể làm **sau**. Truy xuất vẫn cần cho tài liệu lớn hơn, cho model local/miễn phí, và để rẻ hơn 10 đến 100 lần.
2. App gọi Claude qua **lớp tương thích OpenAI**. Theo docs Anthropic: `response_format` và `strict` **bị bỏ qua**, **không có prompt caching**, không trả phần thinking. Nên với Haiku: JSON dựa vào prompt + kiểm khuôn + thử lại (đã có trong thiết kế). Muốn đảm bảo đúng schema và có cache (docs ghi giá đọc cache rẻ hơn nhiều, số liệu các trang chưa khớp nhau) thì phải thêm một **đường gọi API gốc của Anthropic** (chưa làm).
3. Claude 5 mặc định **bật thinking**. Chưa kiểm token tư duy có bị tính vào output khi gọi qua app; cần đo trước khi tin các con số chi phí ở trên.

Nguồn: https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk (đã đọc), https://platform.claude.com/docs/en/models/haiku-5-5 (kết quả tìm kiếm, chưa đọc đầy đủ), https://huggingface.co/google/Gemma-4-E4B (kết quả tìm kiếm, chưa mở).
