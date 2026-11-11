# Video: slide có lồng tiếng từ podcast

- **Trạng thái:** chưa làm, mới có kế hoạch. Phần nền đã có: Studio **Podcast** (kịch bản, mỗi câu một file âm thanh, độ dài từng câu tính bằng ms) và Studio **Slides** (bộ slide, ảnh PNG từng slide, file .pptx).
- **Ngày viết:** 11/11/2026.

## 1. Ý tưởng

AI làm một bộ slide và một bài giảng cùng lúc. Giọng đọc nói tới phần nào thì slide chuyển tới phần đó. Có thể xem ngay trong app, hoặc xuất thành file MP4.

## 2. Đã có gì để dựa vào

| Phần | Ở đâu | Dùng cho video thế nào |
|---|---|---|
| Kịch bản theo từng câu, mỗi câu một người nói | `server/src/chat/studio.ts` (kind `podcast`, `Podcast.lines`) | Mỗi câu thêm `slide: n` để biết câu đó thuộc slide nào |
| Độ dài từng câu (`ms`) | `server/src/chat/speech.ts` (`soundMs`: WAV theo header, MP3 cộng từng frame) | Thời điểm chuyển slide là tổng `ms` các câu đứng trước |
| File âm thanh ghép | `joinSounds`, route `GET /notebooks/:id/studio/:sid/audio` | Làm tiếng cho MP4 |
| Ảnh từng slide | `layoutDeck` + `slidePng`, route `…/slides/:n.png` | Làm hình cho MP4 |
| Trình phát từng câu | `client/src/components/notebooks/PodcastPlayer.tsx` | Thêm khung slide phía trên, đổi slide theo câu đang đọc |

## 3. Cách làm

1. **Kind mới `video`** (hoặc một tùy chọn của Slides): một lần gọi model trả về cả bộ slide (`markdown` như Slides) **và** kịch bản bài giảng, trong đó mỗi câu có `slide`.
   - Kiểm tra: `slide` tăng dần, không bỏ trống slide nào, slide nào cũng có ít nhất một câu.
   - Dòng `Note:` của mỗi slide có thể là gợi ý cho kịch bản, nhưng kịch bản vẫn phải nói thành câu hoàn chỉnh.
2. **Thu âm** như podcast (`recordPodcast`). Kiểu bài giảng, 1 hoặc 2 giáo viên.
3. **Xem trong app:** `PodcastPlayer` thêm khung ảnh slide ở trên (ảnh PNG có sẵn). Khi câu đang đọc có `slide` khác thì đổi ảnh, có hiệu ứng mờ dần ngắn. Tua tới đâu thì slide theo tới đó.
4. **Xuất MP4** (bước sau, cần ffmpeg):
   - Mỗi slide hiện trong thời gian bằng tổng `ms` các câu của nó.
   - Ghép bằng file concat của ffmpeg: `file slide-1.png` / `duration 12.4` …, với tiếng là file âm thanh ghép.
   - Lệnh mẫu: `ffmpeg -f concat -i slides.txt -i audio.mp3 -c:v libx264 -r 30 -pix_fmt yuv420p -c:a aac -shortest out.mp4`.
   - Phụ đề: thêm file .srt từ kịch bản và `ms`.

## 4. Rủi ro và việc cần xem trước

- **ffmpeg chưa có trên máy.** Hoặc bắt người dùng cài (`winget install Gyan.FFmpeg`), hoặc tải bản build tĩnh như cách app tải llama.cpp.
- **Ảnh slide:** `slidePng` vẽ bằng font hệ thống. Công thức toán trong slide hiện ra chữ thường (`latexText`), chưa phải công thức đẹp.
- **Thời lượng:** một bài 10 phút bằng Edge TTS mất khoảng 60 lần gọi, mỗi lần 1 đến 2 giây. Gemini TTS bản free có thể bị giới hạn lượt và báo 429; app đã tự chờ rồi thử lại.
- **Đồng bộ:** độ dài từ header WAV hoặc từ cộng frame MP3 là đúng, nhưng tốc độ phát khác 1× trong app phải tính lại theo tỉ lệ.
- **Model nhỏ** (Gemma 4 E4B) có thể lệch `slide` so với nội dung. Cần thử thật và ghi vào `ai-tests.md`.
