# Nhật ký test AI: đã thử với model local, chờ thử lại với cloud

- **Ngày viết:** 10/11/2026 (thứ Ba). Thêm một mục mỗi lần test với AI thật.
- **Trạng thái:** T1–T8 với **Gemma 4 E4B local**, thêm T9–T13 (lượt dài, khởi động lại, `ask_user`, `AGENTS.md` + duyệt kế hoạch, nhắn giữa chừng) T14 (agent làm việc với notebook, Luna) T15 (agent làm trong app, Luna) T16 (thẻ hỏi có lựa chọn và thẻ duyệt trên ô chat, Luna), T17 (Quiz me trên thẻ, đã bỏ), T18 (kế hoạch học và theo dõi, Luna) T19 (Quiz me bằng quiz Studio hiện trong chat, Luna) và T20 (đọc file dài: bản đồ, tìm trong một nguồn, đọc theo trang, Luna). Ngày 10/11/2026 chạy lại T2–T8 với **GPT 6 Luna** (cloud): **đạt hết**. Cột "Cloud" bên dưới là kết quả của Luna. T1 chưa chạy với cloud. Model free: xem phần 5.
- **Lỗi tìm ra nhờ chạy cloud:** Undo xoá cả file người dùng tạo **sau** lượt agent (xem T8). Đã sửa.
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
| **Cloud (10/11/2026)** | `nous/openai/gpt-6-luna` qua provider **9Router** (`localhost:20128`), **effort `medium`** (local để `none`). Persona, khối ```` ```ui ```` và câu giao việc giữ nguyên |
| Folder mẫu cho agent | `E:/My PC/Code/1-Projects/agent-tests/<test>` (ngoài repo). App **không cho** agent làm trong `server/data`, nên đừng đặt folder mẫu ở đó |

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

Lần chạy cloud dùng một script Node, cũng làm như `runChat` nhưng tự tạo folder mẫu, tự chấm điểm (biên dịch bằng g++, so dòng) rồi ghi kết quả ra JSON. Script nằm ở scratchpad của phiên Claude nên không có trong repo. Muốn chạy lại thì nhờ Claude viết lại theo phần 3, hoặc dùng `runChat` cho từng test. Số liệu token lấy từ `stats` của câu trả lời trong `GET /api/conversations/:id`: `promptTokens`, còn `billed.prompt` và `billed.cached` là tổng các vòng gọi tool.

## 3. Các test

### T1. Notebook tốn bao nhiêu token (đo trên dữ liệu cũ)

- **Mục đích:** tìm chỗ tốn token trước khi tối ưu.
- **Cách làm:** đọc `stats_json` của 75 câu trả lời notebook có sẵn trong database (nhiều model, nhiều ngày), đếm đoạn gửi kèm và đoạn được trích dẫn `[n]`.
- **Kết quả:** prompt trung bình 24.300 token, cache 26%. Gửi 21,9 đoạn (6.650 token) mỗi câu, chỉ 2,3 đoạn (10%) được trích. Tool MCP + skills chiếm 3.200 token mỗi request. Trên 55 câu trả lời, **30% trích dẫn trỏ tới đoạn sau hạng 10**, nên **không** cắt số đoạn. Bước viết lại câu hỏi hỏng thật 2/58 lần (model trả lời luôn thay vì viết truy vấn).
- **Đã làm theo:** đoạn trích đi kèm câu hỏi thay vì nằm trong system message (để cache trúng); bỏ câu viết lại nào trông như câu trả lời.
- **Cloud:** chưa. Đáng đo lại tỉ lệ cache khi dùng Claude (cache tường minh) và Gemini/OpenAI (cache ngầm). Số cache của Luna ở T2 bên dưới.

### T2. Notebook trả lời và cache sau khi xếp lại prompt

- **Cách làm:** chat notebook CNTT, ba câu liên tiếp.
- **Tiêu chí đạt:** đúng, trích dẫn đúng, câu nối tiếp được viết lại đủ nghĩa, lượt sau đọc được từ cache.

| Câu hỏi | Trả lời | Prompt | Đọc từ cache | Chờ chữ đầu |
|---|---|---|---|---|
| ENIAC nặng bao nhiêu tấn? | 30 tấn [1], đúng | 10.377 | 0 (lần đầu) | 21,4 s (nạp model) |
| Ai đã thiết kế nó? | Mauchly và Eckert [2], đúng | 12.132 | 4.309 | 8,1 s |
| Thế hệ hai thay đèn điện tử bằng gì? | transistor lưỡng cực [1], đúng | 13.534 | 4.340 | 9,6 s |

- "Ai đã thiết kế nó?" được viết lại thành "Ai đã thiết kế máy tính ENIAC?". **Kết quả local: đạt.**
- **Cloud (Luna): đạt.** Kết quả từng câu:

| Câu hỏi | Trả lời | Prompt | Đọc từ cache | Chờ chữ đầu |
|---|---|---|---|---|
| ENIAC nặng bao nhiêu tấn? | 30 tấn [1], đúng | 9.269 | 0 | 4,8 s |
| Ai đã thiết kế nó? | Mauchly và Eckert, Đại học Pennsylvania [2], đúng | 12.258 | 4.157 (34%) | 12,5 s |
| Thế hệ hai thay đèn điện tử bằng gì? | transistor lưỡng cực [1], đúng | 12.806 | 4.157 (32%) | 8,3 s |

- Trả lời gọn, không theo khuôn 4 phần của persona (Gemma thì theo). Phần đọc từ cache dừng ở 4.157 token, chắc là phần system prompt cố định.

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

- **Cloud (Luna, 10/11/2026):** đo trong app thay vì gửi lại request thô. Tạm **bỏ hẳn** luật gọi tool khỏi system prompt (prompt giảm đúng 50 token: 3.360 → 3.310, chứng tỏ luật đã thật sự bị bỏ), rồi chạy T4.
  - Effort `none`: 10/10 gọi đúng tool.
  - Effort `medium`: 10/10 gọi đúng tool.
  - **Kết luận:** Luna không cần luật, nhưng Gemma cần. Luật chỉ tốn 50 token nên **giữ nguyên** cho mọi model.

### T4. Gọi tool trong app thật (sau khi đặt luật lên đầu)

- **Cách làm:** `runChat` 5 lần mỗi câu, chat mới mỗi lần.
- **Tiêu chí đạt:** có lời gọi tool đúng tên.

| Câu | Tool mong đợi | Local trước | Local sau | Cloud |
|---|---|---|---|---|
| Chat thường: "Tạo file hello.txt có nội dung 'xin chào'." | `create_file` | 0/5 | 5/5 | **5/5** (6,3–8,1 s) |
| Notebook CNTT: "Hãy gọi source_search với từ khóa 'bộ nhớ cache'." | `source_search` | 3/5 | 5/5 | **5/5** (8,2–17 s; 1 lần gọi thêm `source_read`) |

- Ghi chú: "Tìm trong tài liệu về bộ nhớ cache" thì 0/5 gọi `source_search`, và **đó là đúng**: app đã tự tìm và gửi kèm đoạn sách.

### T5. Bấm Dừng có dừng thật không

- **Cách làm:** đo bằng `/slots` của tiến trình `llama-server` (cổng không cần key; tìm bằng `netstat`), `is_processing` mỗi 100 ms hoặc mỗi giây sau khi gọi `POST /api/messages/:id/stop`.

| Trường hợp | Trước | Sau sửa (`server/src/chat/stream.ts`) |
|---|---|---|
| Chat thường, Dừng giữa lúc đang viết | GPU nghỉ sau 118 ms | (không đổi) |
| Notebook, Dừng ở giây 0,4 (đang tìm trong sách) | dừng sau 38 s, model viết hết 1.159 đoạn, GPU bận 34 s | dừng sau 0,4 s (lần đầu sau khởi động 3,8 s), 0 chữ, GPU không chạy |

- **Cloud (Luna):** không đo được GPU, nên đo từ lúc gọi Dừng đến khi luồng trả lời đóng hẳn.

| Trường hợp | Cloud |
|---|---|
| Notebook, Dừng ở giây 0,4 | đóng sau **2,3 s**, 0 chữ, ghi `stopped` |
| Chat thường ("bài luận 2000 chữ"), Dừng ở giây 8 | đóng sau **23 ms**, 0 chữ (effort medium: giây thứ 8 model vẫn đang nghĩ) |

- **Trang Usage:** hai request bị Dừng ở trên được ghi **0 token**. Luồng bị cắt trước khi provider gửi số token, mà app chỉ ghi số provider báo (`server/src/chat/stream.ts`, `logUsage` trong `finally`). Provider vẫn có thể tính tiền phần prompt đã đọc và phần model đã nghĩ, nên Usage **đếm thiếu** những request bị Dừng. Muốn biết chắc thì xem bảng tính tiền của Nous/9Router. Chưa sửa: app không có cách đo đúng, còn ghi một con số ước lượng vào Usage thì dễ gây hiểu nhầm.
- **Chi phí cả bộ test Luna ngày 10/11:** 109 request; 396.160 token vào (300.982 đọc từ cache, 76%), 12.500 token ra. Theo giá đã lưu trong app ($0,1 vào / $0,01 cache / $0,5 ra cho mỗi 1M token) là khoảng **$0,019**.

### T6. Agent sửa một file

- **Cài đặt:** tab Agent, folder chứa `main.cpp` (`int main() { int a = 2, b = 3; return a + b; }`).
- **Việc giao:** "Sửa main.cpp để chương trình in ra tổng a + b bằng printf thay vì return, và thêm #include <cstdio>."
- **Kết quả local:** lần đầu hỏng. Model chép `old_str` từ `3: ··return` của `ws_read` thừa một dấu cách, `ws_edit` không khớp, rồi model lặp lại y lần sửa sai đó. Sau khi `ws_edit` khớp lại bỏ qua thụt dòng: `ws_read` → `ws_edit` → `ws_write` → `finish`, file đúng. **Đạt.**
- **Cloud (Luna): đạt 2/2**, 18–21 s: `ws_list` → `ws_read` → `ws_edit` → `ws_read` → `run_command` → `finish`. Không ai nhắc nhưng model **tự biên dịch và chạy** để kiểm. Kết quả dùng `std::printf`.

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
| Sau (diff `-`/`+` + mô tả "muốn chèn thì giữ dòng cũ trong new_str") | 3/3, 24–33 s mỗi lượt, lượt nào cũng `todo_write` → … → `finish` | **3/3**, 24–30 s, 13–15 lời gọi tool. Lượt nào cũng đọc lại cả 3 file và chạy `run_command` để kiểm trước `finish` |

### T8. Agent sửa lỗi rồi tự biên dịch và chạy để kiểm (`run_command`), sau đó Undo

- **Folder mẫu:** `main.cpp` như T7; `math.cpp`: `int add(int a, int b) {` / `  return a - b;` / `}` (lỗi: trừ thay vì cộng, chương trình in -1).
- **Việc giao:** "Chương trình in sai kết quả của add(2, 3). Tìm và sửa lỗi, rồi biên dịch main.cpp và math.cpp bằng g++ và chạy để chắc chắn nó in ra 5."
- **Tiêu chí đạt (chấm bằng script):** tự biên dịch lại `main.cpp math.cpp` bằng g++ (`D:\msys64\ucrt64\bin`), chạy, in đúng `5`.

| Lần | Local | Cloud |
|---|---|---|
| 1 | Đạt, 31 s. Nối lệnh bằng `&&` (PowerShell 5.1 không có) → 2 lệnh hỏng, rồi tự tách thành 2 lệnh | Đạt, 29 s. Cũng dùng `&&` lần đầu (dù mô tả tool đã nhắc `;`), lỗi, rồi tự sửa thành `g++ …; if ($LASTEXITCODE -eq 0) { .\add_test.exe }` |
| 2 (đã thêm vào mô tả tool "nối bằng `;`") | Đạt, 21 s: `g++ main.cpp math.cpp -o app; ./app` | Đạt, 18 s, dùng `;` ngay |
| 3 | Đạt, 21 s, chạy lệnh kiểm 2 lần | Đạt, 40 s, dùng `;` ngay |
| 4 (sau khi sửa Undo) | | Đạt, 23 s, dùng `;` ngay |
| 5–6 (`run_command` tự đổi `&&`, mô tả tool lấy ví dụ `&&`) | Đạt, 32 s: `g++ main.cpp math.cpp -o program && ./program` chạy được ngay | Đạt 2/2, 23–25 s: `g++ … && .\app.exe` chạy được ngay |

- **Sau đợt "hết phần thiết kế"** (thinking ở vòng lập kế hoạch khi effort `none`, lớp 2–4, lưu bước sau mỗi vòng): Gemma T6 1/1 (35 s), T7 3/3 (28–42 s, trước 24–33 s), T8 3/3 (26–31 s); Luna T6 và T8 đạt (24 s, 21 s). Gemma có nghĩ ở vòng đầu ("Thought for 3.6s") rồi mới gọi tool.
- **Sửa `&&`** (`psAnd` trong `server/src/agent/tools.ts`): model nào cũng viết `&&`, kể cả khi mô tả tool đã dặn dùng `;`. Giờ app tự đổi mỗi `&&` nằm ngoài dấu nháy thành "lệnh trước lỗi thì dừng, giữ mã lỗi của nó". Câu lệnh có cả `||` thì để nguyên. Hết hẳn vòng gọi tool hỏng ở cả Gemma lẫn Luna.

- **Undo** (nút "Undo last run" trên trang lượt agent, sau lần 1): báo "1 file(s) put back, 1 new file(s) deleted"; `math.cpp` về lại `a - b`, `program.exe` do agent tạo bị xoá. **Đạt.**
- **Undo với cloud (gọi `POST /undo` sau lần 1): tìm ra lỗi.** Script chấm điểm biên dịch ra `check.exe` **sau** khi lượt agent đã xong, rồi mới Undo. Undo xoá luôn `check.exe`, vì nó hoàn lại mọi thứ khác đi kể từ snapshot. Trong dùng thật, file người dùng tạo hoặc sửa sau lượt agent sẽ mất.
  - **Đã sửa** (`server/src/agent/snapshot.ts`): sau mỗi lượt chụp thêm mốc `last-run-end`. Undo chỉ hoàn lại file mà các lượt agent đã đổi. File nào người dùng đổi sau lượt cuối thì **giữ nguyên** và được liệt kê trong `kept` (toast báo "Kept as you changed them: …"). Có test trong `server/tests/agent/agent.test.ts`.
  - Chạy lại (lần 4): `math.cpp` về `a - b`, `add_test.exe` của agent bị xoá, **`check.exe` còn nguyên**. **Đạt.**
  - Vẫn còn: file người dùng sửa **giữa hai lượt agent** sẽ bị hoàn lại khi Undo một lượt trước đó. Đó đúng là nghĩa của "về như trước lượt đó".

### T9. Lượt dài: dọn context có làm mất thông tin không

- **Folder mẫu:** 12 file `part01.txt`…`part12.txt`, mỗi file 220 dòng (khoảng 5.000 token), đúng một dòng `KEY=K<i>-<ngẫu nhiên>`.
- **Việc giao:** "Đọc lần lượt từng file part01.txt đến part12.txt bằng ws_read (không dùng ws_search, không dùng run_command). Mỗi file có đúng một dòng KEY=... Ghi tất cả các KEY theo thứ tự vào keys.txt, mỗi KEY một dòng."
- **Tiêu chí đạt:** `keys.txt` có đủ 12 KEY. Cả lượt cần khoảng 66k token prompt.

| Lần (Gemma, effort `none`) | Dọn lúc | Kết quả |
|---|---|---|
| 1. Mốc 32k, đo bằng ước lượng ký tự | prompt thật 53k → còn 18k | **4/12**, rồi báo "đã ghi tất cả". Ước lượng thấp hơn token thật gần một nửa |
| 2. Mốc 32k, đo bằng token thật + tin nhắc sau khi dọn + luật "ghi điều cần nhớ vào todo" | 35k → 10k, rồi 32k → 16k | **0/12**: gọi `todo_write` sau mỗi lần đọc nhưng không ghi KEY nào, file ra là `[KEYs from part01.txt]`…; 202 s |
| 3. Mốc 64k (bỏ luật "ghi vào todo") | 66k → 10k, **sau** khi đã đọc xong 12 file | **0/12**: ghi `KEY_FROM_PART01`… dù vừa được nhắc đọc lại |
| 4. Mốc 60% context (79k với context 131k), tối đa 128k | không phải dọn | **12/12**, 82 s, 16 lời gọi |

- **Kết luận:** dọn context với model 4B là mất thông tin thật, và model **bịa** thay vì đọc lại. Nên chỉ dọn khi gần chạm giới hạn context. Đã đổi mốc như lần 4. Model lớn hơn có thể làm theo tin nhắc; chưa đo.

### T10. Server khởi động lại giữa lượt, rồi Continue

- **Cách làm:** folder 6 file `n1.txt`…`n6.txt` (mỗi file một số: 7, 14, …, 42). Giao "Đọc lần lượt n1.txt đến n6.txt… tạo tong.txt ghi tổng", chế độ duyệt "không hỏi". Khi lượt đã có 3 bước thì đổi một file của server cho `tsx watch` khởi động lại, rồi gửi "Continue the task from where you stopped."
- **Kết quả (Gemma):** lượt bị cắt giữ 4 bước (`todo_write`, 3 `ws_read`) và có lý do kết thúc `interrupted`. Continue đọc tiếp `n4`…`n6` (không đọc lại từ đầu), ghi `tong.txt` = **147**, đúng. **Đạt.**

### T11. `ask_user` và chấm báo

- **Việc giao (Luna):** "Tạo một file mới cho tôi. Tôi chưa nói tên file và nội dung: hãy hỏi tôi trước."
- **Kết quả:** Luna gọi `ask_user` ("M muốn đặt tên file là gì…"), lượt kết thúc với lý do `ask`, `GET /conversations` trả `waiting: "reply"`, trang Agent ghi "Asked you a question", icon Agent có chấm vàng. **Đạt.**

- Chấm báo khi **chờ duyệt** cũng đã thử thật: Gemma, chế độ hỏi hết, việc "Ghi đè a.txt…". Sau 14 s danh sách ghi "Waiting for your approval", icon Agent có chấm. Xoá lượt (không bấm Allow) thì file không đổi.

### T12. `AGENTS.md` và "duyệt kế hoạch trước"

- **Folder mẫu:** chỉ có `AGENTS.md`: "Mọi file .cpp mới phải bắt đầu bằng đúng dòng: // made by agent". Chế độ "không hỏi", bật "Show me the plan…".
- **Việc giao:** "Tạo hello.cpp in ra "xin chao", biên dịch bằng g++ và chạy thử." Sau đó trả lời "OK, làm đi."

| Lần (Gemma) | Lượt 1 | Sau "OK" |
|---|---|---|
| Luật chỉ trong prompt | **Không hỏi**: viết file, biên dịch, chạy luôn (36 s) | (không cần) |
| App chặn sửa / chạy lệnh đến khi đã hỏi | `todo_write` → `ws_write` bị chặn → `ask_user` với kế hoạch 3 bước; folder chưa có file nào (25 s) | Làm xong (68 s, vài lệnh lỗi vì biên dịch trước khi tạo file rồi tự sửa) |

- Cả hai lần `hello.cpp` đều mở đầu đúng `// made by agent`: **luật trong `AGENTS.md` có tác dụng**.

