# beta/

Ghi chú nghiên cứu và kế hoạch cho những ý tưởng **chưa làm** (hoặc đang thử). Mỗi file tự đủ để đọc lại về sau mà không cần nhớ cuộc trò chuyện đã sinh ra nó.

Quy ước:

- Mỗi file mở đầu bằng **Trạng thái** (chưa làm / đang làm / đã làm và nằm ở đâu) và **ngày viết**. Thông tin về thế giới bên ngoài (model, sản phẩm, giá) đổi theo thời gian, nên luôn kiểm tra lại ngày.
- Code của app **không** import gì từ thư mục này.

| File | Nội dung | Trạng thái |
|---|---|---|
| [agent-mode.md](agent-mode.md) | Agent mode có tab riêng: AI tự làm nhiều bước (tìm trong sách, viết và sửa file, chạy lệnh) trong một folder, gắn notebook hoặc project; cách cho Gemma 4 E4B gọi tool chắc chắn (có số đo); vì sao không đua với Claude Code | Xong phần thiết kế (bảng ở phần 0). Chưa có: thử với Claude/Gemini, các tính năng "Sau đó"/"Đắt" ở phần 14 |
| [intelligent-ui.md](intelligent-ui.md) | Nghiên cứu "Intelligent UI" của GPT-6 trong ChatGPT, và kế hoạch làm bản nhỏ cho Trev AI (khối tương tác `trev-ui`) | Đã làm (khối ```` ```ui ````, `client/src/components/ui-intelligent/`); khác kế hoạch: khối Địa điểm có link OpenStreetMap |
| [notebooklm-rag.md](notebooklm-rag.md) | Cơ chế NotebookLM đọc tài liệu dài mà ít token, đối chiếu hai câu trả lời của Gemini, và thiết kế "Sources" kiểu NotebookLM cho Trev AI (truy xuất BM25 + embedding, trích dẫn, các chế độ trả lời) | Đã làm cả 8 bước (`server/src/rag/`, notebook); đo bằng `pnpm --filter server rag-eval` |
| [notebooklm-studio.md](notebooklm-studio.md) | 9 đầu ra Studio của NotebookLM (âm thanh, video, báo cáo, quiz, bảng, slide, mind map, flashcards, infographic), đối chiếu câu trả lời của Gemini, và thiết kế "Studio" cho Trev AI | Đã làm trừ video (`server/src/chat/studio.ts`). Âm thanh có từ 11/11/2026: kind **Podcast**, đọc bằng model ở tab Voice (`server/src/chat/speech.ts`). Từ 11/11/2026 Key points, Summary, FAQ, Data table không còn là nút riêng: tick **Also add** trong Study guide, làm chung một lần gọi |
| [video.md](video.md) | Video: AI làm slide và bài giảng cùng lúc, giọng đọc nói tới đâu thì chuyển slide tới đó, xuất MP4 bằng ffmpeg | Chưa làm. Phần nền Podcast (kịch bản, âm thanh từng câu, độ dài) đã có từ 11/11/2026 |
| [google-sdk.md](google-sdk.md) | Google Gen AI SDK (`@google/genai`): gọi chat, embedding, ảnh (Gemini, Imagen), giọng đọc và video (Veo) thế nào; chữ ký thought khi gọi tool | Chat, embedding, ảnh, giọng đã chuyển sang SDK (11/11/2026). Video Veo chưa làm |
| [ai-tests.md](ai-tests.md) | Nhật ký mọi lần test với AI thật: cài đặt, câu giao việc nguyên văn, tiêu chí đạt, kết quả local, cột chờ kết quả cloud; đoạn code chạy lại test trong app | 8 test với Gemma 4 E4B local; chưa thử cloud |
| [local-models.md](local-models.md) | Model GGUF chạy local hợp với app trên máy 8 GB VRAM: so sáu model đã hỏi, các model tương tự có tag gọi tool, và cách thử để chọn | Mới tìm hiểu, chưa chạy thử model nào |
