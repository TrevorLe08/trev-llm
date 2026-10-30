# Intelligent UI (GPT-6) và kế hoạch áp dụng cho Trev AI

- **Ngày viết:** 21/10/2026 (thứ Tư).
- **Trạng thái (30/10/2026):** **đã làm**, rộng hơn bản v1 ở dưới: khối ```` ```ui ```` với khoảng 15 loại (`client/src/components/ui-intelligent/`, prompt ở `server/src/chat/ui-blocks.ts`), bật tắt trong Personalization, nút chỉ điền ô chat và chỉ ở câu trả lời mới nhất. Khác kế hoạch: khối Địa điểm có link OpenStreetMap.
- **Cách đọc:** phần 1 là sự kiện bên ngoài (có thể đã lỗi thời, xem ngày). Phần 2 trở đi là ý tưởng của mình cho app, đọc phần 4 trước nếu chỉ muốn biết sẽ làm gì.

## 1. Nghiên cứu: Intelligent UI là gì

### Tóm tắt
Ngày 7/10/2026 OpenAI ra mắt GPT-6 trong ChatGPT kèm **Intelligent UI**: câu trả lời không chỉ là chữ mà có thể gồm **biểu đồ, hình, nút bấm, form, công cụ nhỏ** hiện ngay trong khung chat. Model tự quyết khi nào dùng giao diện, khi nào chữ là đủ.

### Những điều được xác nhận (từ thông báo của OpenAI, qua nhiều bài báo trích lại)
- Gói trả phí có từ 7/10, Free và Go từ 8/10/2026. Trả phí chạy **GPT-6 Sol**, Free và Go chạy **GPT-6 Luna**. Enterprise phụ thuộc cài đặt của admin.
- Chỉ ở tab **Chat** (Work và Codex không đổi). Theo một nguồn thứ cấp: bản desktop cũ chưa hỗ trợ, mức reasoning "Pro" không dùng được.
- Giao diện **hiện dần khi câu trả lời còn đang sinh**, không đợi sinh xong.
- OpenAI nói họ dùng "một thư viện thành phần dựng sẵn, hiển thị được dần dần" cùng một "bộ biên dịch" chạy song song với model. Model được huấn luyện về bố cục, hình ảnh, tương tác, và cả việc **biết khi nào chỉ cần chữ**.
- OpenAI tự đo: GPT-6 Instant bắt đầu trả lời nhanh hơn 44% so với GPT-5.6 Instant ở câu hỏi cần tìm web.
- Người dùng có thể giảm bớt phần hình ảnh (theo TechCrunch, qua bài phân tích).

### Chưa công bố (đừng coi là đã biết)
- Định dạng trung gian model xuất ra (JSON, một DSL hay JSX bị ràng buộc).
- Bộ biên dịch có kiểm tra và từ chối cây thành phần sai không.
- Thành phần có được mở link, gọi mạng hay tự gửi tin vào chat không.
- System card không có đánh giá an toàn riêng cho giao diện do model sinh.
- **Có nằm trong API hay Apps SDK không:** không tìm thấy thông tin. Cần xem tài liệu nhà phát triển của OpenAI.

### Mâu thuẫn giữa các nguồn
- Tên: có nguồn nói Sol/Luna (ChatGPT, tháng 10), nguồn khác nói **GPT-6 Astra** ra mắt 3/9/2026 cho doanh nghiệp trong chương trình Daybreak (10 USD / 50 USD mỗi triệu token vào/ra). Có vẻ là hai đợt khác nhau, **chưa xác nhận**.
- Ngày: một blog ghi mục help center ngày 9/10; thông báo và hầu hết bài báo dùng 7/10.
- Bị loại vì không đáng tin hoặc mâu thuẫn: emergent.sh ("nhanh hơn 43%", "bố cục tùy từng người dùng", không có trong thông báo); hayes-news-network.lovable.app (nói GPT-6 ra mắt tháng 5/2026 với context 10 triệu token).

### Bốn hướng làm "generative UI" (bài phân tích của redreamality, 8/10/2026)
| # | Hướng | Ai viết code giao diện | Ví dụ | Được | Mất |
|---|---|---|---|---|---|
| 1 | **Danh mục thành phần + biên dịch** | Dev (viết sẵn); model chỉ mô tả | A2UI của Google | Nhất quán, app kiểm soát giao diện, dễ kiểm tra | Bị giới hạn bởi danh mục (phải đánh phiên bản như API) |
| 2 | **Model viết code, chạy trong sandbox** | Model (HTML/JS/React trong iframe) | Claude Artifacts | Linh hoạt nhất | An toàn phụ thuộc hoàn toàn vào sandbox và CSP |
| 3 | **Dịch vụ bên thứ ba mang UI riêng** | Dịch vụ ngoài (`ui://`, iframe khác origin) | MCP Apps, Apps SDK | Mở rộng được | Phải tin dịch vụ; UI vẫn có thể hiển thị nội dung gây hiểu lầm |
| 4 | **Thành phần dev viết, model quyết khi nào dùng** | Dev | Vercel AI SDK | Dễ đoán, dễ duyệt | Ít linh hoạt nhất |