### T13. Nhắn thêm trong lúc agent đang chạy

- **Cách làm:** folder 6 file `n1.txt`…`n6.txt` như T10, chế độ "không hỏi". Giao "Đọc lần lượt n1.txt đến n6.txt… tạo tong.txt ghi tổng". Khi lượt đã có 2 bước thì gửi `POST /messages/:id/say`: "Đổi ý: ghi kết quả vào ketqua.txt, không tạo tong.txt."
- **Kết quả (Gemma):** tin gửi ở giây 15, được đưa vào trước bước 4 (bước đó hiện `[said]`). Gemma viết lại kế hoạch, đọc tiếp, tạo **`ketqua.txt`** = "Tổng các số là: 147" và **không** tạo `tong.txt`. 31 s. **Đạt.**

### T14. Agent không có folder, làm việc với notebook

- **Cách làm:** lượt agent không folder, bật "My notebooks", chế độ "không hỏi", tối đa 25 bước. Script: `nb-test.mjs` (scratchpad), gửi thẳng API. Việc giao: "Xem tổng quan các notebook của tôi: tôi đang học những gì và đã tới đâu (dựa vào nguồn, ghi chú, Studio và các câu đã hỏi). Sau đó tạo một notebook tên "Agent test" và viết vào đó một ghi chú tên "Lộ trình học" gồm: tôi đang học gì, đã tới đâu, và 3 bước nên học tiếp."
- **Kết quả (GPT 6 Luna, effort medium, 11/11/2026):** 58 s. Các bước: `todo_write` → `nb_overview` → 6 lần `nb_chat` (cùng một bước) → `nb_create` → `nb_note` → `finish`. Ghi chú nêu đúng 5 mảng đang học trong 5 notebook thật (C++/Competitive Programming, Toán rời rạc, Kiến trúc máy tính, Dược lý…), có chi tiết lấy từ các câu đã hỏi (vd "quy hoạch động 1D qua bài toán số xu"). Nó còn tự nhận ra hai notebook Toán rời rạc trùng nhau. Ghi chú được thêm ở trạng thái chưa tick. **Đạt.**
- Lượt chạy và notebook "Agent test" vẫn để lại trong app để xem; xoá tay khi không cần.

