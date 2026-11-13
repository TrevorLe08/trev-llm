# Tóm tắt công việc

Các thay đổi trong đợt làm việc này đều nằm trên nhánh `main`, gồm 19 commit từ `9ddeca9` đến `493c7a1`. Các commit này **chưa được push** lên `origin`.

## 1. Agent mode

- Gộp hai thanh của agent mode thành một và đưa vào thanh trên cùng (TopBar), để phần chat giữ nguyên chiều cao.
- Danh sách Runs được gom theo thư mục làm việc. Chữ "Working folder" đổi thành "Workspace folder".
- Khi model báo bận (lỗi 503 "high demand"), agent thử lại 5 lần trong khoảng 1 phút rồi mới dừng. Thông báo lỗi giờ nói rõ là model đang bận, không còn đưa ra chuỗi JSON lồng nhau khó đọc.

## 2. Giao diện chung

- **Hiệu ứng loading:** bỏ vòng xoay bị lệch tâm, thay bằng 7 kiểu chấm lấy từ @loading-ui. Mỗi kiểu gắn với đúng một loại việc và không tự đổi qua lại nữa:

  | Kiểu | Dùng khi |
  |---|---|
  | typing | AI đang trả lời |
  | pulsating | AI đang suy nghĩ |
  | twin-orbit | AI đang dùng tool |
  | triple-dot | trợ lý con đang chạy |
  | bouncing | Studio đang tạo nội dung |
  | bobbing | đang bận việc khác |
  | dots | đang tải |

  Màu loading lấy theo màu nhấn của Appearance.
- **Appearance (Settings):**
  - Chọn bộ màu có sẵn hoặc tự chỉnh từng màu.
  - Chọn font hệ thống, hoặc dán link Google Fonts để app tự nhận ra tên font.
  - Đặt ảnh nền cho toàn app, chỉnh được độ mờ (blur) và độ tối (dim).
- **Logo:** sửa đường dẫn logo để logo vẫn hiện khi build bản chạy thật.
- **Mascot:** vẽ con mèo chuối theo logo, dạng SVG màu vàng, có hiệu ứng chớp mắt (`components/mascot/Mascot.tsx`). Theo yêu cầu, mascot đang để riêng và chưa gắn vào trang nào.
- **Xem file trong Trev:** file ảnh giờ hiện đúng bức ảnh thay vì một khối code trống.

## 3. Model: sub provider cho Embedding, Image và Voice

- Mỗi sub provider gồm tên, loại API (OpenAI-compatible, Google SDK hoặc HeyGen), địa chỉ và key. Lưu một lần là chọn được ở cả ba tab, chuyển qua lại không phải nhập lại key.
- Dưới ô chọn có nút **Edit** và **Remove**:
  - Sửa key một lần thì mọi tab đang dùng sub provider đó đều nhận key mới.
  - Sub provider đang được một tab dùng thì không xoá được.
- Các endpoint đã nhập tay trước đây được tự chuyển thành sub provider. Các vector embedding đã tạo được chuyển theo, nên không phải embed lại.
- Các provider text vẫn nằm trong cùng ô chọn và vẫn tự dò ra model của chúng.
- **HeyGen:** đọc giọng bằng API HeyGen. Model `heygen-voice-1-turbo-free` miễn phí; theo HeyGen, mức miễn phí kéo dài đến 30/11/2026.

## 4. Studio

### Video có giọng thuyết minh
- Video là một file MP4 thật, server tự làm ngay sau khi đọc giọng xong: Edge chạy ngầm mở trang `/video-frames/...`, chụp từng slide, ffmpeg ghép với giọng đọc (khoảng 10–20 giây). Mục Studio chỉ báo xong khi đã có MP4. Không có Edge/Chrome thì app tự ghép lần đầu mở video như trước.
- Video dừng đúng lúc hết giọng đọc.
- **Thanh điều khiển riêng:** thanh thời gian kéo được, lùi/tới 10 giây, tốc độ, phụ đề theo font của app, tải MP4, toàn màn hình. Phím: Space/K, ←/→, F, C.
- Đọc giọng lại thì file MP4 cũ bị xoá và được làm lại.
- **Visual style:** có 5 phong cách và chế độ Auto (mặc định, AI tự chọn theo chủ đề):

  | Phong cách | Đặc trưng |
  |---|---|
  | Classic | Gọn, sạch, như mẫu hiện tại |
  | Whiteboard | Vẽ tay trên nền giấy kẻ ô |
  | Neon | Nền tối, chữ và khung phát sáng |
  | Editorial | Kiểu tạp chí, tiêu đề chữ có chân |
  | Pop | Viền đen dày, màu tươi |

  Ảnh minh hoạ cũng được vẽ theo phong cách đã chọn.