Tác giả đoán (và nói rõ là đoán) Intelligent UI gần hướng 1 nhất.

### Rủi ro cần nhớ
- Mỗi **nút, link, form, ảnh** là một lối có thể rò dữ liệu hoặc lừa người dùng (nút giấu địa chỉ đích, form thu thập thông tin, thành phần tự gửi tin "như người dùng").
- Thành phần có thể mang nội dung do kẻ tấn công cài vào tài liệu/trang web mà model đã đọc (prompt injection).
- OpenAI báo chống chèn lệnh gián tiếp khoảng 95–97%, tức là vẫn có vài trường hợp lọt trong 100 lần thử.
- Nghiên cứu học thuật (CHI 2025 và 2026) cho thấy giao diện do AI sinh ra thường có thiết kế gây hiểu lầm (một nghiên cứu: 55,8% trong 1.080 thành phần thương mại điện tử). Chưa nghiên cứu nào đo riêng Intelligent UI.
- Thành phần mâu thuẫn nhau (ví dụ máy tính và lịch nấu ăn dùng hai lượng khác nhau).

### Nguồn
- OpenAI, "GPT-6 for everyone": https://openai.com/index/gpt-6-for-everyone/ (khi nghiên cứu mở bị 403, chỉ đọc qua kết quả tìm kiếm).
- Unite.AI: https://www.unite.ai/?p=481522
- NYU Shanghai RITS: https://rits.shanghai.nyu.edu/ai/openai-brings-gpt-6-and-intelligent-ui-to-chatgpt/ (qua kết quả tìm kiếm).
- VKTR: https://www.vktr.com/ai-platforms/openai-brings-gpt6-to-all-chatgpt-users-with-interactive-intelligent-ui/
- redreamality, phân tích kỹ thuật (đã đọc toàn bài, ngày 8/10/2026): https://redreamality.com/blog/gpt-6-intelligent-ui-generative-ui-survey/
- Bloomberg Government về GPT-6 Astra: https://news.bgov.com/artificial-intelligence/openai-rolls-out-gpt-6-astra-model-with-cyber-guardrails-1 (qua kết quả tìm kiếm).

## 2. Vì sao hợp với Trev AI

Trev AI chat với **nhiều model khác nhau** (OpenAI, Gemini, Claude, 9router, local). Ta không có model tự được huấn luyện để sinh UI, nên không thể làm như OpenAI. Nhưng hướng 1/4 (model chỉ **mô tả** bằng dữ liệu, app tự **vẽ** bằng thành phần đã viết sẵn) làm được với mọi model biết xuất JSON, và an toàn hơn hướng 2 (model viết code).

App đã có sẵn nền: Markdown render từng tin (`client/src/components/chat/Markdown.tsx`, có `CodeBlock` riêng theo ngôn ngữ của khối code), và tư duy bảo mật tương tự (ảnh từ trang ngoài chỉ tải khi bấm, xem `client/src/lib/images.ts`).

## 3. Phạm vi đề xuất

**Làm (v1):** khối tương tác `trev-ui` với vài thành phần: **nút gợi ý (choices)** và **form nhỏ**. Không thêm thư viện mới.

