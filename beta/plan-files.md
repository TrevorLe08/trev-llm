# Kế hoạch: AI tạo file Word, Excel, PowerPoint, PDF

**Trạng thái (11/11/2026):** giai đoạn 1 đến 3 và phần slide đẹp hơn đã làm (`server/src/chat/office.ts`, `slides.ts`, `projects.ts`). Giai đoạn 4 để sau, chỉ làm khi cần.

Mục tiêu: trong chat, AI tạo được file `.docx`, `.xlsx`, `.pptx`, `.pdf`. Người dùng xem trước và tải về được, chữ Việt
luôn đúng dấu. Model nhỏ cũng phải làm được. Làm theo 4 giai đoạn; xong giai đoạn nào thì kiểm tra rồi mới sang giai
đoạn sau.

## Hiện trạng (trước kế hoạch này)

- `project_create_file` (`server/src/chat/projects.ts`) chỉ tạo **file chữ** (`TEXT_EXT`), tối đa 500k ký tự. File được lưu
  thành attachment, `ai = 1`, và hiện trong `CreatedFiles`/`FileViewer`.
- Chat thường và chat notebook **không có** công cụ tạo file.
- Đã có sẵn:
  - `pptxgenjs` 4.0.1, cùng `layoutDeck`/`deckPptx`/`slidePng` trong `chat/slides.ts` (Studio slides).
  - `fflate`.
  - `officeText` và `pdfText` (`core/documents.ts`) để đọc chữ trong docx, pptx, xlsx và pdf.
- Route download của project luôn trả file về dạng tải xuống (attachment), nên không có file nào chạy được trong app.

## Cách làm chung

AI **không viết code** để tạo file (không python-docx, không chạy script), vì app không có sandbox. AI chỉ viết
**Markdown**, rồi server dựng file từ Markdown đó. Lý do chọn Markdown:

- Model nhỏ viết Markdown tốt hơn JSON nhiều.
- Chỉ cần một bộ parse cho cả 4 định dạng.
- Bản Markdown được lưu làm `text` của file. Nhờ vậy:
  - `FileViewer` hiện bản xem trước ngay;
  - `project_read`/`project_search` đọc lại được;
  - AI sửa file bằng cách viết bản mới, lưu thành bản sao bên cạnh như hiện nay.

Đuôi file quyết định định dạng: `bao-cao.docx`, `so-lieu.xlsx`… Vẫn dùng chung tool `project_create_file`; trường
`content` được hiểu theo đuôi file:

| Đuôi | Nội dung AI viết | Server dựng bằng |
|---|---|---|
| `.docx` | Markdown: tiêu đề, đoạn văn, **đậm**/*nghiêng*/`code`, danh sách, bảng, khối code, trích dẫn | `docx` 9.15.0 (MIT, phụ thuộc `fflate` có sẵn và `nanoid`) |
| `.pdf` | Markdown như docx | `pdfkit` 0.20.2 (MIT), font TTF có dấu Việt |
| `.xlsx` | Mỗi `## Tên sheet` kèm một bảng Markdown. Ô bắt đầu bằng `=` là công thức; số và ngày được nhận ra | Tự viết XML và nén bằng `fflate` (khoảng 150 dòng); không dùng `exceljs` (bản cuối 2023, kéo theo 9 gói cũ) |
| `.pptx` | Mỗi `## ` là một slide, `- ` là gạch đầu dòng, dòng `Note:` là lời người nói | `deckPptx` có sẵn trong `slides.ts` |

Parse Markdown: `marked` 18.1.2 (MIT, không phụ thuộc gói nào), chỉ dùng `marked.lexer`. Server chưa có bộ parse
Markdown nào.

## Giai đoạn 1: bộ dựng file (server, chưa nối vào chat) [xong]

Đã làm: `server/src/chat/office.ts` `renderFile(ext, markdown)`, test trong `office.test.ts`. Gói: `marked` 18.1.1,
`docx` 9.14.0 (lùi một bản để qua quy định tuổi gói của pnpm), `pdfkit` 0.20.2, `@expo-google-fonts/noto-sans` và
`noto-sans-mono` 0.4.2 (TTF đầy đủ, OFL). Ô xlsx có số 0 ở đầu hoặc hơn 15 chữ số giữ dạng chữ. Chưa mở thử bằng
Office (máy không có); PDF đã render ra ảnh và xem bằng mắt. Còn tắt: dòng bảng PDF cao hơn một trang không được chia.