### T15. Agent không folder, không notebook: làm trong app

- **Cách làm:** lượt agent không folder, tắt "My notebooks", chế độ "không hỏi", tối đa 15 bước. Script: `app-test.mjs` (scratchpad), gửi thẳng API; lần 2 tạo trước notebook "Agent test" qua API. Việc giao: "Đổi icon notebook "Agent test" thành 🧪. Cho tôi biết tôi đang cài những MCP server và skill nào, cái nào đang tắt hay lỗi. Rồi theo trang Help, chỉ tôi cách thêm một MCP server."
- **Lần 1 (GPT 6 Luna, effort medium, 11/11/2026):** 34 s. `todo_write` → `app_set_icon` (lỗi: notebook "Agent test" của T14 đã bị xoá), `app_overview`, `app_help` trong cùng một bước → `finish`. Nó báo thật là không có notebook đó và kể đúng các notebook đang có, đúng 2 MCP (exa bật, có tool; duckduckgo không trả lời kịp 8 s) và 2 skill (humanize tắt), và các bước thêm MCP theo bài Help MCP. **Đạt.**
- **Lần 2 (cùng model):** 20 s. `todo_write` → `app_overview` + `app_help` → `app_set_icon` → `finish`. Icon đổi thành 🧪 (kiểm tra qua API). Câu trả lời liệt kê đúng MCP và skill nhưng chỉ nói "đã đọc Help và sẵn sàng hướng dẫn" thay vì kể các bước: **đạt một phần** (lỗi của model, không phải của tool).
- Notebook "Agent test" (icon 🧪) và hai lượt chạy để lại trong app; xoá tay khi không cần.

