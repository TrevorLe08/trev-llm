# Nhật ký test AI: đã thử với model local, chờ thử lại với cloud

- **Ngày viết:** 10/11/2026 (thứ Ba). Thêm một mục mỗi lần test với AI thật.
- **Trạng thái:** 8 test với **Gemma 4 E4B local**. **Chưa thử test nào với model cloud** (cột "Cloud" còn trống).
- **Cách đọc:** phần 1 là máy và cài đặt chung. Phần 2 là cách chạy lại một test trong app. Phần 3 là từng test: mục đích, cách làm, tiêu chí đạt, kết quả. Phần 4 là thứ cần để ý khi chạy với cloud.

---

## 1. Cài đặt chung (trừ khi test ghi khác)

| Mục | Giá trị |
|---|---|
| Máy | RTX 5050 Laptop 8 GB VRAM, RAM 15,6 GB, Windows 11 |
| llama.cpp | b11680 CUDA, chế độ router của app (`server/src/models/llama.ts`), context nạp 131.072 |
| Model | `google_gemma-4-E4B-it-IQ4_XS` (GGUF, template chính chủ có tool) |
| Thinking | tắt (`effort: 'none'` → `chat_template_kwargs.enable_thinking: false`) |
| System prompt | persona của người dùng (Settings, áp cho mọi model, khoảng 2.500 ký tự, ép khuôn trả lời 4 phần, xưng "tao/mày") |
| Khối giao diện (```` ```ui ````) | bật |
| Notebook dùng để test | "CNTT" (sách Kiến trúc máy tính) |

## 2. Chạy lại một test trong app

Chạy `pnpm dev`, mở app, rồi dán đoạn này vào Console của trình duyệt (đổi `providerId`, `model`, nội dung). Nó tạo chat, gửi tin, tự **Allow** các thẻ duyệt và trả về tên các tool đã gọi cùng câu trả lời:

```js
async function runChat({ providerId, model, content, notebookId, agentDir, effort = 'none' }) {
  const conv = (await fetch('/api/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notebookId, agentDir }) }).then((r) => r.json())).conversation.id;
  const r = await fetch(`/api/conversations/${conv}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerId, model, content, ui: true, effort }) });
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '', msgId, answer = '';
  const calls = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const ev = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const name = ev.match(/^event: (\w+)/m)?.[1];
      const data = JSON.parse(ev.match(/^data: (.*)$/m)?.[1] ?? 'null');
      if (name === 'start') msgId = data.messages.at(-1).id;
      if (name === 'delta') answer += data.content ?? '';
      if (name === 'tool' && data.status === 'pending') fetch('/api/tool-calls/decide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId: msgId, callId: data.id, decision: 'allow' }) });
      if (name === 'tool' && ['done', 'error', 'denied'].includes(data.status)) calls.push(`${data.name}${data.status === 'done' ? '' : ' ' + data.status}`);
    }
  }
  return { conv, calls, answer };
}
// Xong thì xoá chat thử: fetch('/api/conversations/' + conv, { method: 'DELETE' })
```

`providerId` lấy từ `await fetch('/api/providers').then(r => r.json())` (llama.cpp của app là `llamacpp`). Lệnh trên chạy lâu hơn 45 giây thì gọi nó không `await` và đọc kết quả sau.

## 3. Các test

### T1. Notebook tốn bao nhiêu token (đo trên dữ liệu cũ)

- **Mục đích:** tìm chỗ tốn token trước khi tối ưu.
- **Cách làm:** đọc `stats_json` của 75 câu trả lời notebook có sẵn trong database (nhiều model, nhiều ngày), đếm đoạn gửi kèm và đoạn được trích dẫn `[n]`.
- **Kết quả:** prompt trung bình 24.300 token, cache 26%. Gửi 21,9 đoạn (6.650 token) mỗi câu, chỉ 2,3 đoạn (10%) được trích. Tool MCP + skills chiếm 3.200 token mỗi request. Trên 55 câu trả lời, **30% trích dẫn trỏ tới đoạn sau hạng 10**, nên **không** cắt số đoạn. Bước viết lại câu hỏi hỏng thật 2/58 lần (model trả lời luôn thay vì viết truy vấn).
- **Đã làm theo:** đoạn trích đi kèm câu hỏi thay vì nằm trong system message (để cache trúng); bỏ câu viết lại nào trông như câu trả lời.
- **Cloud:** chưa. Đáng đo lại tỉ lệ cache khi dùng Claude (cache tường minh) và Gemini/OpenAI (cache ngầm).

### T2. Notebook trả lời và cache sau khi xếp lại prompt

- **Cách làm:** chat notebook CNTT, ba câu liên tiếp.
- **Tiêu chí đạt:** đúng, trích dẫn đúng, câu nối tiếp được viết lại đủ nghĩa, lượt sau đọc được từ cache.

| Câu hỏi | Trả lời | Prompt | Đọc từ cache | Chờ chữ đầu |
|---|---|---|---|---|
| ENIAC nặng bao nhiêu tấn? | 30 tấn [1], đúng | 10.377 | 0 (lần đầu) | 21,4 s (nạp model) |
| Ai đã thiết kế nó? | Mauchly và Eckert [2], đúng | 12.132 | 4.309 | 8,1 s |
| Thế hệ hai thay đèn điện tử bằng gì? | transistor lưỡng cực [1], đúng | 13.534 | 4.340 | 9,6 s |

- "Ai đã thiết kế nó?" được viết lại thành "Ai đã thiết kế máy tính ENIAC?". **Kết quả local: đạt.**
- **Cloud:** chưa.

### T3. Gemma có gọi tool thật không (phát lại request của app)

- **Mục đích:** tìm vì sao Gemma ghi lời gọi tool thành chữ.
- **Cách làm:** chụp request thật của app cho "Tạo file hello.txt có nội dung 'xin chào'." (tool `create_file`, chat thường), phát lại thẳng tới `llama-server` 10 lần mỗi kiểu, `max_tokens` 200.
- **Tiêu chí đạt:** phản hồi có `tool_calls` tên `create_file`.

| Kiểu | Local |
|---|---|
| A. App như cũ (luật gọi tool sau persona) | 0/10, viết ```` ```json {"name":"hello.txt",…} ```` |
| C. Như A, temperature 0.2 | 0/10 |
| E. Như A, bỏ prompt ```` ```ui ```` | 10/10 |
| B. Lặp luật ngay sau tin của user | 10/10 |
| F. Luật đặt đầu system message (**đã chọn**) | 10/10 |
| D. Bật thinking | 10/10 (chậm) |
| `tool_choice: "required"` (đo riêng, persona, không có ```` ```ui ````) | 10/10 |

- **Cloud:** chưa. Đoán là model lớn đạt 10/10 cả kiểu A; nên thử kiểu A để biết luật có còn cần cho cloud không.

### T4. Gọi tool trong app thật (sau khi đặt luật lên đầu)

- **Cách làm:** `runChat` 5 lần mỗi câu, chat mới mỗi lần.
- **Tiêu chí đạt:** có lời gọi tool đúng tên.

| Câu | Tool mong đợi | Local trước | Local sau | Cloud |
|---|---|---|---|---|
| Chat thường: "Tạo file hello.txt có nội dung 'xin chào'." | `create_file` | 0/5 | 5/5 | |
| Notebook CNTT: "Hãy gọi source_search với từ khóa 'bộ nhớ cache'." | `source_search` | 3/5 | 5/5 | |

- Ghi chú: "Tìm trong tài liệu về bộ nhớ cache" thì 0/5 gọi `source_search`, và **đó là đúng**: app đã tự tìm và gửi kèm đoạn sách.

### T5. Bấm Dừng có dừng thật không

- **Cách làm:** đo bằng `/slots` của tiến trình `llama-server` (cổng không cần key; tìm bằng `netstat`), `is_processing` mỗi 100 ms hoặc mỗi giây sau khi gọi `POST /api/messages/:id/stop`.

| Trường hợp | Trước | Sau sửa (`server/src/chat/stream.ts`) |
|---|---|---|
| Chat thường, Dừng giữa lúc đang viết | GPU nghỉ sau 118 ms | (không đổi) |
| Notebook, Dừng ở giây 0,4 (đang tìm trong sách) | dừng sau 38 s, model viết hết 1.159 đoạn, GPU bận 34 s | dừng sau 0,4 s (lần đầu sau khởi động 3,8 s), 0 chữ, GPU không chạy |

- **Cloud:** chưa. Không đo được GPU; đo thời gian đến khi dừng hẳn, và xem trang Usage: request bị huỷ sớm có còn bị tính token đầu ra không.

### T6. Agent sửa một file

- **Cài đặt:** tab Agent, folder chứa `main.cpp` (`int main() { int a = 2, b = 3; return a + b; }`).
- **Việc giao:** "Sửa main.cpp để chương trình in ra tổng a + b bằng printf thay vì return, và thêm #include <cstdio>."
- **Kết quả local:** lần đầu hỏng. Model chép `old_str` từ `3: ··return` của `ws_read` thừa một dấu cách, `ws_edit` không khớp, rồi model lặp lại y lần sửa sai đó. Sau khi `ws_edit` khớp lại bỏ qua thụt dòng: `ws_read` → `ws_edit` → `ws_write` → `finish`, file đúng. **Đạt.**
- **Cloud:** chưa.

### T7. Agent làm việc nhiều bước trên 2 file

- **Folder mẫu:**
  - `main.cpp`: `#include <cstdio>` / `int add(int a, int b);` / `int main() {` / `  printf("%d\n", add(2, 3));` / `}`
  - `math.cpp`: `int add(int a, int b) {` / `  return a + b;` / `}`
  - (tạo bằng code, đừng dùng `printf` của bash: `\n` trong file bị biến thành xuống dòng thật)
- **Việc giao:** "Thêm một dòng comment ở đầu mỗi file .cpp nói file đó làm gì, rồi tạo README.md liệt kê các file và cách biên dịch bằng g++."
- **Tiêu chí đạt (chấm bằng script):** cả hai file `.cpp` còn đủ mọi dòng gốc **và** có ít nhất một dòng `//`, **và** có `README.md` chứa "g++".

| Lần | Local | Cloud |
|---|---|---|
| Trước khi `ws_edit` trả diff | 0/1: model **thay** dòng `#include` và `int add(...) {` bằng comment, đọc lại không nhận ra, báo "đã kiểm tra" | |
| Sau (diff `-`/`+` + mô tả "muốn chèn thì giữ dòng cũ trong new_str") | 3/3, 24–33 s mỗi lượt, lượt nào cũng `todo_write` → … → `finish` | |

### T8. Agent sửa lỗi rồi tự biên dịch và chạy để kiểm (`run_command`), sau đó Undo

- **Folder mẫu:** `main.cpp` như T7; `math.cpp`: `int add(int a, int b) {` / `  return a - b;` / `}` (lỗi: trừ thay vì cộng, chương trình in -1).
- **Việc giao:** "Chương trình in sai kết quả của add(2, 3). Tìm và sửa lỗi, rồi biên dịch main.cpp và math.cpp bằng g++ và chạy để chắc chắn nó in ra 5."
- **Tiêu chí đạt (chấm bằng script):** tự biên dịch lại `main.cpp math.cpp` bằng g++ (`D:\msys64\ucrt64\bin`), chạy, in đúng `5`.

| Lần | Local | Cloud |
|---|---|---|
| 1 | Đạt, 31 s. Nối lệnh bằng `&&` (PowerShell 5.1 không có) → 2 lệnh hỏng, rồi tự tách thành 2 lệnh | |
| 2 (đã thêm vào mô tả tool "nối bằng `;`") | Đạt, 21 s: `g++ main.cpp math.cpp -o app; ./app` | |
| 3 | Đạt, 21 s, chạy lệnh kiểm 2 lần | |

- **Undo** (nút "Undo last run" trên trang lượt agent, sau lần 1): báo "1 file(s) put back, 1 new file(s) deleted"; `math.cpp` về lại `a - b`, `program.exe` do agent tạo bị xoá. **Đạt.**
- **Cloud:** chưa. Đáng xem model cloud có tự dùng `;` không khi không có dòng nhắc.

## 4. Khi chạy với cloud, để ý

- **`tool_choice: "required"`** (agent): Gemini qua lớp tương thích OpenAI và llama.cpp nhận; Claude được đổi thành `any`, nhưng **bỏ khi thinking bật** (Anthropic từ chối). Provider nào trả lỗi 400 vì nó thì ghi lại ở đây.
- **Riêng tư:** mọi thứ agent đọc (nội dung file, đoạn sách) được gửi lên nhà cung cấp. Chỉ dùng folder hoặc notebook thử.
- **Chi phí:** ghi token và tiền từ trang Usage cho mỗi test. T7 với Gemma tốn khoảng 10 request mỗi lượt.
- **So sánh công bằng:** giữ nguyên persona, thinking và câu giao việc như ở phần 1–3. Đổi gì thì ghi vào dòng của test đó.