**Không làm (v1):**
- Không cho model viết code chạy (hướng 2).
- Không có link, ảnh, gọi mạng, hay "gửi tin tự động" trong thành phần.
- Biểu đồ để v2 (app chưa có thư viện biểu đồ; bảng và sơ đồ đã dùng được qua Markdown và khối code).

## 4. Cách áp dụng, chi tiết

### 4.1 Định dạng model xuất ra
Một khối code Markdown có ngôn ngữ `trev-ui`, bên trong là **một đối tượng JSON** (một thành phần mỗi khối):

````text
```trev-ui
{"type":"choices","prompt":"Bạn muốn đi tiếp hướng nào?","options":[
  {"label":"Giải thích kỹ hơn","text":"Hãy giải thích kỹ hơn phần vừa rồi."},
  {"label":"Cho ví dụ","text":"Cho mình một ví dụ cụ thể."}
]}
```
````

````text
```trev-ui
{"type":"form","title":"Lên kế hoạch chuyến đi","fields":[
  {"name":"city","label":"Thành phố","kind":"text"},
  {"name":"days","label":"Số ngày","kind":"number","min":1,"max":30},
  {"name":"style","label":"Phong cách","kind":"select","options":["Nghỉ dưỡng","Khám phá","Ăn uống"]}
],"submit":"Lên kế hoạch","template":"Lên kế hoạch đi {city} trong {days} ngày, phong cách {style}."}
```
````

Vì sao khối code Markdown: mọi model đều biết xuất nó; chuyện chưa vẽ được (model yếu, JSON sai) tự rơi về khối code thường nên **không bao giờ mất nội dung**; lịch sử chat vẫn là Markdown thuần, xuất/nhập không đổi.

### 4.2 Danh mục thành phần v1 (phải đánh phiên bản như một API)
| `type` | Trường | Giới hạn gợi ý |
|---|---|---|
| `choices` | `prompt?` chuỗi, `options[]` gồm `label` và `text` | tối đa 6 lựa chọn; `label` ≤ 60, `text` ≤ 500 ký tự |
| `form` | `title?`, `fields[]` (`name`, `label`, `kind`: `text` / `number` / `select` / `checkbox`), `submit`, `template` | tối đa 8 trường; `template` chỉ dùng `{name}` của chính form; ≤ 1000 ký tự |

Mọi chuỗi hiển thị là **chữ thuần** (không Markdown, không HTML). Trường lạ thì bỏ qua; `type` lạ hoặc sai kiểu thì toàn khối rơi về khối code thường.

### 4.3 Hành vi khi người dùng bấm (quy tắc quan trọng nhất)
- Bấm một lựa chọn hoặc gửi form **chỉ điền vào ô chat**, người dùng tự nhấn Enter. **Không bao giờ tự gửi.** Lý do: nếu khối bị chèn từ tài liệu/trang web độc hại, nó không thể "nói thay người dùng".
- Nút hiển thị `label` nhưng rê chuột (hoặc bấm) cho thấy **đúng đoạn `text` sẽ được điền**.
- Chỉ tương tác được ở **tin trả lời cuối cùng** và khi không đang sinh; tin cũ hiển thị mờ, chỉ đọc.
- Điền vào ô chat cần một chỗ chung: thêm vào store (`client/src/state/store.ts`) một giá trị `draft` mà `Composer` (`client/src/components/chat/Composer.tsx`) đọc và áp vào ô nhập, rồi xóa. (Composer hiện giữ chữ trong `useState`, nên đây là thay đổi nhỏ có thật cần làm.)

### 4.4 Chỗ sửa trong code
**Server (bảo model dùng khối này, tùy chọn bật tắt):**
1. `server/src/chat/schema.ts`: thêm vào `Style` một lựa chọn, ví dụ `interactive: z.boolean()`.
2. `server/src/chat/context.ts`, hàm `styleGuide()`: khi `interactive` bật, thêm đoạn prompt (tiếng Anh, vì là lời cho model) mô tả định dạng ở 4.1, danh mục ở 4.2, và nhắc: *chỉ dùng khi thật sự giúp; mặc định trả lời bằng chữ; một khối mỗi tin; không tự tạo link*. Dự kiến thêm khoảng 300–500 token cho mỗi tin khi bật (hiện trong panel Context ở dòng System prompt).
3. Mặc định **tắt**. Model local nhỏ thường làm sai JSON; app vẫn ổn nhờ rơi về khối code.

