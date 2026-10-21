# NotebookLM Studio: 9 đầu ra, đối chiếu với Gemini, và cách đưa vào Trev AI

- **Ngày viết:** 21/10/2026 (thứ Tư).
- **Trạng thái:** nghiên cứu xong, **chưa viết dòng code nào**. Phần 5 trở đi là đề xuất thiết kế, chưa được duyệt.
- **Liên quan:** [notebooklm-rag.md](notebooklm-rag.md) lo phần **đọc tài liệu dài, tốn ít token, trích dẫn** (chat có nguồn). File này lo phần **Studio**: từ nguồn tạo ra báo cáo, bài kiểm tra, thẻ ghi nhớ, bản đồ tư duy, bản trình bày, âm thanh, video... Hai file ghép lại thành "NotebookLM clone".
- **Cách đọc:** phần 1 đến 3 là sự kiện bên ngoài (model, giá, ngày ngừng hỗ trợ đổi nhanh, xem ngày ở trên). Phần 4 là hiện trạng app. Phần 5 trở đi là thiết kế. Chỉ cần biết sẽ làm gì thì đọc phần 5 và 6.

---

## 1. Câu hỏi gốc

Ảnh chụp bảng **Studio** của NotebookLM có 9 ô: Tổng quan bằng âm thanh, Tổng quan bằng video, Báo cáo (nhãn "Mới!"), Bài kiểm tra, Bảng dữ liệu, Bản trình bày, Bản đồ tư duy, Thẻ ghi nhớ, Bản đồ họa thông tin.

Câu hỏi: làm từng ô này trong Trev AI thì dùng model nào, chạy local hay API, và làm theo thứ tự nào. Kèm một câu trả lời của Gemini (xem phần 3).

## 2. NotebookLM thật sự làm gì (đã xác nhận)

Trang hỗ trợ chính thức của Google (Create a notebook in NotebookLM) liệt kê các đầu ra Studio: **Notes, Audio Overviews, Video Overviews, Mind maps, Reports, Data Tables, Flashcards hoặc Quizzes, Slide Decks, Infographics**. Những điều trang này nói:

- Mọi đầu ra được tạo **từ các nguồn của notebook**.
- **Báo cáo** có thể tùy biến hoặc theo mẫu (FAQ, study guide, briefing document, hoặc định dạng AI gợi ý). Xuất được sang **Google Docs**; nếu có bảng thì xuất sang **Sheets** (mỗi bảng một tab).
- **Bảng dữ liệu** tạo bằng một cú bấm, hoặc tùy biến bằng lời mô tả hàng/cột và ngôn ngữ. Xuất sang **Sheets**: nội dung ở tab 1, **trích dẫn ở tab 2**.
- Xem được **câu lệnh (prompt) đã dùng** để tạo audio, video, flashcards, quiz, báo cáo (menu ba chấm).
- Khi mới thêm nguồn, một số đầu ra có thể được **tạo tự động** và không tính vào hạn mức.
- Trang **không** nêu hạn mức cụ thể và không nêu cách xuất cho các đầu ra còn lại.

Về video và hình ảnh:

- Bài của Google (13/10/2025): **Video Overviews** nâng cấp, hình minh họa vẽ bằng **Nano Banana** (mô hình ảnh của Gemini). Hai kiểu: **Explainer** (chi tiết) và **Brief** (ngắn). Sáu phong cách: Watercolor, Papercraft, Anime, Whiteboard, Retro Print, Heritage. Đã đọc.
- **Infographic và Slide Deck** do mô hình ảnh sinh ra (nguồn thứ cấp nói Nano Banana Pro). **Chưa có nguồn Google xác nhận** tên model, nên coi là chưa xác nhận. Điều chắc chắn hơn: chúng **không** do model chữ viết SVG/HTML.
- Một bài nguồn thứ cấp nói "Cinematic Video Overviews" (3/2026, chỉ gói Ultra, dùng Veo 3). **Chưa xác nhận.**
- Audio Overview: hai "người dẫn" thảo luận về nguồn; chỉnh được định dạng, ngôn ngữ, độ dài; có chế độ tương tác (bấm Join để hỏi xen vào). Nguồn thứ cấp, nhiều người cùng nói nên khá chắc.
- Mind map của NotebookLM **tương tác**: bấm một nhánh thì mở chat bám nguồn về nhánh đó (nguồn thứ cấp).