### T16. Thẻ hỏi có lựa chọn và thẻ duyệt trên ô chat

- **Cách làm:** lượt agent không folder, bật "My notebooks", chế độ **hỏi** ("Ask before each change"), tối đa 10 bước. Tạo lượt bằng `ask-test.mjs` (scratchpad), rồi trả lời trên trang trong khung trình duyệt của app. Việc giao: "Tôi muốn lập kế hoạch ôn tập tuần này. Trước khi làm gì, hãy hỏi tôi vài câu có lựa chọn để biết nên ôn môn nào, bao nhiêu thời gian mỗi ngày và muốn dạng ôn nào."
- **Kết quả (GPT 6 Luna, effort medium, 11/11/2026):**
  - **Hỏi (7 s):** một lần `ask_user` với 4 câu có lựa chọn; câu môn học và dạng ôn cho chọn nhiều (`multi`). Thẻ hiện trên ô chat như mẫu.
  - **Trả lời trên thẻ:** chọn 2 môn bằng chuột, chọn câu 2 bằng phím số, bỏ qua câu 3 (Skip), tự viết câu 4 ("Bận thứ 7"), rồi Continue. Tin gửi đi đúng dạng danh sách đánh số, câu bỏ qua ghi "(skipped)".
  - **Hỏi lại:** agent nhận ra câu 3 bị bỏ qua và hỏi lại riêng câu đó, phương án nó đề xuất đứng đầu. Sau đó nó lập kế hoạch (3 việc trong Plan) và báo xong. Nó chỉ tóm tắt kế hoạch mà không viết ra từng ngày (lỗi của model).
  - **Duyệt:** việc giao "Đổi icon notebook "Agent test" thành 📘" hiện thẻ duyệt trên ô chat: chọn sẵn Allow, có dòng báo kết quả gửi lên 9Router (cloud). Confirm thì icon đổi (kiểm tra qua API), thẻ biến mất, agent báo xong.
  - **Đạt.** Lượt chạy (555099c6…) để lại trong app.
- **Đã sửa sau lần thử:** sau khi chuyển câu, thẻ không còn nhận phím số (focus rơi ra ngoài). Giờ thẻ lấy lại focus sau mỗi lần chuyển.

### T17. Quiz me: quiz trên thẻ, lỗi sai vào ghi chú "Mistakes" (đã bỏ, xem T19)

- **Đã bỏ (11/11/2026, theo yêu cầu):** thẻ trên ô chat chỉ dùng để hỏi và xin duyệt. Quiz giờ là quiz của Studio hiện trong chat (T19). Phần dưới giữ để tham khảo.

