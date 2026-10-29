# beta/

Ghi chú nghiên cứu và kế hoạch cho những ý tưởng **chưa làm** (hoặc đang thử). Mỗi file tự đủ để đọc lại về sau mà không cần nhớ cuộc trò chuyện đã sinh ra nó.

Quy ước:

- Mỗi file mở đầu bằng **Trạng thái** (chưa làm / đang làm / đã làm và nằm ở đâu) và **ngày viết**. Thông tin về thế giới bên ngoài (model, sản phẩm, giá) đổi theo thời gian, nên luôn kiểm tra lại ngày.
- Code của app **không** import gì từ thư mục này.

| File | Nội dung | Trạng thái |
|---|---|---|
| [agent-mode.md](agent-mode.md) | Agent mode: AI tự làm nhiều bước (tìm trong sách, viết và sửa file, chạy lệnh) trong một notebook hoặc project; vì sao không đua với Claude Code, vì sao để Tauri sau | Chưa làm, chưa viết dòng code nào |
| [intelligent-ui.md](intelligent-ui.md) | Nghiên cứu "Intelligent UI" của GPT-6 trong ChatGPT, và kế hoạch làm bản nhỏ cho Trev AI (khối tương tác `trev-ui`) | Chưa làm, chưa viết dòng code nào |
| [notebooklm-rag.md](notebooklm-rag.md) | Cơ chế NotebookLM đọc tài liệu dài mà ít token, đối chiếu hai câu trả lời của Gemini, và thiết kế "Sources" kiểu NotebookLM cho Trev AI (truy xuất BM25 + embedding, trích dẫn, các chế độ trả lời) | Chưa làm, chưa viết dòng code nào |
| [notebooklm-studio.md](notebooklm-studio.md) | 9 đầu ra Studio của NotebookLM (âm thanh, video, báo cáo, quiz, bảng, slide, mind map, flashcards, infographic), đối chiếu câu trả lời của Gemini, và thiết kế "Studio" cho Trev AI | Chưa làm, chưa viết dòng code nào |
