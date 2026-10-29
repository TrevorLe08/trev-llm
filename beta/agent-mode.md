# Agent mode: AI tự làm nhiều bước trong notebook và project

- **Ngày viết:** 29/10/2026 (thứ Năm).
- **Trạng thái:** mới bàn ý tưởng, **chưa viết dòng code nào**, chưa được duyệt để làm.
- **Cách đọc:** phần 1 và 2 là lý do và quyết định. Phần 3 đến 6 là thiết kế. Phần 7 là thứ tự làm.

---

## 1. Câu hỏi gốc

Không dùng Claude Code nữa mà cắm API key. Vậy có nên biến app thành một workspace, nơi agent đọc file, tạo file và chạy lệnh như Claude Code không? Có nên chuyển app thành phần mềm Windows bằng Tauri không?

## 2. Quyết định

- **Không đua với Claude Code về việc code.** Dùng API key vẫn chạy được Claude Code (tính tiền theo token). Codex CLI cũng chạy bằng API key OpenAI. Còn OpenCode, Cline hay Aider thì cắm được vào endpoint kiểu OpenAI, như 9Router hoặc llama.cpp. Tự làm cho bằng mấy công cụ này mất vài tháng, mà họ còn cập nhật liên tục. *(Chưa kiểm lại: giá hiện tại, và OpenCode hay Cline có chạy được với 9Router không.)*
- **Nên làm agent gắn với dữ liệu riêng của app.** App có những thứ các công cụ kia không có:
  - notebook đã lập chỉ mục (BM25 + embedding, có trích nguồn)
  - Studio
  - ghi chú
  - model local và chế độ chỉ dùng local
  - nhiều nguồn model trong cùng một chỗ

  Agent mạnh ở chỗ **học và làm bài dựa trên tài liệu của chính mình**.
- **Tauri để sau.** Server chạy bằng Node (Express, node:sqlite, tự mở llama-server), nên muốn dùng Tauri thì phải đóng gói Node chạy kèm. Thứ đổi lại chỉ là cửa sổ riêng, icon và file cài. Dùng một mình thì chọn "Install as app" trong Edge hoặc Chrome là đủ. Chỉ làm Tauri khi muốn gửi file cài cho người khác.

## 3. Agent mode là gì

Agent mode là một kiểu chat mà AI **tự làm nhiều bước liên tiếp** cho đến khi xong việc: tìm trong sách, viết file, chạy lệnh rồi kiểm tra lại kết quả. Người dùng giao việc, duyệt những bước có rủi ro, rồi xem kết quả.

- **Mở ở đâu:** một công tắc **Agent** ở ô nhập chat của notebook hoặc project. Bật lên thì là agent, tắt đi thì là chat thường. Không cần trang mới.
- **Không đổi các mode khác.** Chat, notebook và Studio vẫn chạy như cũ. Agent chỉ dùng lại chúng qua tool, như một người dùng tự bấm nút. Chat trong notebook bây giờ đã là một bản agent nhỏ, vì nó tự gọi `source_search` và `studio_create`.
- **Phạm vi:** mỗi agent chỉ làm trong **một notebook hoặc một project**. Mở trong notebook "C++" thì không thấy notebook khác hay các chat khác.

## 4. Tính năng

✅ = app đã có, 🆕 = cần làm thêm

**Đọc và tìm**
- ✅ Tìm trong sách của notebook, theo từ khóa và theo nghĩa, có trích nguồn (`server/src/chat/notebooks.ts`, `server/src/rag/embed.ts`)
- 🆕 Đọc ghi chú và kết quả Studio của notebook
- 🆕 Xem danh sách file, tìm chữ trong file, đọc file trong folder project

**Tạo mới**
- ✅ Tạo quiz, flashcard, mind map, slide (`server/src/chat/studio.ts`)
- ✅ Tạo file mới trong project (`server/src/chat/projects.ts`; hiện chỉ thêm file, không chạm file cũ)
- 🆕 Viết ghi chú vào notebook

**Sửa**
- 🆕 Sửa file có sẵn theo kiểu thay chuỗi cũ bằng chuỗi mới, hiện diff trước khi áp dụng, xử lý lúc chuỗi cũ không khớp
- 🆕 Sửa ghi chú do chính agent viết

**Chạy lệnh**
- ✅ Chạy script của skill sau khi được duyệt (`runSkillScript` trong `server/src/tools/skills.ts`: có giới hạn thời gian, giới hạn độ dài output)
- 🆕 Chạy lệnh trong folder project (biên dịch C++, chạy Python, chạy test): có giới hạn thời gian, nút dừng, và trả output về cho agent sửa tiếp

**Tự làm nhiều bước**
- ✅ Hiện từng bước đã làm (`StepsGroup` trong chat)
- 🆕 Danh sách việc agent định làm, tích dần khi xong
- 🆕 Giới hạn số bước tối đa, để agent không chạy mãi và đốt tiền
- 🆕 Hỏi lại người dùng khi không chắc

