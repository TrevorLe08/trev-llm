# Hướng cải thiện agent của Trev LLM (cho AI code)

Ghi ngày 2026-12-03, sau bản 1.2.4. Rút ra từ hai video test: Kimi K3.1 làm website học tiếng Anh, GPT-6 Luna làm game FPS.

## Hiện trạng

- **Đủ dùng** cho landing page, web nhỏ, game prototype, tool cá nhân: agent tự lập todo, viết file, chạy dev server, mở browser bấm thử, xem bản mobile rồi báo cáo.
- **Chưa đủ tin** cho codebase lớn, sửa bug sâu, refactor: chậm, phải ngồi bấm duyệt, kiểm tra chủ yếu bằng ảnh chụp.
- **Model mạnh hơn giải quyết được**: tự biết lập todo, tự kiểm tra, code ít vòng sửa hơn, đỡ phụ thuộc lời nhắc của app.
- **Model mạnh không giải quyết được** (phần của app): số lần hỏi duyệt (model càng chăm kiểm tra càng hỏi nhiều), tốc độ, đứt kết nối khi viết file lớn, browser bản web không khóa chuột cho game, chi phí.

## Đề xuất, xếp theo lợi so với công sức

| # | Việc | Công sức | Trạng thái |
|---|---|---|---|
| 1 | Bớt hỏi duyệt khi dùng browser | nhỏ | **Đã làm** |
| 2 | Bớt hỏi duyệt với lệnh chỉ đọc | nhỏ đến vừa | Chưa làm |
| 3 | Ghi file lớn thành nhiều phần | nhỏ | Chưa làm |
| 4 | Bắt chạy build, test hoặc typecheck trước khi báo xong | vừa | Chưa làm |
| 5 | Subagent chuyên test browser | vừa | Chưa làm |
| 6 | Nâng model lập plan theo kiểu Orchestrator | vừa | Chưa làm |
| 7 | Chơi game (khóa chuột) trong browser bản web | lớn | Để sau |

### 1. Bớt hỏi duyệt khi dùng browser (đã làm)

Ở **Auto edits**, mở trang, click, gõ, kéo, bấm phím không hỏi nữa (`actKey` và khóa `browser-open` trong `agent/browser.ts`). Lý do: browser của agent chỉ vào được máy này, link ra web đã bị chặn sẵn. Ask và Plan first vẫn hỏi như cũ. Rủi ro còn lại: trang local có nút xóa dữ liệu thì agent bấm được mà không hỏi.

### 2. Bớt hỏi duyệt với lệnh chỉ đọc

`run_command` ở Auto edits vẫn hỏi mọi lệnh. Có thể cho qua các lệnh chỉ đọc hoặc chỉ kiểm tra: `git status`, `git diff`, `git log`, lệnh test, build, typecheck mà dự án định nghĩa. Cần cẩn thận vì lệnh "test" có thể chạy script bất kỳ, nên chỉ nhận lệnh lấy từ `package.json`, AGENTS.md hoặc tương tự.

### 3. Ghi file lớn thành nhiều phần

Kimi viết nguyên file trong một lần gọi tool, mất khoảng 4 phút. 9Router đứt giữa chừng thì phải viết lại từ đầu. Dặn agent: file dài hơn khoảng 300 dòng thì ghi khung trước, rồi `ws_edit` thêm từng phần. Mỗi lần gọi ngắn hơn, đứt kết nối chỉ mất một phần.

### 4. Kiểm tra chắc hơn

App đã trả lại lần gọi finish đầu nếu agent viết code mà chưa chạy. Siết thêm: dự án có sẵn lệnh build, test hoặc typecheck (đọc từ `package.json`, AGENTS.md) thì phải chạy và qua mới được báo xong. Model mạnh tận dụng phần này tốt nhất.

### 5. Subagent chuyên test browser

Mỗi bước browser trả về nội dung trang, danh sách nút, có khi kèm ảnh: khoảng 1–3k token. Model chính phải mang hết trong context và gửi lại ở mọi lượt sau; test 20 lần bấm có thể đội thêm 40–60k token. Giao cho subagent dùng model rẻ có vision: nó bấm trong context riêng, trả về model chính một báo cáo ngắn kèm 1–2 ảnh chỗ có vấn đề.

- Antigravity làm đúng kiểu này: browser subagent có context riêng, mặc định dùng Gemini Flash.
- Hiện subagent của Trev chỉ được đọc, sửa file và chạy lệnh (`WORKER_TOOLS` trong `agent/sub.ts`), chưa có browser tool.
- Mặt trái: model yếu dễ nói "trông ổn" khi giao diện sai; báo cáo mất chi tiết; chậm hơn một nhịp; một chat chỉ có một browser nên model chính và subagent không dùng cùng lúc được; model chính có cache tốt thì khoảng chênh nhỏ lại.

### 6. Nâng model lập plan theo kiểu Orchestrator

Orchestrator của Antigravity: một agent, một hội thoại, hai model chuyền quyền trong cùng lượt trả lời. Planner (model lớn) đọc code, viết plan, xem lại tiến độ; executor (model nhanh) sửa file, chạy build và test. Planner nhận lại quyền khi: bắt đầu mỗi tin nhắn, một bước kiểm tra fail 2 lần, code chạy khác dự đoán, gặp lựa chọn thiết kế plan chưa tính, người dùng nhắn giữa chừng, và định kỳ với task dài.

Trev đã có bản đơn giản: model lập plan chạy lượt đầu và lượt ngay sau một tool lỗi (`planRound` trong `chat/generate.ts`). Có thể thêm:

- Chỉ gọi model lập plan khi **cùng một việc fail 2 lần**, không phải mọi lỗi vặt (sai đường dẫn).
- Khi người dùng **nhắn giữa chừng** lúc agent đang làm.
- **Định kỳ xem lại** với task dài, ví dụ mỗi 10–15 bước.
- **Duyệt lại trước khi báo xong**: model lập plan kiểm tra kết quả trước lần gọi finish.

Antigravity còn có **subagents** riêng (context riêng, chạy nền song song, tự tạo worktree); đó là chuyện khác với Orchestrator.

### 7. Chơi game trong browser bản web

Bản web hiện trang dưới dạng ảnh chụp liên tục nên không khóa được chuột thật (bản desktop thì được). Muốn chơi FPS phải đổi cử động chuột thành chuyển động tương đối gửi qua trình duyệt chạy ngầm. Tốn công, chỉ có lợi cho game.

## Tiết kiệm khi dùng model mạnh

Trev đã chọn riêng được model lập plan và model cho subagent: để model mạnh lập kế hoạch, model rẻ làm việc vặt. Các mục 5 và 6 mở rộng hướng này.

## Nguồn về Antigravity

- [Docs: Models (Orchestrator)](https://antigravity.google/docs/models)
- [Docs: Subagents](https://antigravity.google/docs/subagents)
- [Docs: Browser use](https://antigravity.google/docs/browser)
- [InfoWorld, 13/11/2026](https://www.infoworld.com/article/4248403/google-adds-multi-model-orchestrator-gemini-4-hydrogen-to-antigravity.html)
- [RohitAI, 12/11/2026](https://rohitai.com/blog/antigravity-orchestrator-model-switching)
