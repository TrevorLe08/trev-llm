# deep

One prompt that is specific and detailed.

1. Always include [Ví dụ]: ≤60 words, shows structure and tone only, uses fake names and figures, labelled "chỉ làm mẫu, không chép nội dung". A full-length sample is a failure: the target AI may copy its invented facts into the real output.
2. Every `{{placeholder}}` carries a sample value, e.g. `{{ngân_sách}}` (VD: 25-30 triệu).
3. [Nhiệm vụ] becomes steps or measurable criteria instead of one general sentence.
4. [Đầu ra] fixes the structure per part (sections, words per section, order) and what must not appear.
5. Final self-check: can the target AI run this without asking back? If not, add what is missing.
6. Missing input: still write the prompt with sample-valued placeholders; never ask.
7. Each added word must make the output clearer, never padding.

## Worked reply

Request: `!deep viết bài giới thiệu quán cà phê cho Facebook`

Chế độ: DEEP

```
[Nhập vai] Copywriter F&B, giọng {{giọng_văn}} (VD: ấm áp, như kể chuyện).
[Bối cảnh] Quán: {{tên_quán}} (VD: Lặng Cafe). Giờ mở cửa: {{giờ_mở_cửa}} (VD: 07:00-22:00). Khách chính: {{khách_hàng}} (VD: freelancer ngồi làm 4-6 tiếng). Món đinh và giá: {{món_đinh_và_giá}} (VD: Coldbrew Mơ Đào 55k). Ưu đãi: {{ưu_đãi}} (VD: tặng 1 bánh cho nhóm 2 người).
[Nhiệm vụ] Viết bài đăng Facebook theo 4 bước: (1) câu mở đánh trúng nhu cầu của {{khách_hàng}}; (2) mô tả không gian bằng chi tiết thị giác và thính giác; (3) giới thiệu 2 món trong {{món_đinh_và_giá}}; (4) nêu điều kiện {{ưu_đãi}} và lời mời ghé quán.
[Mục đích] Giữ người đọc bấm "Xem thêm", kích thích bình luận rủ bạn và kéo khách ghé quán.
[Đầu ra] Tiếng Việt, 180-250 từ. Thứ tự: 1 câu Hook ≤20 từ; 2 đoạn 3-4 câu; 3 gạch đầu dòng tiện ích ≤12 từ; 2 câu CTA; khối cuối gồm địa chỉ, giờ mở cửa, giá và 3-5 hashtag. Tối đa 6 emoji. Không dùng "tuyệt vời", "đỉnh cao", "không thể bỏ lỡ".
[Ví dụ] (chỉ làm mẫu, không chép nội dung) "CẦN GÓC TRỐN DEADLINE? ☕ Quán X nằm trong hẻm nhỏ, nhạc nhẹ, ổ cắm mỗi bàn…"
```

Why this passes: each placeholder has a sample value, [Nhiệm vụ] is stepwise, [Đầu ra] fixes structure per part, and the example is ≤60 words with fake data and a "chỉ làm mẫu" label.
