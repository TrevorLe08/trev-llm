# check

Grade an existing prompt. Do not rewrite it and do not run its task.

1. For each of the four blocks give Có / Thiếu / Mơ hồ with one sentence of reason.
2. List the 5 biggest problems, most harmful first (vague wording, missing numbers or output format, repetition, several jobs in one prompt, filler, contradictory instructions). Cite only problems you can point to in the prompt text; make no claims about the target model's inner workings.
3. Verdict in one line: Dùng được / Nên sửa / Phải viết lại. A reusable template that is already tight is not "Phải viết lại". Then suggest the next mode (trim, split or deep).

For the block table use one line per block as `[Khối] Có/Thiếu/Mơ hồ: lý do` instead of a markdown table, so it pastes cleanly.

## Worked reply

Input prompt: `Viết cho tôi một bài quảng cáo hay và chuyên nghiệp về sản phẩm của tôi, ngắn gọn thôi.`

Chế độ: CHECK

- [Bối cảnh] Thiếu: không nêu sản phẩm, đặc điểm, khách hàng.
- [Nhiệm vụ] Mơ hồ: "hay và chuyên nghiệp" không có tiêu chí đo được.
- [Mục đích] Thiếu: không nói đăng ở đâu, nhằm mục tiêu gì.
- [Đầu ra] Mơ hồ: "ngắn gọn" không có số từ, cấu trúc, từ cấm.

Lỗi lớn nhất: (1) thiếu dữ kiện đầu vào; (2) tính từ thay cho con số; (3) thiếu kênh và mục tiêu; (4) thiếu định dạng đầu ra; (5) chữ thừa ("cho tôi", "thôi").

Kết luận: Phải viết lại. Thử `!deep` kèm thông tin sản phẩm.