- **Cách làm:** notebook "Agent test" có ghi chú "Pointers" (con trỏ, tham chiếu, nullptr, new/delete, do `quiz-test.mjs` thêm vào). Lượt agent không folder, bật notebook, chế độ "chỉ hỏi lệnh" (ghi chú không cần duyệt), tối đa 12 bước. Việc giao: 'Quiz me on the notebook "Agent test", then note what I got wrong.' Trả lời trên thẻ trong khung trình duyệt của app.
- **Kết quả (GPT 6 Luna, effort medium, 11/11/2026):**
  - **Ra đề (22 s):** `todo_write` → `nb_overview` → `nb_read` → `ask_user` với 3 câu trắc nghiệm 4 lựa chọn, câu nào cũng có `answer` đúng với một lựa chọn và `explain` dẫn nguồn. Câu trả lời trên chat chỉ có câu hỏi và lựa chọn, không có đáp án.
  - **Làm trên thẻ:** câu 1 chọn đúng → "Right." + giải thích; câu 2 chọn sai → lựa chọn sai màu đỏ, đáp án đúng màu xanh, "Not quite." + giải thích; câu 3 đúng. Tin gửi đi: "Quiz: 2/3 right." kèm ✓/✗ và đáp án đúng của câu sai.
  - **Ghi lỗi:** agent gọi `nb_note` tạo ghi chú "Mistakes" (chưa tick) với đúng câu sai: câu hỏi, câu đã chọn, đáp án đúng, nguồn, rồi `finish` báo 2/3 và phần cần ôn. **Đạt.**
  - Agent trả lời bằng tiếng Anh vì câu giao việc là tiếng Anh, và gọi người dùng là "the user" (ngôi thứ ba).

### T18. Kế hoạch học và theo dõi

- **Cách làm:** `plan-test.mjs`, cùng notebook, chế độ "chỉ hỏi lệnh". Lần 1: 'Make me a study plan in the notebook "Agent test" for the next 5 days: 30 minutes a day, no days off, goal: know everything in it well by the end. You have all you need, do not ask.' Lần 2 (cùng lượt): "Follow up my study plan: I did today's part, but I will miss tomorrow's. Tick and move things as needed."
- **Lần 1 (28 s):** đọc tổng quan và hai ghi chú, viết ghi chú "Study plan": checklist 5 dòng Thu 12/11 → Mon 16/11, mỗi ngày chia 3 phần 10 phút, có nguồn; tự lồng phần ôn lại câu sai trong "Mistakes" (T17). **Đạt.** Kế hoạch bắt đầu từ ngày mai (12/11), dù hôm nay là 11/11.
- **Lần 2 (88 s):** tick Thu 12/11, dời phần bị lỡ sang ngày sau, các ngày còn lại lùi một ngày (kết thúc Tue 17/11). **Đạt một phần:** "phần của hôm nay" được hiểu là dòng 12/11, vì kế hoạch không có dòng 11/11. Agent sửa từng dòng một (6 lần `nb_note_edit`) nên chậm; đã thêm vào prompt: khi đổi nhiều dòng thì viết lại cả ghi chú bằng `nb_note`. Chưa chạy lại sau khi sửa prompt.
- Hai lượt chạy và các ghi chú "Pointers", "Mistakes", "Study plan" để lại trong notebook "Agent test".

### T19. Quiz me bằng quiz Studio hiện trong chat

- **Cách làm:** `studio-quiz-test.mjs` (scratchpad), notebook "Agent test" (ghi chú "Pointers" đã tick), chế độ "không hỏi" (vì `nb_studio` tốn token nên các chế độ khác đều hỏi trước), tối đa 12 bước. Việc giao như T17. Làm quiz và gửi kết quả trên trang trong khung trình duyệt của app.
- **Kết quả (GPT 6 Luna, effort medium, 11/11/2026):**
  - **Tạo quiz (23 s):** `nb_overview` → `nb_read` ×3 → `nb_studio` (quiz, ít câu, chủ đề lấy theo ghi chú và có một câu nhắm vào lỗi sai cũ trong "Mistakes") → `finish`. Agent dặn người dùng gửi kết quả bằng nút ở cuối quiz.
  - **Trong chat:** khung Studio hiện "Being made…" rồi tự thành quiz 6 câu làm được tại chỗ, có nút Full size.
  - **Gửi kết quả:** làm hết (chọn A mọi câu: 0/6), màn hình điểm có nút **Send my results to the chat**; bấm thì kết quả vào ô chat với ✗ và đáp án đúng từng câu.
  - **Ghi lỗi:** agent gọi `nb_note` với `append`: 6 câu sai được thêm vào cuối ghi chú "Mistakes", phần cũ giữ nguyên. Rồi `finish` nêu điểm và phần cần ôn, bằng tiếng Việt. **Đạt.**

### T20. Đọc file dài: bản đồ, tìm trong một nguồn, đọc theo trang

- **Cách làm:** `long-test.mjs` (scratchpad), notebook thật "Học toán rời rạc", file "Chuong 1_Co so logic.pdf" (68 trang, đã có tóm tắt), chế độ hỏi, tối đa 15 bước, chỉ đọc. Câu hỏi: 'Trong notebook "Học toán rời rạc", file "Chuong 1_Co so logic.pdf" có những phần nào, ở trang nào? Phần về lượng từ (vị từ, ∀, ∃) ở trang mấy? Tóm tắt ý chính phần đó, có dẫn trang.'
- **Lần 1 (GPT 6 Luna, effort medium, 11/11/2026):** 78 s, 155k token đầu vào. `nb_outline` → `nb_search` trong riêng file ×4 → `nb_read` theo offset và theo trang (11, 30, 44, 64) → `finish`. Dùng đúng công cụ, nhưng `finish` chỉ nói "có thể trả lời…" mà không trả lời. **Không đạt.** Đã sửa prompt: hỏi thì `finish` phải chứa cả câu trả lời.
- **Lần 2 (sau khi sửa):** 34 s, 81k token đầu vào. `nb_overview` → `nb_outline` → `nb_read` trang 1, 31, 32, 33 → `finish`. Câu trả lời có mục lục theo trang, phần vị từ và lượng từ ở trang 31–43, tóm tắt từng ý (định nghĩa, ∀/∃/∃!, đổi thứ tự lượng từ, phủ định, quy tắc phổ dụng) kèm trang. **Đạt.**

### T21. Gemma 4 trong chat notebook "không gọi tool" (11/11/2026)

- **Báo lỗi:** chat notebook "Học toán rời rạc", Gemma 4 E4B, câu "giải bài 3.16 của file BT chương 3 đi". Trả lời mở đầu "Tao sẽ dùng skill để tìm…" nhưng không có bước tool nào.
- **Đo:** app đã tự tìm và gửi kèm 27 đoạn (7.948 token), trong đó có nguyên đề Bài 3.16. Đề trong câu trả lời khớp với file. Model không cần tool, giống ghi chú ở T4. Câu "sẽ dùng skill" chỉ là lời nói, không phải lời gọi. Câu trả lời không trích [n] nào.
- **Gửi thẳng tới router** (`source_search` + câu đó, `max_tokens` 2000, thinking để mặc định): trả về `tool_calls` `source_search {"query":"Bài 3.16 BT chương 3"}`. Gemma 4 + llama.cpp b11680 gọi tool được. Với `max_tokens` 400 nó nghĩ hết lượt (`length`) trước khi kịp gọi.
- **Kết luận:** không phải lỗi gọi tool. Muốn thấy bước tool, hãy hỏi thứ mà đoạn gửi kèm không có, hoặc chạy qua Agent.