**Client:**
1. `client/src/components/profile/Personalization.tsx`: thêm một công tắc "Interactive blocks" (cạnh "Visual answers").
2. File mới `client/src/lib/ui-blocks.ts`: `parseUiBlock(text) → { ok: true, block } | { ok: false }`, kiểm tra thủ công theo 4.2 (client chưa có zod; không thêm thư viện chỉ vì việc này). Kèm `ui-blocks.test.ts` (JSON hợp lệ, thiếu trường, quá giới hạn, trường lạ, `template` có `{x}` không tồn tại).
3. File mới `client/src/components/chat/UiBlock.tsx`: vẽ `choices` và `form` bằng các thành phần UI có sẵn (`Button`, `Input`, `Select`, `Switch`, `Label`).
4. `client/src/components/chat/Markdown.tsx`, hàm `CodeBlock`: nếu `lang === 'trev-ui'` và `parseUiBlock` thành công thì trả `<UiBlock>`, ngược lại giữ nguyên đường cũ.
5. Khi đang stream và khối chưa đóng, Markdown coi nó là khối code chưa hoàn chỉnh. Cách đơn giản v1: hiện khối code như hiện nay cho tới khi đóng khối rồi mới chuyển thành thành phần; nếu thấy giật thì thêm khung chờ.

### 4.5 Quy tắc bảo mật (kiểm tra trước khi coi là xong)
- [ ] Không có trường nào chứa URL, và không render link/ảnh/HTML từ khối.
- [ ] Mọi chuỗi qua React text (không `dangerouslySetInnerHTML`).
- [ ] Không có hành động tự gửi tin; chỉ điền ô chat.
- [ ] Giới hạn số phần tử và độ dài (4.2); vượt thì rơi về khối code.
- [ ] Tin cũ không tương tác được.
- [ ] Công tắc tắt thì app y như hiện tại (khối `trev-ui` vẫn hiện như khối code).
- [ ] Giá trị nhập trong form chỉ nằm trong ô chat, không lưu ở nơi nào khác.

### 4.6 Các bước làm, theo thứ tự
1. `ui-blocks.ts` + test (thuần hàm, không cần giao diện).
2. `draft` trong store + `Composer` áp `draft`.
3. `UiBlock.tsx` + nối vào `CodeBlock`.
4. Công tắc Personalization + prompt trong `styleGuide()` + test cho `styleGuide`.
5. Thử với 2–3 model thật (OpenAI/Gemini/Claude và một model local) bằng vài câu hỏi hợp (lên kế hoạch, so sánh, chọn bước tiếp) và vài câu không hợp (chào hỏi) để xem model có lạm dụng không.
6. Cập nhật trang Help (`client/src/components/help/guides.ts`, phần "Cá nhân hóa") và README.

### 4.7 Tiêu chí hoàn thành
`pnpm test` và `pnpm build` qua; khối hợp lệ vẽ được ở cả sáng/tối; khối sai rơi về khối code; bấm nút điền đúng chữ vào ô chat và **không gửi**; bật/tắt công tắc làm đổi prompt trong panel Context.

## 5. Câu hỏi còn mở
- Có cần thêm thành phần `chart`/`table` tương tác ở v2? (Cần quyết định thư viện hoặc tự vẽ SVG.)
- Có cho bấm một lựa chọn là gửi luôn (không qua ô chat) nếu người dùng bật riêng? Hiện đề xuất **không**, vì lý do bảo mật.
- Prompt chỉ cho model làm khi nào nên dùng khối, hay để nó tự quyết? OpenAI huấn luyện riêng việc "biết khi nào chỉ cần chữ"; ta chỉ có prompt nên dễ bị lạm dụng, cần thử ở bước 4.6-5.
- Theo dõi: OpenAI có đưa Intelligent UI vào API hoặc Apps SDK không (khi đó cân nhắc hướng 3 hoặc dùng trực tiếp).
