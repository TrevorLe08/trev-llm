---
# Model local (GGUF) hợp với Trev AI: chọn gì cho máy 8 GB VRAM

- **Ngày viết:** 01/11/2026 (Chủ nhật).
- **Trạng thái:** mới đọc trang Hugging Face và đo kích thước file, **chưa chạy thử model nào**. Mọi nhận xét về chất lượng bên dưới là suy đoán cho đến khi thử.
- **Cách đọc:** phần 1 là điều kiện. Phần 2 và 3 là danh sách model. Phần 4 là cách thử để chọn. Phần 5 là chưa kiểm.

---

## 1. Điều kiện

- Máy: RTX 5050 Laptop **8 GB VRAM** (Windows báo 4 GB vì giới hạn đo), RAM 15,6 GB. Code (`server/src/models/llama.ts`) đã giả định "8 GB VRAM fits one model", `modelsMax` mặc định 1.
- App cần model: gọi tool (`tool_calls`), xuất khối ```` ```ui ```` JSON, sinh JSON cho Studio, trả lời tiếng Việt.
- File GGUF + KV cache phải vừa VRAM. Quy ước: file Q4_K_M không quá khoảng 6 GB, còn lại cho context 8–16k với `cache-type-k/v = q8_0`.

## 2. Sáu link đã được hỏi

| Model | Quant | Dung lượng | Kết luận |
|---|---|---|---|
| bartowski/MiMo-V2.6-Distill-Qwen-9B-GGUF | Q4_K_M | 5,84 GB | **Chọn làm model chính để thử.** Thẻ có tag `agentic`, `tool-use`, `code`, kèm prompt format cho tool. |
| bartowski/google_gemma-4-E2B-it-GGUF | Q4_K_M | 3,46 GB | Model phụ nhanh (đặt tên chat, tóm tắt). 2B dễ sai JSON dài. |
| bartowski/gemma-4-12B-it-GGUF | Q4_K_M | 7,66 GB | Gần bằng VRAM, không còn chỗ cho KV cache, tràn sang RAM nên chậm. |
| bartowski/NVIDIA-Nemotron-3.5-Bolt-E4B-GGUF | Q4_K_M | 5,16 GB | Vừa máy, đa phương thức, nhưng mới ra (5 nghìn lượt tải, 0 like), chưa thấy dữ liệu chất lượng. |
| bartowski/Meta-Llama-3.1-8B-Instruct-GGUF | Q4_K_M | 4,92 GB | Dùng được nhưng cũ (2024), không có lý do chọn. |
| bartowski/Cloudflare_clef-flash-GGUF | Q4_K_M | 6,04 GB | **Không dùng được:** "decision model", chỉ trả xác suất qua `/v1/systemone`, không sinh text, không có chat. |

## 3. Model tương tự tìm thêm (tag `tool-use` / `function-calling` + `gguf`)

Nên thử, từ hãng gốc hoặc base phổ biến:

| Model | Quant | Dung lượng | Ghi chú |
|---|---|---|---|
| bartowski/Qwen_Qwen3.5-9B-GGUF | Q4_K_M | 6,17 GB | Base chính hãng Qwen, bản unsloth có 1,5 triệu lượt tải. Sát giới hạn VRAM, đặt context nhỏ. |
| Qwen/Qwen3-8B-GGUF | Q4_K_M | 5,03 GB | Bản cũ hơn, nhẹ hơn, dư chỗ cho context. |
| ibm-granite/granite-4.2-8b-GGUF | Q4_K_M | 5,35 GB | Của IBM, Apache-2.0. |
| ibm-granite/granite-4.2-3b-GGUF | Q4_K_M | 2,24 GB | Model phụ nhỏ. |
| Qwen/Qwen3-4B-GGUF | Q4_K_M | 2,5 GB | Model phụ nhỏ, để so với Granite 3B. |
| google/gemma-4-E4B-it-qat-q4_0-gguf | chưa rõ | chưa rõ | Gemma-4 chính hãng, bản QAT, 1,1 triệu lượt tải. |

Nên dè chừng:

- Bản fine-tune "Claude-Fable-5 / Mythos distill", "uncensored", "abliterated" (Parable-*, Qwythos, Cyber-Ornith, Huihui-*): nhiều like nhưng không rõ nguồn và dữ liệu huấn luyện. Tag là do người upload tự gắn.
- Model 27B trở lên (Qwopus, Qwen3.8-27B…) không vừa 8 GB.

## 4. Cách chọn

Tải Q4_K_M của MiMo, Qwen3.5-9B, Qwen3-8B, Granite-4.2-8B. Cho mỗi model làm cùng ba việc:

1. gọi một tool,
2. sinh một khối `ui` JSON,
3. tạo một mục Studio bằng tiếng Việt.

Chọn model ít lỗi nhất. Chọn thêm một model nhỏ (Granite-4.2-3B hoặc Gemma-4-E2B) cho việc phụ.

## 5. Chưa kiểm

- Tiếng Việt và khả năng xuất `ui` JSON của từng model.
- `llama-server` phải đủ mới: các GGUF này quantize bằng build b9496 đến b11845, bản cũ có thể không nhận kiến trúc (Qwen3.5, Granite 4.2, Gemma-4).
- Đã đọc thẻ model của MiMo, Nemotron, clef-flash, Gemma-4-12B. Chưa đọc thẻ của Qwen3.5, Granite 4.2, Gemma-4-E4B QAT, nên "gọi tool tốt" ở đó là kỳ vọng, không phải kết quả.
