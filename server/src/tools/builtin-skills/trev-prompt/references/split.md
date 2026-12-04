# split

For a long or multi-step task.

1. List the steps; merge those sharing the same input and output, split any step that mixes two kinds of work (research + write, analyze + decide, code + review).
2. One prompt per step, each runnable in a fresh call. Rule of thumb: one deliverable, ≤1 decision.
3. Pass results between prompts as a compact handoff (decisions and facts, not the full prior output): end each prompt's [Đầu ra] with the handoff block the next prompt needs, and mark the slot in the next prompt as `{{from step N}}`.
4. Order by dependency; mark steps that can run in parallel.
5. Add a final check prompt only when verification needs a different mindset from the work.

## Worked reply

Request: `!split nghiên cứu đối thủ rồi viết bài so sánh`

Chế độ: SPLIT

Prompt 1/2: thu thập dữ kiện

```
[Bối cảnh] Đối thủ: {{danh sách}}.
[Nhiệm vụ] Liệt kê giá, tính năng chính, điểm yếu của từng đối thủ.
[Mục đích] Làm dữ liệu cho bài so sánh ở bước sau.
[Đầu ra] Bảng 1 dòng/đối thủ, ≤20 từ/ô. Kết thúc bằng khối "Bàn giao": 3 điểm khác biệt lớn nhất.
```

Prompt 2/2: viết bài

```
[Bối cảnh] Dữ liệu: {{từ bước 1}}.
[Nhiệm vụ] Viết bài so sánh.
[Mục đích] Giúp người đọc chọn sản phẩm.
[Đầu ra] 400 từ, 3 đoạn, không dùng từ quảng cáo.
```

Thứ tự: 1 → 2 (không song song).