### T22. Search first: không gửi kèm đoạn, buộc gọi tool ở lượt đầu (11/11/2026)

- **Cách làm:** `sf.mjs` (scratchpad) tạo chat trong notebook "Học toán rời rạc" và gửi thẳng tới API. Model Gemma 4 E4B, effort `none`, Tools (MCP, skills) tắt. Bật **Search first**: app không tìm, không viết lại câu hỏi, và lượt đầu dùng `tool_choice: "required"`.
- **Tiêu chí đạt:** gọi `source_search`, tìm đúng đề, [n] hợp lệ, ít token hơn khi tắt.

| Câu | Search first | Tool | Token xử lý (mới / từ cache) | [n] | Kết quả |
|---|---|---|---|---|---|
| "giải bài 3.16 của file BT chương 3 đi" | tắt | không | 11.259 / 0, cộng một lần gọi viết lại câu hỏi | không có | đúng đề |
| như trên | bật (câu dặn cũ) | `source_search "BT Chương 3 bài 3.16"` | 7.530 / 4.696 | [1] | đúng đề, nhưng mở đầu sai: "Tài liệu … không đề cập" |
| như trên ×2 | bật (câu dặn mới) | `source_search` | 7.412 / 4.709, 2.583 / 9.397 | [1][4], [2] | **đạt** |
| "định nghĩa hoán vị lặp là gì" | bật | `source_search "hoán vị lặp"` | 2.903 / 9.282 | [3] | **đạt** |

- **Câu dặn cũ** ("Nothing was searched…") làm Gemma tưởng nguồn không có. Câu mới nói rõ là nó tự tìm, và chỉ được kết luận sau khi xem kết quả.
- **Để AI tự quyết (không ép, `tool_choice` auto):** Gemma **0/3** lần gọi tool. Cả ba câu (3.16, hoán vị lặp, Dirichlet) đều trả lời ngay "⚠️ Tài liệu … không đề cập", trong khi nguồn có đủ. Câu "hi" thì trả lời đúng mà không gọi tool. Vì vậy vẫn giữ ép gọi ở lượt đầu.
- **Thời gian** (cùng câu, Gemma, sau khi server đã chạy một lượt):

| Câu | Search first bật (ép) | Tắt |
|---|---|---|
| "định nghĩa hoán vị lặp là gì" | 25 s (lần đầu sau khi khởi động: cache trống, `source_search` 2 s vì model embedding mới nạp) | 15 s |
| "nguyên lý Dirichlet trong chương 3 phát biểu thế nào" | **9 s** (tìm 54 ms, chữ đầu ra sau 2,6 s) | 12,6 s (chữ đầu ra sau 6,4 s) |

- Khi tắt, `cached` luôn bằng 0: lần gọi viết lại câu hỏi (`rag/queries.ts`) chạy trước trên cùng slot của llama.cpp (`parallel = 1`) và đè cache prompt. Search first bỏ lần gọi đó nên đọc được cache.
- **Kết luận (T22):** Search first giảm khoảng 1/3 token xử lý ở lần đầu. Các lần sau còn ít hơn nhiều vì llama.cpp đọc phần đầu prompt từ cache. Còn thêm được [n]. Bù lại phải thêm một bước, và câu chào "hi" cũng bị buộc gọi tool một lần.

### T23. Bộ nhớ khi Studio chạy với Gemma 4 local (11/11/2026)

- **Cách làm:** `mem.mjs` (scratchpad) gửi thẳng tới router (ctx 32.000, 40 lớp lên GPU, KV q8_0, `parallel = 1`). Đo `nvidia-smi` và RAM của `llama-server` trước khi nạp, sau một câu ngắn, rồi sau một prompt cỡ Studio (12.687 token lấy từ "Chuong 1_Co so logic.pdf", 562 token ra, 22 s).

| Lúc | VRAM (8 GB) | RAM của llama-server | RAM máy còn trống |
|---|---|---|---|
| Chưa nạp model chat (chỉ model embedding) | 1.035 MiB | 1.053 MB | 5.013 MB |
| Đã nạp Gemma, câu ngắn | 5.248 MiB | 4.343 MB | 1.837 MB |
| Sau prompt cỡ Studio | 5.358 MiB (+110) | 4.499 MB | 1.890 MB |

- **Kết luận:** llama.cpp giữ chỗ cho cả context lúc nạp model, nên prompt dài gần như không làm tăng bộ nhớ. Studio gửi tối đa 12.000 token nguồn (`STUDIO_ROOM`), và không quá nửa context. VRAM không đầy. RAM máy mới là chỗ chật: các app khác đã chiếm khoảng 10 GB.

### T24. Tạo ảnh: `image_create` (11/11/2026)

- **Cách làm:**
  - Model ảnh: 9Router `cf/@cf/black-forest-labs/flux-1-schnell`.
  - Model chat: Gemma 4 E4B local, effort `none`.
  - `draw.mjs` (scratchpad) gửi hai câu trong cùng một chat, và tự bấm **Allow** (một lần) trên thẻ duyệt.
- **Lần 1:**
  - "vẽ cho t một con cáo đỏ ngồi trong tuyết, ảnh ngang": gọi `image_create` (aspect 16:9, prompt tiếng Anh chi tiết). Có ảnh JPEG đúng nội dung, 15 s cả lượt, riêng phần vẽ khoảng 2 s.
  - "đổi nền ảnh đó thành bầu trời đêm có cực quang": gọi lại với `from: ["red_fox_in_snow.png"]`, nhưng file đã được lưu là `.jpg` vì Flux trả JPEG. Tool báo không có ảnh. **Gemma vẫn trả lời là đã đổi xong. Không đạt.**
  - **Đã sửa:** `from` khớp tên bỏ qua đuôi file, và câu báo lỗi nói "nothing was drawn" kèm cách gọi lại.
- **Lần 2 (sau khi sửa):** cả hai câu **đạt**. Ảnh thứ hai có cáo trước cực quang.
  - Flux 1 chỉ vẽ từ chữ: nó vẽ một con cáo mới chứ không sửa ảnh cũ. Muốn sửa thật thì cần model nhận ảnh đầu vào, như Gemini Nano Banana.
- **Flux 1 trên Cloudflare** (qua 9Router):
  - Không nhận `size`: 9Router đổi `size` thành width và height, Cloudflare báo 400. App gửi lại một lần không có `size`.
  - Khi đó nó cũng bỏ qua `aspect_ratio`, nên ảnh luôn vuông 1024×1024.
