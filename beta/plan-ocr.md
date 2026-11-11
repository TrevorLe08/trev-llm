# Kế hoạch: đọc PDF scan (OCR) và lấy ảnh trong tài liệu

**Trạng thái (11/11/2026):** giai đoạn 1 và 2 đã làm (`server/src/rag/ocr.ts`, `ocr-lane.ts`, `images.ts`), giai đoạn 3 chưa. Tốc độ đo ngày 11/11/2026 trên Core 7 240H (16 luồng), 32 trang scan tiếng Việt ở 250 DPI: 4 luồng 0,54 s/trang, 8 luồng 0,41–0,47 s/trang (app dùng 8 từ ngày này), 12 luồng không nhanh hơn. 200 DPI không nhanh hơn mà chữ khác đi 8,6%.

Mục tiêu: sách scan (PDF không bôi đen được chữ) thành nguồn notebook đọc được, chạy trên máy, không tốn token; sau đó lấy
được ảnh trong tài liệu để xem. Làm theo 3 giai đoạn, mỗi giai đoạn xong thì kiểm tra rồi mới sang giai đoạn sau.

## Hiện trạng (trước kế hoạch này)

- PDF đọc bằng `unpdf` `extractText`: chỉ có lớp chữ sẵn có. PDF scan bị từ chối lúc tải lên ("no text found").
- Mỗi file tải lên tối đa **20 MB**: phần lớn sách scan 300 đến 1000 trang lớn hơn thế.
- Chữ lưu tối đa **500.000 ký tự** mỗi file (khoảng 200 đến 250 trang): phần sau của sách dài bị cắt mất.

## Giai đoạn 1: OCR bằng Tesseract, chạy nền (nguồn notebook) [xong]

| Quyết định | Chọn |
|---|---|
| Thư viện | `tesseract.js` 7.0.0, `@napi-rs/canvas` 1.0.13 (vẽ trang PDF thành ảnh qua `unpdf` `renderPageAsImage`), dữ liệu `@tesseract.js-data/vie` 1.0.0, ghim đúng phiên bản |
| Mạng | Không: dữ liệu ngôn ngữ lấy từ gói đã cài, không tải từ CDN lúc chạy |
| Ngôn ngữ | `vie` (đo trên trang Việt lẫn từ tiếng Anh: nhanh gấp đôi `vie+eng` và ít lỗi dấu hơn; sách thuần tiếng Anh đọc kém hơn một chút) |
| Tốc độ | 4 luồng song song (tùy số nhân máy), mỗi luồng là một thread riêng nên server không bị khựng. Đo trên máy này: khoảng 5 giây mỗi trang dày, 1000 trang khoảng 1,3 giờ |
| Phạm vi | Chỉ nguồn notebook (`POST /uploads?ocr=1`). File gắn vào chat thường vẫn báo lỗi như cũ, kèm gợi ý dùng notebook |
| PDF lẫn | Chỉ OCR các trang gần như không có chữ (dưới 20 ký tự); trang có chữ giữ nguyên |
| Giới hạn | PDF tối đa 300 MB, loại khác vẫn 20 MB. Chữ lưu tối đa 4 triệu ký tự; chữ file gắn vào tin nhắn chat vẫn cắt ở 500.000 ký tự để chat không nặng thêm |
| Chạy | Hàng đợi trong server, mỗi lúc một file, một worker Tesseract. Lưu từng trang ngay khi xong, nên tắt app rồi mở lại sẽ chạy tiếp từ trang dở |
| Xong | Ghép trang như `pdfText` (số trang giữ đúng cho trích dẫn), cập nhật chữ, vị trí trang, lập lại chỉ mục tìm kiếm |
| Chất lượng | Lưu độ tin cậy từng trang; trang dưới 60 được đếm là "đọc kém" (để giai đoạn 3 đọc lại) |
| Giao diện | Dòng nguồn hiện "Đang đọc bản scan 12/300" thay số token, lỗi thì hiện chữ đỏ, xong mà có trang đọc kém thì hiện cảnh báo nhỏ. Trang tự cập nhật trong lúc chạy |

Xong khi: tải một PDF chỉ có ảnh vào notebook, thấy tiến độ, xong thì chat và Studio đọc được chữ có dấu, trích dẫn đúng
trang; test tự động tạo PDF ảnh nhỏ và kiểm chữ đọc ra; đo được số giây mỗi trang trên máy này.

## Giai đoạn 2: lấy ảnh trong tài liệu (chỉ để xem, không gửi cho AI) [xong]

- Word, PowerPoint, Excel: ảnh trong thư mục `media/` của file zip (đã có `fflate`).
- PDF: `unpdf` `extractImages` từng trang, đổi sang PNG; bỏ ảnh nhỏ hơn 64 px (logo, gạch đầu dòng).
- PDF scan: mỗi trang là một ảnh nguyên trang, không tách riêng hình minh họa ở giai đoạn này.
- Lưu ảnh như một tệp tải lên (ảnh), gắn với nguồn và số trang; xem trong phần xem nguồn, mục "Ảnh".
- Sơ đồ vẽ bằng nét vector trong PDF không phải ảnh nên không lấy được (cần vẽ cả trang).

## Giai đoạn 3: đọc lại trang khó bằng model có thị giác (tùy chọn, tốn token)

- Chỉ các trang giai đoạn 1 đánh dấu đọc kém, bạn chọn đọc lại; hiện ước tính token trước khi chạy.
- Dùng provider và model đang chọn nếu nó nhìn được ảnh; model cloud thì ảnh trang được gửi ra ngoài (báo rõ).

## Chưa làm

OCR cho file gắn vào chat thường và tệp project, tách hình minh họa khỏi trang scan, PaddleOCR (cần Python).

Cách đọc nhanh hơn chưa thử: Tesseract cài trên máy thay cho bản WASM, OCR chạy trên GPU (PaddleOCR, RapidOCR), hoặc cho model có thị giác đọc trang (tốn token, gửi trang ra ngoài).