- Tạo file mới `server/src/chat/office.ts` với hàm `renderFile(ext, markdown): Promise<Buffer>`. Định dạng lạ hoặc
  nội dung sai cấu trúc thì báo lỗi rõ ràng cho model (ví dụ "xlsx: mỗi sheet cần một bảng Markdown dưới `## Tên`").
- Font PDF: Noto Sans (OFL) đi kèm qua gói npm ghim phiên bản (thường, đậm, nghiêng; code dùng Noto Sans Mono nếu có),
  đọc từ `node_modules`, không commit file font vào repo.
- Giới hạn:
  - Giữ 500k ký tự như hiện nay.
  - xlsx: tối đa 50k ô.
  - pptx: tối đa 60 slide. Slide quá dài thì `layoutDeck` tự chia như Studio.
- Test, kiểm bằng cách đọc ngược lại bằng chính `officeText`/`pdfText`:
  - docx: có tiêu đề, bảng và chữ Việt;
  - xlsx: đúng tên sheet, công thức còn nguyên, số được lưu là số;
  - pptx: đúng số slide và có ghi chú;
  - pdf: chữ có dấu đọc ra đúng.
- Cửa kiểm tra: `pnpm test` xanh; mở file thử bằng LibreOffice hoặc Word nếu máy có, không có thì ghi lại là chưa
  kiểm được.

## Giai đoạn 2: nối vào chat của project [xong]

Đã làm: `project_create_file` tạo 4 định dạng (dựng trước khi lưu, lỗi không để lại gì), `FileViewer` xem trước
Markdown, pptx xem ảnh slide qua route `files/:id/slides/:n.png` (chỉ file AI tạo). Đã thử trong app demo: xem trước
pptx/xlsx, icon, tải về đúng file. Chưa thử với model thật xem nó có viết đúng dạng không.

- `createProjectFile` nhận thêm 4 đuôi này:
  - ghi file nhị phân vào `UPLOAD_DIR`;
  - `mime` lấy theo `OFFICE_MIME` hoặc `application/pdf`;
  - `text` là bản Markdown gốc;
  - `size` là kích thước file thật.
  Đuôi chữ vẫn chạy như cũ.
- Sửa mô tả tool và câu nhắc trong `projectContext`: thêm một dòng cho mỗi định dạng (cách viết sheet, slide, công
  thức), giữ ngắn để tốn ít token.
- Client:
  - `FileViewer` hiện bản Markdown đã render cho 4 đuôi này. Riêng pptx thì hiện ảnh các slide bằng `slidePng`, cần
    thêm một route ảnh slide cho file project.
  - Nút Download tải đúng file nhị phân.
  - `CreatedFiles` hiện icon đúng loại file (`fileIconUrl` có sẵn).
- Cửa kiểm tra: chạy demo với model giả, nhờ AI tạo cả 4 loại, rồi kiểm tra xem trước, tải về và kích thước file.

## Giai đoạn 3: chat thường và notebook [xong]

Đã làm:
- `create_file` (`chat/files.ts`) trong chat thường và chat notebook. File được lưu vào `attachments_json` của câu trả lời, tải qua
  `GET /uploads/:id/download`, xóa cùng chat. File tạo trong notebook có thêm mục `## Sources` cho các `[n]` (với xlsx là một sheet).
- Studio: báo cáo có nút Word/PDF; bảng có Excel/Word/PDF; thẻ ghi nhớ có "Download as Excel". File dựng qua
  `POST /uploads/render`, không lưu lại.
- Test chạy cả lượt chat với model giả.

Chưa có: xem trước file trong chat thường (chỉ tải về được); quiz chưa xuất file được.

- Chat thường: thêm tool `create_file`, cùng bộ dựng file.
  - File lưu thành attachment của tin trả lời (`ToolCall.file` như hiện nay), tải qua một route download mới ở
    `uploads`.
  - Bật mặc định, không cần bật trong "Tools".