## 3. Đối chiếu câu trả lời của Gemini

Gemini gom 9 ô thành 3 nhóm (chữ/cấu trúc, âm thanh, video) và đề xuất lai: **Qwen2.5-7B local làm hầu hết**, TTS miễn phí cho âm thanh, API ngoài cho video.

| Ý của Gemini | Tình trạng | Ghi chú |
|---|---|---|
| Chia 3 nhóm, 7 ô là chữ/cấu trúc | **Hơi sai** | Slide và Infographic của NotebookLM là **ảnh do model ảnh sinh**, không phải chữ. Chia hợp lý hơn thành 4 nhóm: (a) JSON có cấu trúc: quiz, flashcards, bảng, bản đồ tư duy; (b) văn bản: báo cáo; (c) bố cục thị giác: slide, infographic; (d) âm thanh, video. Gemini còn nhầm trong chính câu trả lời: "Đồ họa code" nằm ở nhóm chữ mà bảng lại gọi là "Bản đồ họa thông tin" |
| Model dự phòng "Gemini 2.0 Flash / 1.5 Pro" | **Đã lỗi thời** | Trang chính thức (cập nhật 20/10/2026): `gemini-2.0-flash` và `-001` **ngừng 1/6/2026**, thay bằng `gemini-3.6-flash`. Model flash mới nhất trong danh sách là `gemini-3.8-flash` (ra 2/9/2026). `gemini-2.5-flash` không có ngày ngừng nhưng trang ghi "chỉ cho người đã dùng trước đây" |
| "Google Veo 2 / Luma" cho video | **Veo 2 đã ngừng** (30/6/2026). **Veo 3.1 ngừng sớm nhất 22/10/2026**, thay bằng `gemini-omni-1.1-flash` | Chưa kiểm Luma, HeyGen (giá, API). Với dự án, video AI sinh hoàn toàn là phần cuối cùng, xem phần 6 |
| `Qwen2.5-7B` local "cân" cả 7 ô, chỉ cần ép JSON | **Một nửa đúng** | JSON ép bằng ngữ pháp (grammar) của llama.cpp thì luôn hợp lệ về cú pháp, nhưng nội dung (đáp án đúng, câu hỏi hay) vẫn phụ thuộc model. 7B Q4 hay bịa đáp án nhiễu hoặc sai đáp án. Phải có bước kiểm tra, xem 5.2. App hiện chưa chắc truyền được tham số ép JSON cho llama.cpp: **chưa kiểm** |
| Mind map bằng Mermaid | **Dùng được nhưng không tối ưu** | Mermaid có loại `mindmap` (theo hiểu biết, chưa kiểm phiên bản). Nhược: model nhỏ hay sai cú pháp, dự án **chưa có** mermaid (chỉ có KaTeX), và NotebookLM cần mindmap **tương tác**. Đề xuất: model trả **cây JSON** rồi app tự vẽ, xem 5.3 |
| Slide bằng Marp hoặc `python-pptx` | **`python-pptx` không hợp** | Dự án là Node (pnpm), Python là phụ thuộc mới. Cách gọn hơn: model trả JSON `[ {title, bullets, notes} ]`, xem trước trong app, xuất `.pptx` bằng thư viện Node (ví dụ `pptxgenjs`, **chưa kiểm** giấy phép/kích thước). Slide đẹp như NotebookLM cần model ảnh |
| Infographic bằng SVG/HTML do Qwen 7B sinh | **Rủi ro chất lượng** | Google làm bằng model ảnh. SVG do 7B viết thường xấu hoặc lệch. Để cuối, xem phần 6 |
| `edge-tts` cho giọng Việt, "miễn phí 100%, không tốn VRAM" | **Đúng một phần, có rủi ro** | Thư viện dùng **dịch vụ đọc to trực tuyến của Microsoft Edge**, không có tài liệu chính thức cho bên thứ ba, có thể hỏng bất cứ lúc nào. Phiên bản 7.0.0 đổi giấy phép sang LGPLv3. Là **thư viện Python**. **Văn bản gửi lên Microsoft** nên trái nguyên tắc "tài liệu không rời máy". Tên giọng `vi-VN-HoaiMyNeural` / `NamMinhNeural` **chưa xác nhận**, phải chạy `edge-tts --list-voices` |
| `Kokoro-82M` cho tiếng Anh, chạy nhẹ | **Đúng** | Nguồn thứ cấp: Apache, **8 ngôn ngữ, không có tiếng Việt**. Hợp với việc Gemini chỉ gán cho tiếng Anh. Chưa đọc model card chính thức |
| `bge-m3` để nhúng tìm kiếm | Đã đối chiếu ở [notebooklm-rag.md](notebooklm-rag.md) mục 3.2 | |
| "Google cho xài Free Tier rất thoải mái" | **Không bảo đảm** | Có chuỗi thảo luận "Has Gemini API Completely Stopped Its Free Tier?" trên diễn đàn Google (chưa đọc nội dung). Chính dự án đã gặp Gemini 3.6 flash trả 503 khi quá tải. Hạn mức thật: phải xem trong AI Studio |