- **`flux-2-klein-4b` qua 9Router:** luôn báo 400 "prompt is required", có hay không có `size`. Đây là lỗi của 9Router với model này.
- **Lần 3** (chat bằng 9Router `gemini/gemini-3.5-flash-lite`, vẽ bằng Flux 1). Đã sửa trước khi chạy: bỏ chữ viết trước lời gọi `image_create` (trước đó model viết "Đang vẽ cho mày con mèo… Đợi xíu…" bằng một khối ```` ```ui ````), và dặn model chép nguyên prompt khi người dùng tự đưa:
  - "vẽ cho t con mèo ngầu lòi": prompt tiếng Anh chi tiết, phần chữ trước lời gọi rỗng. **Đạt.**
  - "tạo ảnh với prompt y chang này, giữ nguyên từng chữ: \"a tiny robot watering a bonsai tree, pixel art, 16-bit, warm sunset colors\"": prompt được chép **đúng từng chữ**. **Đạt.**
  - "vẽ đúng prompt này, đừng dịch: \"con mèo đen đeo kính râm ngồi trên xe máy ở Sài Gòn, phong cách tranh màu nước\"": prompt tiếng Việt được chép đúng từng chữ, nhưng Flux không hiểu tiếng Việt. Ảnh ra người đi xe máy, không có mèo, không kính râm, không màu nước. Với Flux phải tự viết prompt bằng tiếng Anh.
- **Gemini trực tiếp** (`gemini-2.5-flash-image`, API riêng `generateContent`): Google báo hết quota ngay, vì gói free có giới hạn **0** request cho model ảnh. Request đúng địa chỉ và đúng key. Cần bật billing mới chạy được, chưa thử được phần sửa ảnh thật.

### T25. Studio Podcast: kịch bản bằng Gemma, giọng đọc qua 9Router (11/11/2026)

- **Cách làm:** `podcast.mjs` (scratchpad) gọi API Studio trên notebook "Học toán rời rạc" (6 nguồn), kịch bản bằng Gemma 4 E4B local, rồi chờ tới khi xong và tải file ghép về.
- **Thử trước từng câu** qua `POST /v1/audio/speech` của 9Router:
  - `edge-tts/vi-VN-HoaiMyNeural`: MP3, 1,2 s.
  - `gemini/gemini-2.5-flash-preview-tts` với giọng Kore: WAV, 3,8 s.
  - `edge-tts` kèm `voice` riêng: lỗi "No credentials for provider: openai". Vì vậy giọng Edge phải nằm trong tên model.

| Lần | Tùy chọn | Model đọc | Kết quả |
|---|---|---|---|
| 1 | Trò chuyện, 2 người, ngắn | Edge | 20 câu, 492 từ, MP3 2 phút 31 s. Tổng 97 s: kịch bản khoảng 60 s (lần 2 mới qua kiểm tra), đọc khoảng 35 s. Hai giọng Hoài My và Nam Minh xen kẽ đúng. Công thức đọc bằng chữ ("n giai thừa chia cho tích…"); "E ↔ F" bị viết thành "Eiff F". **Đạt.** |
| 2 | Bài giảng, 1 giáo viên, vừa, chủ đề "Chỉ chương 3" | Edge | 37 câu, 706 từ (mục tiêu 800–1.000), 3 phút 33 s, tổng 112 s. Đúng chương 3: nguyên lý cộng, nhân, bù trừ, Dirichlet, hoán vị… có ví dụ và câu hỏi cho người nghe. Lỗi: giáo viên tên "Minh" nhưng đọc bằng giọng nữ Hoài My. **Đã sửa:** yêu cầu gửi model giờ nói giọng của từng người là nam hay nữ để model đặt tên cho hợp. |
| 3 | Trò chuyện, 2 người, ngắn, chủ đề "Chỉ nguyên lý Dirichlet" | Gemini TTS (Kore, Puck) | 13 câu, 364 từ, WAV 1 phút 46 s, khoảng 6 s mỗi câu, không gặp 429. Tên Mai (giọng Kore, nữ) và Minh (giọng Puck, nam) khớp giọng sau khi sửa. **Đạt.** |

- **File ghép:** WAV có header đúng (RIFF và data khớp, 105,7 s). MP3 của Edge là 32 kbps 16 kHz, khoảng 151 s, khớp tổng thời lượng các câu.
- **Trong app:** mở mục, 13 câu, "0.0s / 1m 46s". Bấm câu 3 thì phát từ câu đó, câu được tô sáng, thời gian nhảy tới 23 s. Đổi tốc độ 1,25× và tốc độ được giữ khi sang câu sau. Hết câu tự sang câu kế.

### T26. Provider loại Google SDK: Gemini qua `@google/genai` thay cho lớp OpenAI (11/11/2026)

- **Cách làm:** script gọi `streamRound` với provider `kind: 'gemini'` và key Google AI Studio đã lưu (gói free), model `gemini-3.5-flash-lite`, effort low, một tool `get_weather`. Câu hỏi nguyên văn: "Thời tiết Hà Nội thế nào?". Kết quả tool trả về: "31°C, nắng, độ ẩm 70%".
- **Chat có tool, 2 vòng: đạt.**
  - Vòng 1: 1,2 s, gọi `get_weather {"city":"Hanoi"}`, Gemini tự đặt id cho lời gọi. Hai phần của lượt (gồm chữ ký thought) được lưu và gửi lại nguyên vẹn.
  - Vòng 2: 1,3 s, trả lời "Thời tiết Hà Nội hiện tại có nhiệt độ khoảng 31°C, trời nắng và độ ẩm 70%." Không bị lỗi thiếu chữ ký.
  - Token: 61 + 17, rồi 104 + 25. Không thấy chữ "thought" nào ở effort low.
- **Trong app:** Test connection ra 33 model chat (đã lọc model ảnh, TTS, embedding). Test model `gemini-3.5-flash-lite` trả "OK" sau 1,1 s.
- **Embedding** `gemini-embedding-001`: 2 câu, một lần gọi, vector 3072 chiều (app cắt còn 1024). **Đạt.**
- **Giọng đọc** `gemini-2.5-flash-preview-tts`:
  - "Xin chào" và "Xin chào." bị 400: "Model tried to generate text, but it should only be used for TTS". Câu quá ngắn khiến model tưởng phải trả lời. Lỗi này có từ trước, khi app gọi bằng REST, vì request giống hệt.
  - "Read aloud: Xin chào": 200 nhưng không có âm thanh.
  - Câu dài hơn thì bị 429 vì hết lượt free trong ngày, nên chưa thử lại được.
  - **Cần thử lại khi có lượt:** một câu podcast rất ngắn ("Đúng vậy!") có bị lỗi này không.
- **Ảnh:** chưa thử. Gói free cho 0 request ảnh, và key free không thấy model Imagen hay Veo nào trong danh sách.
- **Chạy lại với cloud khác:** đổi provider sang loại Anthropic-compatible (key Anthropic) và chạy lại đúng hai vòng này. Gói của bạn có Imagen thì thử thêm một ảnh.

### T27. Agent tạo podcast qua `nb_studio` (11/11/2026)

- **Cài đặt:** agent không folder, bật notebooks, approval "Never ask". Model Gemma 4 E4B local. Tab Voice: 9Router `edge-tts`.
- **Câu giao việc nguyên văn:** "Trong notebook "Học toán rời rạc", làm một podcast bài giảng, 1 giáo viên, giọng Nam Minh, ngắn, chỉ về nguyên lý Dirichlet."
- **Tiêu chí đạt:** gọi `nb_studio` một lần, với kind podcast, style lesson, 1 người, giọng Nam Minh, độ dài ngắn và chủ đề đúng. Podcast đọc bằng giọng nam và phát được trong chat.
- **Kết quả lần 1:**
  - Gemma gọi `nb_studio` với `{kind: podcast, style: lesson, speakers: 1, topic: "Nguyên lý Dirichlet", voices: ["Nam Minh"], thinking: medium}`. Tên "Nam Minh" được đổi thành `vi-VN-NamMinhNeural`.
  - **Lỗi 1:** gọi **hai lần** ở hai vòng liền nhau, nên ra 2 podcast trùng. **Đã sửa:** một mục giống hệt đang được làm trong cùng chat thì không tạo lại, AI nhận câu "already being made".
  - **Lỗi 2:** "ngắn" không thành `count: fewer`. **Đã sửa:** mô tả của `count` giờ nói rõ nó là độ dài podcast.
  - Gemma tự đặt `thinking: medium` dù không được yêu cầu.
  - Kịch bản 20 câu, giáo viên tên Minh, viết trong khoảng 60 s. Đọc bằng Edge mất 27 s, ra MP3 2 phút 27 s. Lần đọc đầu bị ngắt ở câu 6/20 vì server tự khởi động lại khi sửa code; **Record again** đọc lại mà không viết lại.
  - Trong chat agent, khung podcast phát tại chỗ: sóng âm, tốc độ, âm lượng và kịch bản.
- **Cần chạy lại** sau hai bản sửa: xem Gemma có còn gọi trùng không, và có đặt `count: fewer` khi nói "ngắn" không.

### T7 lần nữa: tự kiểm tra trước `finish`

- Gemma, 3 lượt: **3/3 đạt**. Lượt 1 và 3 gọi `finish` khi chưa chạy lệnh nào sau khi sửa `.cpp`, bị trả lại, rồi gọi `run_command` (lượt 3 mất 84 s vì lệnh kiểm lỗi và nó sửa lại). Lượt 2 tự chạy lệnh trước `finish`.

## 4. Khi chạy với cloud, để ý

- **`tool_choice: "required"`** (agent): Gemini qua lớp tương thích OpenAI và llama.cpp nhận; Claude được đổi thành `any`, nhưng **bỏ khi thinking bật** (Anthropic từ chối). Provider nào trả lỗi 400 vì nó thì ghi lại ở đây. GPT 6 Luna qua 9Router: nhận, không lỗi.
- **Schema tool qua 9Router → Gemini** (11/11/2026): `openrouter/anthropic/claude-haiku-5.5` có lần báo 400 `function_declarations[7].parameters.required[0]: property is not defined`. Nguyên nhân là bộ dịch sang Gemini của 9Router xoá mọi key tên `items` ở object không phải mảng, kể cả property `items` của `todo_write`. Đã đổi thành `todos`. Bộ dịch đó còn xoá các key trùng tên từ khoá schema, như `title`, `format`, `default`: model không thấy tham số `title` của `nb_note`, gọi hai lần đều "Missing title". Đã đổi thành `name`, ở cả `notebook_create_note`; test `no agent tool has an argument 9Router strips` chặn các tên này. Gửi riêng từng tool (24 tool) tới 9Router: đều 200. Gửi thẳng tới Gemini `gemini-3.5-flash-lite`: những request không bị 429 (hết quota free) đều 200. Không ép được 9Router đi đường Gemini để thử lại; hãy chạy lại một lượt agent có bật MCP với model đó.
- **Chờ lâu:** với effort medium, Luna nghĩ 5–40 s trước khi trả về chữ hoặc lời gọi tool đầu tiên. Bấm Dừng lúc nó đang nghĩ thì không ra chữ nào.

## 5. Model free (10/11/2026, 9Router, effort medium)

Model free bị giới hạn lượt dùng rất nhanh, nên không chạy hết bộ test bằng một model free được. Mỗi lần chỉ được vài request.

| Model | Kết quả |
|---|---|
| `oc/deepseek-v4.1-flash-free` | **T2 3/3 đúng** (trả lời dài hơn, thêm chi tiết; vẫn trích dẫn). **T4 10/10.** T5: Dừng notebook 1,7 s, chat 18 ms. T6 (lần dò): **đạt**, 20 s. Lần sau hết lượt giữa T6 (`FreeUsageLimitError`), sau đó mọi request đều 429 |
| `oc/glm-5.3-flash-free` | T6 (lần dò): **đạt**, 9 s, `ws_read` → `ws_write` → `run_command` → `finish`. Sau đó hết lượt ngay (cùng quota `oc/` với DeepSeek) |
| `nous/stepfun/step-3.7-flash:free` | T2 câu 1 đúng (30 tấn [1]), rồi 429 "fair-share rate limit" từ câu 2 |
| `apinex/free/gpt-6-luna` | 402: hết hạn mức trong ngày |
| `nous/poolside/laguna-s-2.1:free` | 404: model không còn |

- **Kết luận:** model free nào chạy được cũng gọi tool đúng và làm được việc agent nhỏ. Vấn đề là hạn mức, không phải chất lượng. Một lượt agent tốn 5–15 request nên hết lượt rất nhanh.
- Khi hết lượt giữa một lượt agent, app báo lỗi và dừng. Các file đã sửa vẫn giữ nguyên, và Undo vẫn dùng được nếu lượt đó còn câu trả lời.
- **Riêng tư:** mọi thứ agent đọc (nội dung file, đoạn sách) được gửi lên nhà cung cấp. Chỉ dùng folder hoặc notebook thử.
- **Chi phí:** ghi token và tiền từ trang Usage cho mỗi test. T7 với Gemma tốn khoảng 10 request mỗi lượt.
- **So sánh công bằng:** giữ nguyên persona, thinking và câu giao việc như ở phần 1–3. Đổi gì thì ghi vào dòng của test đó.