**An toàn**
- ✅ Hỏi duyệt trước khi dùng tool, kèm "luôn cho phép" (`approvalKey`, `allowAlways` trong `server/src/tools/index.ts`, dùng ở `server/src/chat/generate.ts`)
- ✅ Chế độ chỉ dùng model local (`assertMayUse` trong `server/src/chat/privacy.ts`)
- 🆕 Chỉ làm trong một notebook hoặc một project, mọi đường dẫn bị giữ trong folder đó
- 🆕 Tự lưu bản git trước mỗi lượt, có nút hoàn tác
- 🆕 Không bao giờ được xóa notebook hay source, hoặc đổi cài đặt

**Model và chi phí**
- ✅ Chọn model, mức thinking
- 🆕 Prompt caching cho Claude. App đang gọi Claude qua lớp tương thích OpenAI nên chưa có cache. Agent mỗi bước gửi lại cả lịch sử, nên phải chuyển sang SDK riêng của Anthropic. Có cache thì phần lặp lại chỉ tốn khoảng 10% giá.
- 🆕 Tự tóm tắt khi hội thoại quá dài
- 🆕 Dùng model rẻ hoặc local cho việc vặt (tìm, tóm tắt), model mạnh cho việc khó (lên kế hoạch, viết code)
- 🆕 Hiện số token và tiền đã tốn ngay trong lúc chạy

## 5. Agent đụng tới phần khác ở mức nào

| Việc | Có làm thay đổi gì không |
|---|---|
| Tìm hoặc đọc sách của notebook | Không, chỉ đọc |
| Tạo quiz, flashcard, ghi chú | Thêm mục mới, mục cũ giữ nguyên |
| Tạo file trong folder project | Thêm file mới |
| Sửa file có sẵn, chạy lệnh | Có thay đổi, nên lần nào cũng hỏi duyệt và lưu bản git |
| Xóa notebook hoặc source, đổi cài đặt | Không cho agent làm |

## 6. Chạy ở đâu

```
Trình duyệt (giao diện app)
        │  giao việc, duyệt, xem kết quả
        ▼
Server Node trên máy  ← vòng lặp agent chạy ở đây
        │                (đọc sách trong SQLite, đọc và sửa file, chạy lệnh)
        ├──► Model cloud (Claude, Gemini, 9Router): nhận nội dung agent gửi lên
        └──► Model local (llama.cpp): mọi thứ ở lại trên máy
```

- **Giao diện:** trong trình duyệt như bây giờ. Sau này bọc bằng Tauri thì vẫn là nó, chỉ có cửa sổ riêng.
- **Vòng lặp agent:** chạy trong server Node, mở rộng từ vòng gọi tool ở `server/src/chat/generate.ts`.
- **File và lệnh:** chạy **thật trên máy**, trong folder project, với quyền tài khoản Windows. Vì thế lệnh nào cũng phải hỏi duyệt. Muốn cách ly chặt hơn thì sau này chạy trong WSL hoặc Docker.
- **Model:** dùng cloud thì những gì agent đọc (đoạn sách, nội dung file) sẽ được gửi lên nhà cung cấp. Dùng local thì không gì rời khỏi máy.
- **Dữ liệu:** ghi chú, Studio và lịch sử agent nằm trong SQLite ở `server/data`, giống mọi thứ khác.

## 7. Thứ tự làm

**Bản 1: chỉ thêm vào cái đã có.**
- Có công tắc Agent trong chat của notebook và project.
- Dùng lại các tool sẵn có, chỉ thêm ba tool mới, cả ba giữ trong folder làm việc:
  - đọc file (gồm cả liệt kê và tìm)
  - sửa file
  - chạy lệnh, có hỏi duyệt
- Có giới hạn số bước, nút dừng, và hiện token ngay trong lúc chạy.

**Bản 2, khi bản 1 dùng thấy ổn:**
- danh sách việc
- bản git và hoàn tác
- prompt caching cho Claude
- tóm tắt khi hội thoại dài
- chọn model theo từng bước

## 8. Ví dụ việc giao cho agent

1. **Ôn thi C++ chương 3 đến 5:** agent tìm trong sách, viết ghi chú tóm tắt có trích trang, tạo quiz và flashcard, rồi **biên dịch thử từng đoạn code trong quiz** để chắc đáp án đúng.
2. **Làm bài lab:** agent đọc đề trong notebook, viết code vào project, biên dịch, chạy test, sửa cho đến khi chạy được, rồi giải thích kèm trang giáo trình.
3. **Tìm chỗ hổng:** agent xem các câu quiz làm sai, tìm lại lý thuyết trong sách, soạn bài ôn và câu hỏi mới đúng chỗ yếu.
4. **Tài liệu riêng tư:** bật chế độ chỉ dùng local, agent chạy hoàn toàn bằng model trên máy.

## 9. Rủi ro

- **Lệnh chạy thật trên máy mà không có cách ly.** Hỏi duyệt và bản git là bắt buộc, không được bỏ.
- **Tốn token:** một lần tạo quiz trong Studio đã tốn 142k token. Agent nhiều bước còn tốn hơn, nên giới hạn số bước và caching phải có từ sớm.
- **Sửa file hụt:** model hay ghi sai chuỗi cũ. Tool sửa phải báo rõ chỗ không khớp để agent thử lại, không được âm thầm ghi đè.
- **Ví dụ 1 cần có sẵn trình biên dịch trên máy** (g++ hoặc clang).