**Điều Gemini làm tốt:** nhìn ra là 9 ô thực chất ít loại việc, và đa số chỉ là **"model chữ trả dữ liệu có cấu trúc, app vẽ ra"**. Đúng và là xương sống của thiết kế dưới đây.

**Thứ Gemini bỏ sót:**
- Không nói chuyện **trích dẫn** (NotebookLM gắn nguồn cho bảng dữ liệu, quiz...).
- Không nói về **kiểm tra đầu ra** (đáp án quiz có đúng với nguồn không).
- Không nói nguồn dài thì đầu vào lấy ở đâu (báo cáo/quiz cần nhìn **cả tài liệu**, truy xuất vài đoạn không đủ).
- Không có **giọng Việt chạy local**; chỉ có đường dùng dịch vụ ngoài (edge-tts, TTS của Gemini).

## 4. Hiện trạng Trev AI (điều liên quan)

- Hiển thị: `Markdown.tsx` có GFM (bảng), toán KaTeX, khối mã tô màu. **Không** có mermaid, không phát âm thanh, không tạo file.
- Đọc `.pptx`/`.docx`/`.xlsx` chỉ để **lấy chữ** (`server/src/core/documents.ts`); chưa có chỗ **tạo** file.
- Đã có sẵn: project, danh sách nguồn (`attachments`, `project_files`), nhiều provider và `Helpers`, đếm token từng tin nhắn, danh sách model trong `InfoPanel`.
- Model miễn phí qua 9router có lúc bị cắt giữa chừng (đã xử lý tự nối tiếp cho **chat**). Đầu ra **JSON** mà bị cắt giữa chừng là hỏng cả cục: cần **thử lại**, không "nối tiếp".
- Phần truy xuất, chia đoạn, tóm tắt sẵn: **chưa làm**, xem [notebooklm-rag.md](notebooklm-rag.md) mục 6.

## 5. Thiết kế đề xuất: "Studio" trong trang project

### 5.1 Ý chính
Một đầu ra Studio = **(nguồn đầu vào) + (một câu lệnh theo loại) + (một khuôn JSON/Markdown) + (một cách vẽ) + (một cách xuất)**. Làm **một đường ống chung**, mỗi loại chỉ thêm khuôn và cách vẽ.