- Notebook:
  - Các output Studio dạng chữ (báo cáo, bảng, thẻ ghi nhớ) có thêm nút "Tải .docx / .pdf / .xlsx", dựng từ nội dung
    đã có, không tốn token.
  - Chat notebook có tool `create_file`, kèm trích dẫn `[n]` chuyển thành chú thích nguồn ở cuối file.
- Cửa kiểm tra: demo cả hai nơi; các test cũ vẫn xanh.

## Slide đẹp hơn, hướng 1: theme, bố cục tự chọn, icon [xong]

- 4 theme: `ocean`, `forest`, `sunset`, `midnight`. AI chọn bằng dòng `Theme: …`; nếu không có thì app chọn theo tiêu đề.
- Bố cục tự nhận theo Markdown:

  | Markdown | Bố cục |
  |---|---|
  | `##` không có nội dung | slide chuyển chương |
  | 2 đến 4 gạch đầu dòng ngắn | thẻ |
  | Danh sách đánh số | các bước |
  | `> trích dẫn` | trích dẫn |
  | `- **95%** …` | con số lớn |
  | Hai đề mục `###` | hai cột |
  | Bảng | bảng |

  Slide của Studio giờ dùng chung một cách viết với project: model trả JSON `{title, markdown}`, phần markdown viết
  theo `SLIDES_FORMAT` và được đọc bằng cùng hàm `markdownDeck`. Vì vậy Studio có đủ theme, bố cục, icon, tự chia danh sách
  dài và các quy ước 7x6. Bộ slide Studio tạo từ trước (dạng JSON cũ) vẫn mở được.
- Icon: 30 icon lucide (`server/src/chat/slide-icons.json`, tạo bằng `client/scripts/slide-icons.mjs`), vẽ bằng canvas cho cả ảnh xem trước lẫn pptx.

Quy ước soạn slide đã áp dụng:
- Cỡ chữ: tiêu đề tối thiểu 28pt, nội dung khoảng 24pt (danh sách tối thiểu 20pt), cả bộ slide chỉ dùng một font.
- Danh sách quá 6 ý tự chia sang slide `(1/2)`, `(2/2)`.
- Màu chữ đạt độ tương phản WCAG AA 4,5:1 ở mọi theme (có test kiểm tra).
- AI được nhắc: slide đầu nêu mục tiêu/vấn đề, slide cuối kết luận; mỗi slide một ý; quy tắc 7x6; ý chi tiết để vào `Note:`. Gạch đầu dòng của Studio tối đa 100 ký tự.

Chưa làm: chữ đậm/màu để nhấn mạnh bên trong một gạch đầu dòng; hướng 2 (biểu đồ thật, có chú thích); hướng 3 (ảnh thật từ tài liệu). Chưa mở thử bằng PowerPoint.

## Giai đoạn 4 (để sau, chỉ làm khi bạn cần)

- Chèn ảnh của project hoặc ảnh lấy từ tài liệu (OCR giai đoạn 2) vào docx, pdf và pptx.
- Biểu đồ trong xlsx/pptx (cột, đường, tròn) từ một bảng số.
- Công thức toán (KaTeX) trong docx/pdf; hiện tại các công thức này được ghi thành chữ thường.
- Sửa thẳng file có sẵn (ví dụ thêm cột vào xlsx người dùng tải lên); hiện tại chỉ tạo bản mới.

## Bỏ qua có chủ đích

- Định dạng khác (`.odt`, `.rtf`, `.epub`): làm thêm sau rất rẻ nếu cần, vì `docx` và `pdfkit` đã đủ cho phần lớn nhu cầu.
- Mẫu (template) công ty, theme tuỳ chỉnh: mỗi định dạng có một kiểu mặc định gọn và dễ đọc.
- Cho AI chạy code (python-docx, openpyxl): không làm khi chưa có sandbox.

## Đã chọn

1. **Font PDF:** đi kèm Noto Sans (gói npm ghim phiên bản), máy nào cũng như nhau; không dùng font của Windows.
2. **Tool tạo file trong chat thường:** bật mặc định (chỉ thêm file mới, không đụng gì có sẵn).
3. **Người làm:** subagent Sonnet làm từng giai đoạn, mình kiểm tra và giám sát.