- **Số ảnh minh hoạ:** Default (tối đa 6) hoặc More (tối đa 12). Phần này chỉ chạy khi đã chọn model ở tab Image.

### Slide vẽ bằng HTML
- Slide giờ vẽ bằng HTML nên công thức LaTeX hiển thị đúng bằng KaTeX.
- **Bố cục:**
  - câu hỏi lớn, câu tuyên bố, khối code, công thức đứng riêng
  - một con số lớn hoặc nhiều con số
  - các bước dạng thẻ nối mũi tên, hoặc dạng dọc theo một đường thẳng
  - hai cột có huy hiệu VS, bảng, trích dẫn
  - hộp Tip / Warning / Think
  - trang chia chương với hai kiểu xen kẽ
- **Từ khoá tô sáng:** viết `==từ khoá==` thì từ đó được tô màu.
- **Icon trang trí:** AI chọn bộ icon theo chủ đề (dòng `Icons:`), slide hiện các icon mờ xung quanh.
- **Chống tràn chữ:** chữ tự thu nhỏ cho vừa slide.
- **Tải về:** PDF (mỗi slide một trang), PNG của slide đang xem, hoặc tất cả slide dạng PNG trong một file `.zip`. Nút tải `.pptx` đã bỏ.
- Slide và khung video không bôi đen được nữa.

### Lời thoại
- Prompt được viết lại theo văn phong video NotebookLM mẫu trong `D:\KNM`:
  - mở đầu bằng câu hỏi hoặc tình huống gây tò mò
  - nói ra trước điều người nghe đang thắc mắc
  - mỗi ý có một phép so sánh đời thường và một ví dụ chạy từng bước
  - nhắc lỗi hay mắc, có chút hài hước
  - kết bằng tóm tắt và một câu hỏi hướng tới
- **6 format podcast:** Deep Dive, Brief, Critique, Debate, Talk Show và Lesson. Mỗi format có số người nói và cách dẫn riêng.

### Độ ổn định
- **Dừng sớm:** lỗi mà thử lại cũng vô ích (key sai, hết credit) thì dừng ngay. Model giọng đọc bận (503 hoặc 429) thì thử lại vài lần rồi mới dừng.
- **Ảnh minh hoạ:** model ảnh hết credit thì app bỏ ảnh cho phần slide còn lại, slide và video vẫn làm tiếp.
- **Sửa JSON:** app tự sửa JSON khi model gõ ký tự xuống dòng hoặc dấu `\` sai trong chuỗi, thay vì báo lỗi.
- **Try again:** mục Studio bị lỗi có nút làm lại ngay tại chỗ. Podcast hoặc video đã có kịch bản thì chỉ đọc giọng lại, không viết lại kịch bản.

## 5. Kiểm thử

- Test tự động: server 212, client 98, tất cả đều qua.
- Đã kiểm tra trên app: bố cục slide mới, xuất PDF (15 trang), phụ đề, sub provider HeyGen sau khi chuyển đổi.
- Server đã tạo được một file MP4 thật bằng ffmpeg trong test.

## 6. Chưa kiểm tra / còn lại

- Chưa tạo video hay podcast nào bằng model thật với prompt mới, các format mới và các phong cách mới.
- Chưa thấy trên app: hộp tạo mới (thẻ chọn format và phong cách) và nút "Save video" xuất MP4.
- Chưa chạy thử tải tất cả slide dạng PNG (`.zip`).
- Chưa thử HeyGen với key thật trong lúc tạo podcast.
- `pnpm-workspace.yaml` vẫn còn chỗ chờ bạn quyết định có cho `@google/genai` và `protobufjs` chạy build script hay không.
- Chưa push lên `origin`.