```
Studio -> chọn loại -> lấy đầu vào (nguồn, đã cắt theo ngân sách) -> gọi model (một lượt, ép khuôn)
       -> kiểm tra khuôn + kiểm tra nội dung -> (hỏng thì thử lại tối đa 2 lần) -> lưu -> vẽ
```

Lưu trong bảng mới (đề xuất):

```sql
CREATE TABLE studio_outputs (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
  kind TEXT NOT NULL,            -- report|quiz|flashcards|table|mindmap|slides|audio|infographic|video
  title TEXT NOT NULL,
  body TEXT NOT NULL,            -- JSON (hoặc Markdown với kind=report)
  model TEXT NOT NULL, prompt_tokens INTEGER, completion_tokens INTEGER,
  source_ids TEXT NOT NULL, created_at INTEGER NOT NULL
);
```

Ghi lại `model` và số token để hiện **tốn bao nhiêu** cho mỗi đầu ra (cùng kiểu với "Helper context" đã có).

### 5.2 Đầu vào và kiểm tra
- **Đầu vào:** báo cáo/quiz/flashcards/bảng cần nhìn **toàn bộ** nguồn. Tài liệu nhỏ: gửi nguyên văn. Tài liệu lớn: dùng **bản tóm tắt sẵn** (bước 7 của [notebooklm-rag.md](notebooklm-rag.md)) hoặc model ngữ cảnh dài miễn phí. Trong lúc chưa có tóm tắt sẵn: bản đầu chỉ cho nguồn vừa ngân sách, tài liệu quá lớn thì báo rõ.
- **Chọn nguồn:** người dùng tick nguồn nào đưa vào (NotebookLM cũng cho chọn).
- **Kiểm tra khuôn:** parse JSON, kiểm bằng khuôn (số lựa chọn, trường bắt buộc). Hỏng thì thử lại có kèm lỗi.
- **Kiểm tra nội dung (rẻ, làm được):** mỗi câu quiz/thẻ/ô bảng mang một **trích dẫn** (`source`, `page` hoặc câu ngắn lấy từ nguồn); app kiểm câu đó **có thật nằm trong nguồn** không. Không có thì đánh dấu "chưa kiểm chứng" thay vì tin.
- **Model:** đây là việc cần JSON ổn định và đúng ý, nên mặc định dùng model API mạnh (Gemini flash hiện hành; Claude Haiku khi cần). Local 7B chỉ cho tài liệu riêng tư và cần ép bằng ngữ pháp (chưa chắc app truyền được tham số này, phải kiểm).

### 5.3 Từng loại

| Loại | Model trả về | App vẽ | Xuất | Độ khó |
|---|---|---|---|---|
| **Flashcards** | `[{front, back, source}]` | thẻ lật, chế độ ôn | CSV/TSV (Anki nhập được dạng văn bản tách tab; theo hiểu biết, chưa kiểm) | thấp |
| **Quiz** | `[{q, options[4], answer(0-3), explanation, source}]` | form chọn, chấm điểm, xem giải thích | JSON, in | thấp |
| **Báo cáo** | Markdown có trích dẫn `[mã]` (dùng chung cơ chế trích dẫn của file kia) | **`Markdown` đang có** | `.md` (Docs/Word để sau) | thấp |
| **Bảng dữ liệu** | `{columns[], rows[][], cites}` | bảng (có sẵn kiểu bảng) | CSV | thấp |
| **Bản đồ tư duy** | **cây JSON** `{label, children[]}` (không phải Mermaid) | cây thu gọn/mở rộng trước, vẽ nối bằng SVG sau; bấm nhánh = mở chat hỏi về nhánh | ảnh/SVG | trung bình |
| **Bản trình bày** | `[{title, bullets[], notes}]` | xem từng slide trong app | `.pptx` (thư viện Node, chưa chọn) | trung bình |
| **Âm thanh** | kịch bản `[{speaker: A hoặc B, text}]` | trình phát; bản đầu đọc bằng **TTS của trình duyệt** | tệp âm thanh (cần TTS phía server) | trung bình đến cao |
| **Infographic** | ảnh từ model ảnh, hoặc SVG/HTML | ảnh | PNG | cao, chất lượng khó đoán |
| **Video** | kịch bản + ảnh + giọng đọc ghép bằng ffmpeg | trình phát | MP4 | cao nhất |

Lý do mind map dùng cây JSON: sai một dấu cú pháp Mermaid là hỏng cả hình; JSON đã được kiểm khuôn nên luôn vẽ được, và nhánh bấm được là điều NotebookLM có mà Mermaid khó làm.

### 5.4 Âm thanh: các đường đi (vấn đề khó nhất)

| Cách | Ưu | Nhược |
|---|---|---|
| **TTS của trình duyệt** (`speechSynthesis`) | Không thêm gì, không rời máy, không tốn tiền | Chất lượng và có giọng Việt hay không tùy Windows/trình duyệt (**chưa kiểm trên máy này**); không ra file; không lưu được |
| **TTS của Gemini API** (`gemini-3.8-flash-tts` có trong danh sách chính thức, không có ngày ngừng) | Giọng tốt, ra file | Chưa kiểm: có giọng Việt, có nhiều người nói trong một lượt, giá, hạn mức miễn phí. Văn bản đi ra ngoài |
| **`edge-tts`** | Rẻ, giọng Việt nghe được theo lời đồn | Không chính thức, có thể hỏng; Python; gửi chữ lên Microsoft |
| **Kokoro-82M local** | Local, nhẹ | **Không có tiếng Việt** |
| **Model TTS tiếng Việt chạy local khác** | Riêng tư | **Chưa tra** (cần nghiên cứu riêng nếu muốn đi đường này) |

Đề xuất: **làm kịch bản trước**, bản đầu phát bằng TTS trình duyệt để thấy ngay hiệu quả; sau đó chọn một TTS ra file sau khi **nghe thử giọng Việt thật**.

## 6. Thứ tự làm đề xuất
Mỗi bước dùng được độc lập. Chưa có bước nào cần embedding.

1. **Đường ống chung:** route tạo đầu ra, bảng `studio_outputs`, gọi model một lượt, kiểm khuôn + thử lại, tab "Studio" trong trang project (chọn nguồn, nút tạo, danh sách đầu ra, hiện token). Test cho phần kiểm khuôn/thử lại.
2. **Flashcards + Quiz** (JSON đơn giản, ra giá trị học tập ngay; hợp với việc học đại học).
3. **Báo cáo** (dùng `Markdown`) và **Bảng dữ liệu** (xuất CSV).
4. **Kiểm tra trích dẫn** cho các loại trên.
5. **Bản đồ tư duy** (cây JSON, vẽ).
6. **Bản trình bày** (xem trước + xuất `.pptx`).
7. **Kịch bản âm thanh** + phát bằng TTS trình duyệt.
8. **Sau cùng, nếu cần:** TTS ra file, infographic, video.

Việc cần xong ở [notebooklm-rag.md](notebooklm-rag.md) để Studio dùng tốt với tài liệu lớn: giữ trang PDF (bước 1) và **tóm tắt sẵn** (bước 7). Có thể làm Studio **trước** cho tài liệu nhỏ.

## 7. Cách đo và tiêu chí hoàn thành
- **Tỷ lệ JSON hợp lệ ngay lần đầu** theo từng model (mục tiêu: sau tối đa 2 lần thử lại gần như luôn hợp lệ).
- **Độ đúng của quiz:** lấy 20 câu từ 2 tài liệu thật, đối chiếu tay đáp án với nguồn; đếm sai đáp án và sai trích dẫn.
- **Độ bao phủ:** quiz/flashcards có trải đều tài liệu hay chỉ dồn đầu tài liệu.
- **Token và thời gian** mỗi đầu ra, so giữa model miễn phí, Haiku 5.5 và local.
- **Mind map/slide:** đọc được, không quá 3 cấp, mỗi slide không quá ~6 ý.
- Hoàn thành mỗi bước khi `pnpm test` và `pnpm build` qua và đầu ra của bước đó dùng được trên tài liệu thật.

## 8. Rủi ro
- Model nhỏ/miễn phí bịa đáp án quiz nghe rất tự tin: phải có trích dẫn kiểm được.
- Đầu ra bị cắt giữa chừng (503, `finish: length`) làm JSON hỏng: cần thử lại, đặt giới hạn số lần.
- Nguồn dài hơn ngân sách: báo cáo/quiz chỉ phủ một phần nếu không có tóm tắt sẵn.
- TTS và model ảnh/video **gửi dữ liệu ra ngoài** và có thể tốn tiền; cần hỏi trước khi gọi.
- Tên và vòng đời model đổi rất nhanh (xem phần 3): đừng ghi cứng tên model trong code, chọn qua cài đặt.
- Thư viện mới (`.pptx`, mermaid nếu dùng) tăng kích thước và phải kiểm giấy phép.

## 9. Cần thử / chưa biết
- llama.cpp trong app có nhận `response_format`/ngữ pháp để ép JSON không.
- TTS trình duyệt có giọng Việt nghe được trên máy này không.
- TTS của Gemini: có giọng Việt, nhiều người nói, giá, hạn mức miễn phí.
- `gemini-3.8-flash`: hạn mức miễn phí và điều khoản dữ liệu với tài liệu riêng tư.
- Infographic/slide bằng model ảnh: giá, chất lượng chữ tiếng Việt trong ảnh.
- Thư viện tạo `.pptx` cho Node: chọn cái nào.
- Giọng `vi-VN-*` của edge-tts hiện còn hay không.

## 10. Nguồn
- Trang hỗ trợ NotebookLM, các đầu ra Studio (đã đọc): https://support.google.com/notebooklm/answer/16206563?hl=en
- Google, Video Overviews nâng cấp với Nano Banana (13/10/2025, đã đọc): https://blog.google/technology/google-labs/video-overviews-nano-banana/
- Gemini API, danh sách ngừng hỗ trợ và model thay thế (cập nhật 20/10/2026, đã đọc): https://ai.google.dev/gemini-api/docs/deprecations
- Infographic/slide bằng Nano Banana Pro (nguồn thứ cấp, chưa xác nhận): https://www.analyticsvidhya.com/blog/2025/12/infographics-and-ppts-with-notebooklm/
- Cinematic Video Overviews (nguồn thứ cấp, chưa xác nhận): https://cyfuture.cloud/kb/ai/what-is-notebooklm-features-and-how-to-use-it-in-2026
- edge-tts trên PyPI: https://pypi.org/project/edge-tts/
- Kokoro-82M GGUF (ngôn ngữ hỗ trợ, nguồn thứ cấp): https://huggingface.co/simonfxr/kokoro.cpp-GGUF
- Thread về Free Tier của Gemini API (chưa đọc nội dung): https://discuss.ai.google.dev/t/has-gemini-api-completely-stopped-its-free-tier/109230

**Nhật ký tra cứu (tóm tắt):** đã tra các đầu ra Studio của NotebookLM, cách tạo video/infographic/slide, vòng đời model Gemini (2.0 Flash, Veo, flash mới nhất, TTS, embedding), edge-tts, Kokoro-82M; đã mở trang hỗ trợ NotebookLM, bài Video Overviews, trang deprecations của Gemini; kiểm trong dự án: `Markdown.tsx` (KaTeX, không mermaid), `documents.ts` (chỉ đọc Office). Chưa tra: Luma/HeyGen, TTS tiếng Việt chạy local, thư viện `.pptx` cho Node, hạn mức Gemini free tier.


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
