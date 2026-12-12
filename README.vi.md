<a id="readme-top"></a>
<div align="center">
<img src="assets/logo.png" alt="Trev LLM" width="96" height="96">

<h1>Trev LLM</h1>

<p><strong>Trợ lý học tập dùng AI, chạy ngay trên máy của bạn.</strong><br>
Hỏi giáo trình và nhận câu trả lời có trích dẫn, biến tài liệu thành flashcard, quiz, sơ đồ tư duy và bài giảng có giọng đọc,<br>
giao việc học nhiều bước cho agent, bằng model chạy trên máy hoặc model cloud bạn chọn.</p>

<p>
<a href="#bắt-đầu">Bắt đầu</a> ·
<a href="#tính-năng">Tính năng</a> ·
<a href="#cách-dùng">Cách dùng</a> ·
<a href="README.md">English</a>
</p>

<p>
<img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green">
<img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white">
<img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
<img alt="pnpm" src="https://img.shields.io/badge/pnpm-F69220?logo=pnpm&logoColor=white">
<img alt="Đã chạy trên Windows 11" src="https://img.shields.io/badge/tested%20on-Windows%2011-0078D4">
</p>

</div>

<details>
<summary><strong>Mục lục</strong></summary>

- [Giới thiệu](#giới-thiệu)
- [Tính năng](#tính-năng)
- [Công nghệ](#công-nghệ)
- [Bắt đầu](#bắt-đầu)
- [Cách dùng](#cách-dùng)
  - [Nối với model](#nối-với-model)
  - [Model chạy trên máy bằng llama.cpp](#model-chạy-trên-máy-bằng-llamacpp)
  - [Notebooks](#notebooks)
  - [Agent](#agent)
  - [Trevs (project)](#trevs-project)
  - [Ảnh và giọng đọc](#ảnh-và-giọng-đọc)
  - [MCP, skill và /compact](#mcp-skill-và-compact)
- [Riêng tư](#riêng-tư)
- [Cấu trúc dự án](#cấu-trúc-dự-án)
- [Lộ trình](#lộ-trình)
- [Đóng góp](#đóng-góp)
- [Giấy phép](#giấy-phép)
- [Lời cảm ơn](#lời-cảm-ơn)

</details>

## Giới thiệu

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/chat-dark.png">
  <img alt="Một cuộc chat trong Trev LLM" src="client/public/help-img/chat-light.png">
</picture>

**Trev LLM là dự án dùng AI để phục vụ việc học.** Bạn đưa tài liệu vào: giáo trình, slide bài giảng, đề cương, phiếu bài tập, sách scan. Trev LLM đọc chúng và giúp bạn học từ chúng:

- Trả lời câu hỏi **từ chính tài liệu của bạn, có trích dẫn** tới số trang, để bạn mở nguồn ra kiểm lại.
- Làm **đồ ôn tập** từ tài liệu: study guide, flashcard, quiz, sơ đồ tư duy, slide, infographic, **podcast** có giọng đọc dạng bài giảng hay trò chuyện, và **video** có thuyết minh.
- Giúp bạn **lập kế hoạch học và theo dõi nó**, ghi lại lỗi sai để ôn, và cùng bạn giải bài tập.
- Chạy được **hoàn toàn trên máy** bằng model local, để tài liệu và câu hỏi không ra khỏi máy.

Đây là một web app chạy trên chính máy bạn (server Node.js và trang React), mở trong cửa sổ riêng. App không tự mang theo model: bạn nối nó với model mình muốn, từ llama.cpp chạy trên GPU tới OpenAI, Gemini, Claude, OpenRouter hay cổng trung gian như 9router.

> AI có thể sai. Hãy dùng trích dẫn để kiểm lại, nhất là trước khi thi.

<p align="right">(<a href="#readme-top">lên đầu trang</a>)</p>

## Tính năng

| | |
|---|---|
| 📚 **Notebooks** | Không gian học kiểu NotebookLM: tối đa 300 nguồn (PDF, Word, PowerPoint, Excel, text, ảnh), trả lời có trích dẫn số trang được đối chiếu với đoạn nguồn, tìm theo từ khóa và theo nghĩa, tóm tắt cả cuốn sách, tìm nguồn mới trên web hoặc trong cơ sở dữ liệu học thuật |
| 🔎 **Sách scan** | PDF scan được đọc bằng OCR ngay trên máy (Tesseract), nhiều trang cùng lúc, không tốn token |
| 🧠 **Studio** | Study guide (kèm tóm tắt, ý chính, FAQ và bảng), flashcard, quiz (có chế độ Extend viết bài tập mới), sơ đồ tư duy, infographic (11 style, từ gọn tới chi tiết), slide (10 kiểu, Presenter hoặc Detailed, trình chiếu toàn màn hình, sửa riêng từng slide), podcast, cùng bảng so sánh và báo cáo nghiên cứu trên nhiều nguồn |
| 🎬 **Video** | Video giảng giải có thuyết minh, xuất MP4: slide theo 10 kiểu kèm ảnh minh hoạ, một người đọc, từ Brief (~1 phút) tới Long (~9 phút), các slide chuyển cảnh mờ dần sang nhau; ffmpeg ghép ngay trên máy trong vài giây |
| 🎧 **Podcast** | Sáu dạng (deep dive, tóm tắt nhanh, phê bình, tranh luận, talk show, bài giảng) với 1–4 giọng, từ ngắn tới dài, đọc bằng giọng Edge miễn phí hoặc giọng Gemini, OpenAI; trình phát có sóng âm và kịch bản bên cạnh |
| 🤖 **Agent** | Làm việc nhiều bước trong các project cục bộ nhiều thư mục (đọc, sửa file, chạy lệnh và dev server ở nền, đọc và lướt web, xem lại mọi thay đổi dạng diff, Undo cả lượt, một bước hay từng file, làm trong git worktree rồi commit, push hay mở PR), trên các notebook (ghi chú, kế hoạch học, mục Studio) hoặc ngay trong app, có mức duyệt, trình duyệt xem trực tiếp, trích dẫn notebook bấm được, subagent chạy bằng model của lượt hoặc model bạn chỉ định, và **Ultracode** dùng worker subagent song song |
| 🗂️ **Trevs** | Project có hướng dẫn và file nguồn riêng, nơi AI tạo file Word, Excel, PowerPoint, PDF, slide HTML và web app nhỏ; file có phiên bản, mở cạnh chat và sửa được ngay tại chỗ (văn bản, ô, slide) hoặc nhờ AI |
| 🧩 **Giao diện thông minh** | Biểu đồ, máy tính, checklist, mốc thời gian, so sánh, form, bộ flashcard và quiz theo cấp độ, vẽ ngay trong chat |
| 🖼️ **Tạo ảnh** | AI vẽ và sửa ảnh trong chat, Trev và Agent |
| 🔌 **Mọi loại model** | Provider OpenAI-compatible, Anthropic-compatible (Messages API, có prompt caching) và Google SDK (Gemini); llama.cpp do app tự bật; Auto chọn model cho từng tin nhắn |
| 📝 **Ghi chú** | Trình soạn ghi chú trong notebook: menu `/`, phím tắt Markdown, thanh công cụ khi bôi đen, trích dẫn dạng nhãn bấm mở đoạn nguồn, chế độ xem Markdown gốc và tự lưu |
| 🔒 **Riêng tư** | Mỗi provider gắn nhãn Local, Cloud hay Paid, chế độ Local only chặn cloud, khóa app tùy chọn, và dòng dưới ô chat cho biết tin nhắn đi đâu |
| 💸 **Chi phí và giới hạn** | Mọi lần gọi model kèm token và tiền, biểu đồ theo thời gian, tách theo model, provider, việc hay chế độ chat; giá gõ thẳng trong bảng Models; API key trả phí có hạn mức token mỗi ngày, giới hạn cho agent, hỏi trước prompt lớn và chặn vòng lặp |
| 🎨 **Giao diện** | Theme graphite dịu mắt với một màu nhấn và font Geist, sáng và tối, panel bên mờ kiểu kính; tự chọn bảng màu, font và ảnh hoặc video nền chạy lặp; kèm bé mèo chuối động tuỳ chọn ngồi trên thanh chat; **Lite mode** cho máy yếu |
| 🌐 **Hai ngôn ngữ** | Trang Help có sẵn trong app, 17 hướng dẫn kèm hình, bằng tiếng Việt và tiếng Anh |

## Có gì mới ở 1.6.2

- **Subagent chạy nền:** subagent làm việc ngầm trong khi agent tiếp tục các việc độc lập khác, rồi gửi báo cáo về như tin nhắn trước bước kế tiếp. Khi không còn việc gì khác để làm, agent tự tạm chờ gọn gàng (**Waiting for subagents…**) tới khi có báo cáo — hoặc tỉnh dậy ngay nếu bạn nhắn xen bằng **Ctrl + Enter**. Bấm **Stop this subagent** hiện **Stopping…**, huỷ ngay cả các bước đang chờ duyệt mà lượt chạy chính vẫn tiếp tục; cập nhật của subagent chạy nền được vá đúng vào vòng gọi ban đầu.
- **Mascot pet trên thanh chat:** bé mèo chuối Trev ngồi động (8 fps) trên mép thanh chat với sáu trạng thái (idle, blink, thinking, working, happy, sleepy), phản ứng khi bạn gõ, khi AI nghĩ/làm/xong, lúc rảnh hoặc khi bấm vào để cưng; tự dừng ở **Lite mode** và chế độ giảm chuyển động, bật tắt ở **Menu `+`** hoặc **Settings → Appearance**.

## Có gì mới ở 1.6.1

- **Gõ khi agent đang làm:** **Enter** đưa tin vào hàng chờ (tối đa 5), gửi khi lượt chạy xong, với → để gửi ngay, ✏ để sửa, 🗑 để xoá; **Ctrl + Enter** nói ngay với agent, tin hiện lên liền cho tới khi agent đọc nó trước bước kế tiếp.
- **Nhiều model subagent:** đặt nhiều model ở **Models → Agent → Subagents** (**Add as another one**), agent tự chọn một cho mỗi việc, model rẻ để đọc, model mạnh cho việc sửa khó.
- **Theo dõi được subagent:** agent giao thêm việc được cho subagent đã báo cáo (nó vẫn nhớ những gì đã đọc), đóng những subagent không cần nữa, và bạn dừng được một subagent mà lượt chạy vẫn tiếp tục. Mỗi subagent hiện token, tiền và context đầy bao nhiêu; việc giao dài được thu gọn.
- **Tính tiền đúng, cập nhật liền:** mỗi request tính theo giá model của chính nó (subagent theo giá subagent, không theo model chính), tab **Cost** và panel Info tăng dần trong lúc chạy. Studio tính cả tiền ảnh và video.
- **Thông báo:** thông báo hệ thống kèm tiếng báo ngắn khi lượt agent xong, hỏi bạn hoặc chờ bạn duyệt trong lúc bạn ở chỗ khác, cả trên trình duyệt và app desktop; tắt ở **Settings → Appearance**.
- **Ít bị dừng hơn:** nâng hạn mức token trong ngày giữa chừng thì có hiệu lực ngay; sau "chạy tiếp" subagent vẫn giữ tool; giọng Gemini chờ hết giới hạn mỗi phút rồi thử lại.
- **Giao diện gọn hơn:** dòng các bước ghi "Asked 3 subagents" thay vì "Searched once", dải trên ô chat giữ hai tab subagent và gom phần còn lại vào **+N**, hai panel bên đồng màu khi có video nền, chữ trong artifact hết bị đổ bóng, Skills và MCP nằm trên một thẻ.
- Sửa lỗi ở chat, notebook, Studio, trình duyệt của agent, tìm trong tài liệu và Trev.

## Có gì mới ở 1.6.0

- **Mười phong cách slide:** Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint và Chalk, dùng cho slide và video của Studio, file .pptx tải về và file PowerPoint do AI làm. Deck làm bằng phong cách cũ mở bằng phong cách gần nhất.
- **Bố cục slide mới:** ngoài thẻ, các bước, trích dẫn, số lớn, các cột và bảng, một slide có thể là mục lục, dòng thời gian, lộ trình, vòng lặp, các tầng, sơ đồ tỏa tia, cây, ma trận 2×2, biểu đồ cột, các phần của một tổng thể, bento, lưới icon, trước/sau, Venn, quiz, một con số lớn, ảnh tràn slide hoặc một hàng ảnh. Code có thể kèm ghi chú bên cạnh, tô sáng đúng dòng; ô bảng hiện dấu ✓ và ✗. AI chọn bố cục hợp với từng slide.
- **File .pptx thật sự:** deck tải về vẽ đúng các phong cách và bố cục đó bằng shape của PowerPoint, sửa được (đường, mũi tên, thẻ bo góc), kèm ảnh của slide.
- **Infographic dùng cùng mười phong cách**, chọn trong Studio hoặc để AI chọn, đổi được sau khi tạo trên thanh công cụ; poster cũ mở bằng phong cách gần nhất.
- **Video mượt hơn:** hết tiếng click ở cuối mỗi đoạn đọc, phụ đề chạy theo giọng đọc, ảnh lấp đầy chỗ của nó.
- **Subagent chỉ khi bạn nhờ:** agent dùng subagent khi tin nhắn nhờ dùng (hoặc gọi tên **Subagent model**, "để DeepSeek code phần client"), và mọi lượt có subagent đều giao được việc sửa file cho chúng, với cùng khoá và thẻ duyệt như Ultracode. **Models → Agent** có bộ chọn riêng cho **Planning** và **Subagents**.
- **Artifact của Trev rộng hơn:** chiếm 60% cửa sổ và kéo rộng hẹp được; bấm đúp để trả lại như cũ.
- Ô chat không còn hiện banner bảo vệ API trả phí và hạn mức trong ngày.

## Có gì mới ở 1.5.1

- **Video:** vai trò **Video** mới (**Models → Video**) tạo clip ngắn bằng Gemini Omni (key Google) hoặc model video của 9Router/xAI, dài 3 đến 15 giây, 360p đến 4K, ngang hoặc dọc, có thể làm từ một ảnh. Nhờ trong chat, Trev hoặc agent; clip phát ngay dưới câu trả lời, trong **Files** của Trev hoặc trong folder. **⋯ → Test** làm thử một clip ngắn, không lưu.
- **Độ phân giải ảnh:** ảnh của Google có thể là 1K, 2K, 4K hoặc 8K (mặc định 1K), chọn ở ô Test hoặc nói trong chat.
- **Giá ảnh và video:** token của riêng ảnh được đếm và tính giá riêng (Nano Banana: khoảng $30 cho 1 triệu); video tính giá theo giây cho từng độ phân giải, có sẵn giá Omni của Google. **Usage** liệt kê ở mục **Pictures** và **Videos**.
- **Chạy agent rẻ hơn:** mọi subagent chạy bằng **Subagent model** ở **Models → Agent**, kể cả ở Ultracode, và chỉ sửa file khi agent giao việc sửa, trong thư mục riêng của nó. Nhờ vậy model trả phí lên kế hoạch và kiểm tra, còn model miễn phí đọc và sửa. Trang của subagent hiện model của lượt chạy là **Parent**, kèm logo.
- **Mọi chat đều biết app:** chat, Trev và notebook được cho biết, như agent, rằng chúng chạy trong Trev LLM và app có những phần nào, và đọc Help khi bạn hỏi về Trev LLM có gọi tên. Lúc bạn code, "app này" vẫn là dự án của bạn.
- **Danh sách model chat:** Nano Banana, Gemini Omni và Genie không còn hiện trong model chat.
- **`pnpm dev`** dùng dữ liệu riêng ở `server/data` trừ khi đặt **DATA_DIR**, nên không mở dữ liệu và key trả phí của app đã cài.

## Có gì mới ở 1.5.0

- **File Trev có phiên bản:** file do AI viết, khi đổi sẽ thành phiên bản mới (tối đa 50) thay vì bản sao. File mở cạnh khung chat (toàn màn hình bằng Ctrl + Shift + \\), ở đó bạn xem lại các phiên bản, khôi phục một bản, **Undo** lần sửa gần nhất và **Download** thành Word, PDF hoặc Markdown.
- **Sửa tại chỗ:** văn bản mở trong trình soạn ghi chú (bảng sắp xếp được, checklist, ảnh chèn bằng **/Image** vào được Word và PDF), bảng tính mở thành ô có tính công thức, slide mở thành từng slide để đổi thứ tự, nhân bản hay xoá. Khi lưu, phần bạn không đụng tới giữ nguyên như đã viết.
- **Edit with AI:** bôi đen một phần file rồi nói cần đổi gì; AI chỉ viết lại mục đó (hoặc đúng một đoạn HTML hay code), và bạn thấy bản nháp lớn dần khi AI viết.
- **Mẫu:** **Add** trong Trev tạo văn bản, slide Markdown, slide HTML đẹp, bảng tính hoặc dashboard.
- **Slide HTML đẹp (.deck.html):** bấm thành phần nào cũng chọn được, kéo hoặc dời bằng phím mũi tên, chỉnh vị trí, kích thước, chữ, căn lề, màu và độ trong ở panel thuộc tính. **Present** (F) và ghi chú người nói (N).
- **Trang như app nhỏ:** file .html (hoặc .jsx / .tsx) chạy trong hộp cát không có mạng, Chart.js, D3, Tailwind và React do app cung cấp. Trang có thể giữ dữ liệu riêng, hỏi AI (sau khi hỏi bạn) và đọc một tool MCP, nên dashboard hiện số liệu thật. **Fix with AI** gửi lỗi script của trang vào chat.
- **Agent trong git worktree:** **Run settings → Worktree** cho mỗi task chạy trên nhánh riêng, trong một worktree cạnh bản checkout của bạn (bản này giữ nguyên). Tab **Git** hiện các thay đổi và cho commit (có message soạn sẵn), push, mở pull request, hoặc squash vào nhánh gốc.
- **Trình duyệt của agent ra web:** agent mở và dùng được trang web, mỗi trang đều hỏi trước (kể cả ở **Ask only for commands**). Trang được đọc như một dàn ý, mỗi thứ bấm được đánh số ngay tại chỗ, `browser_find` tìm chữ trên trang, và popup đăng nhập thành một tab để agent làm tiếp. Chế độ Local only giữ nó trong máy này.
- **Chromium riêng của app:** slide, video, ảnh chụp trang và trình duyệt của agent chạy bằng Chromium để trong thư mục dữ liệu, không bao giờ dùng Edge hay Chrome đã cài. Chỉ tải (khoảng 200 MB) khi bạn đồng ý, lần đầu một tính năng cần tới, hoặc ở **Settings → Storage**.
- **Agent, thêm nữa:**
  - Phải qua được bước kiểm tra của chính project (test, build, typecheck, lint) mới được báo xong, không thì câu trả lời kết bằng **Not checked: …**.
  - **Go back to here** ở một bước đưa folder về như lúc bước đó xong; tab Files undo được riêng một lượt, và ô lọc tìm cả chữ trong file.
  - **Mẫu task** trong menu **+** của ô nhập, và **Export report (Markdown)** ở tab Cost.
  - **/verify** chạy phần đã đổi đúng như khi dùng thật và kết bằng PASS, FAIL hoặc BLOCKED.
  - Bỏ công tắc **Plan first**: **/plan** giữ mọi thay đổi lại cho tới khi bạn đã xem kế hoạch. Agent không còn hỏi "bắt đầu nhé?".
  - Chữ bạn gõ kèm **Deny** tới model như câu trả lời của lời gọi đó; `browser_inspect` đọc console và các request lỗi của trang.
  - Lệnh và script của skill không còn thấy biến môi trường có tên kiểu key, token hay password.
- **MCP:** server kết nối ngay khi app khởi động, nên chat đầu tiên không phải chờ; server nhiều tool thì gửi tên trước, chỉ đọc tham số khi dùng tới.
- **Giao diện thông minh** lại được vẽ thường hơn, kèm bài luyện tập sau phần bạn đang học.
- **Tìm kiếm** chat và usage khớp chữ có dấu hay không dấu.
- **Phím tắt của riêng bạn:** ở **Help → Keyboard shortcuts**, bấm vào phím của một phím tắt trong **Đi lại trong app** (tìm kiếm, chat mới, Chat, Agent, thanh bên) rồi nhấn tổ hợp mới; ↺ đưa về phím mặc định.
- **`pnpm dev`** chỉ mở trang khi API đã chạy, nên trang để mở sẵn không còn làm console đầy lỗi proxy lúc khởi động.

## Có gì mới ở 1.4.0

- **Check citations:** nút dưới câu trả lời trong notebook nhờ model đang chọn ở thanh trên đọc từng câu có trích **[n]** cùng các đoạn nguồn nó trích, rồi liệt kê những câu mà nguồn không chứng minh được, kèm lý do. Câu trả lời giữ nguyên.
- **Review the slides first:** slide và video có thể dừng lại khi vừa viết xong chữ. Đọc và sửa slide (và lời đọc của video) trong Studio, rồi **Make it** mới vẽ ảnh và thu giọng cho phần bạn giữ lại.
- **/guide** trong chat notebook: tự làm một bài tập hay câu hỏi từng bước, có gợi ý lấy từ nguồn.
- **Lịch sử ghi chú:** các bản cũ của một ghi chú, lưu lại trước khi agent sửa, nằm trong **History** và khôi phục được.
- **Agent:**
  - **/debug** tìm lỗi từ cách chương trình chạy thật: vài giả thuyết, dòng log để kiểm từng cái, chạy lại, chỉ sửa điều mà log chứng minh, rồi gỡ dòng log.
  - Lệnh chạy quá 2 phút chuyển sang chạy nền thay vì bị dừng, agent đọc output sau.
  - Lệnh Git chỉ đọc (`git status`, `diff`, `log`, `show`, `blame`…) không còn phải duyệt, trừ khi config của repo có thể chạy chương trình.
  - Bước kiểm lệnh nguy hiểm coi thay đổi chưa commit và lịch sử Git là dữ liệu, và hiểu test, build, dev server của project là việc bình thường.
  - `browser_snapshot` đọc được trang dài quá 4.000 ký tự đầu (`from`).
  - Agent tìm nguồn cho notebook và thêm trang web mà không cần folder làm việc.
  - Prompt được chỉnh qua một lượt thử với model thật: câu hỏi thì trả lời, chỉ sửa khi được nhờ, không đụng vào phần chưa commit và chương trình đang chạy của bạn, và chỉ coi là đã kiểm khi một lần build, chạy hay test đã qua.
- **Settings** và menu **Manage** hiện phiên bản app.
- **OCR** đọc trang ở dạng xám, chữ màu không còn bị bỏ sót.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/cite-check-dark.png">
  <img alt="Check citations dưới câu trả lời trong notebook" src="client/public/help-img/cite-check-light.png" width="340">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/outline-review-dark.png">
  <img alt="Duyệt slide trước khi vẽ ảnh" src="client/public/help-img/outline-review-light.png" width="460">
</picture>
</p>

## Có gì mới ở 1.3.0

1.3.0 gồm luôn mọi thứ dự định cho 1.2.4, bản không phát hành riêng (liệt kê sau các mục mới).

- **Tìm nguồn trên web:** ô tìm ở đầu cột **Sources** của notebook tìm nguồn **Web**, **News** hoặc **Academic**. **Search** tìm khoảng mười nguồn trong chưa tới một phút; **Deep research** lên kế hoạch, đọc các trang rồi viết báo cáo. Cả hai chạy ở nền, rồi **Discover sources** cho bạn tick nguồn muốn thêm (PDF thêm thành file, trang web thành văn bản). **Add sources** gợi ý từ khóa tìm dựa trên tên các nguồn, và chat notebook cũng tìm nguồn khi bạn nhờ ("tìm thêm nguồn về…").
- **Tìm bài báo khoa học:** Semantic Scholar, arXiv, OpenAlex, Crossref và PubMed, gộp lại để mỗi bài chỉ hiện một lần, kèm PDF mở tìm qua Unpaywall. Bài chỉ được đọc từ nhà xuất bản hoặc kho mở.
- **Engine tìm kiếm web:** **Manage → Tools → Web search** chọn các engine mà `web_search` của Agent và ô tìm của notebook dùng, cho Web, News và Academic. Engine được thử theo thứ tự bạn xếp; engine nào hết lượt, bị từ chối, lỗi hoặc chạm giới hạn ngày thì engine sau làm thay. Tool tìm kiếm của server MCP (Tavily, Exa, Brave…) cũng thêm được làm engine.
- **Compare table** (Studio): mỗi nguồn một hàng, mỗi câu hỏi một cột, câu trả lời nào cũng dựa trên một đoạn nguồn đã đối chiếu. Câu trả lời trong một cột sắp được thành đồng ý / có thể mâu thuẫn / khác điều kiện / chỉ một nguồn. Xuất CSV, Markdown hoặc lưu thành ghi chú.
- **Research report** (Studio): dàn ý gợi ý từ các nguồn để bạn sửa, rồi mỗi mục được viết từ đoạn nguồn của nó với trích dẫn đã đối chiếu. Báo cáo trình bày như một tài liệu có mục lục, bảng và hình, ở mức **Standard**, **Detailed** hoặc **Interactive** (biểu đồ, kèm sơ đồ tư duy, quiz hay flashcard ở chỗ cần), và lưu thành ghi chú.
- **Studio:** các ô chia nhóm Study, Present, Analyse; bộ lọc theo loại cho những gì đã tạo; thẻ Studio trong chat và báo cáo thu gọn được.
- **MCP:** danh mục chọn lọc hơn một trăm server theo nhóm (Search, Research & study, Browser, Apps, Design & web, On this computer…), mỗi server có logo. Bộ lọc nhóm chọn nhiều, tìm trong **MCP Registry** chính thức, và hộp thêm server nhận cả lệnh trên một dòng.
- **Skill:** lưới chia On và Off, menu **Create** (nhờ Agent, điền form, file .zip hoặc thư mục) và menu **⋯** cho từng skill: Use now, Edit with the Agent, Edit manually, Download, Replace with a .zip, Available in, Turn off, Delete. Agent sửa từng file của skill (`skill_write`).
- **Skill có sẵn:** **trev-search-lite** được cài sẵn; **trev-brainstorming**, **trev-perspective** và **trev-prompt** nằm ở mục **Suggested**, bấm **+** để thêm.
- **Agent:** khung trình duyệt có nút Stop ngay trên trang và hiện con trỏ; tool notebook thêm nguồn bằng URL và không còn ghi đè ghi chú nếu bạn không yêu cầu.

### Cũng có trong 1.3.0 (dự định cho 1.2.4)

- **Provider:** **Settings → Providers** giờ là một danh mục chia ba nhóm (Cloud, Local, API Key Providers) với các tab **All / Cloud / Local / Paid**; bấm một thẻ để nối, hoặc thêm bất kỳ server **OpenAI**, **Anthropic** hay **Google Compatible** nào. Mỗi provider có trang riêng với các tab **Connection**, **Models** và **Guardrails**, và **Test All** kiểm tra mọi kết nối một lượt.
- **Giới hạn cho API key trả phí:** provider đánh dấu **Paid** không bao giờ được **Auto** chọn hay dùng để đặt tiêu đề, tóm tắt (**Manual pick only**), dừng ở **hạn mức token mỗi ngày** (mặc định 500.000, có **Allow once**), cho lượt agent giới hạn bước và token riêng, hỏi trước khi gửi prompt trên 80.000 token, và chặn vòng lặp gọi dồn dập hay lỗi liên tiếp. **Unrestricted** tắt hết; **Reset defaults** bật lại.
- **Trang Tools:** **Manage → Tools** gom **Skills** và **MCP** vào một chỗ (`/tools/skills`, `/tools/mcp`).
- **Skill:** mỗi skill có **Availability** (Chat & Agent, Chat only hay Agent only) và công tắc **Manual only** để skill không nằm trong prompt cho tới khi bạn gõ `/tên`; đặt được ở trang của skill hoặc trong front matter (`scope`, `manual`).
- **Ô Context:** phần chia nhỏ gom thành **System & built-in**, **Custom & extensions** (có **Memory files**, skill và từng server MCP) và **Conversation**; mở từng dòng để xem mỗi tool, skill, file tốn bao nhiêu token. Thanh có vạch auto-compact (90%), và chat notebook hiện phần Studio đã tốn trong lúc chat mở.
- **Ghi chú:** trình soạn mới với menu `/`, phím tắt Markdown, thanh công cụ khi bôi đen, nhãn trích dẫn, nút chuyển Source/Draft và tự lưu.
- **Studio:** mỗi mục hiện chi phí, và menu **⋮** dừng được mục đang tạo.
- **Giao diện:** panel bên mờ kiểu kính, và **Lite mode** (Settings → Appearance) tắt hiệu ứng mờ và chuyển động cho máy yếu.
- **Sửa lỗi:** rà soát bảo mật và độ ổn định của server và client (stream chat, bộ đọc SSE, quiz, rò bộ nhớ), cùng bộ test chạy tách biệt với kiểm tra trung thực.

## Có gì mới ở 1.2.3

- **Trang Agent:** bày như một chat mới, ô nhập ở dưới cùng. Thẻ **Where it works** liệt kê các project gần nhất và **Conversation (No project)**, chân thẻ có **New project**, **Notebooks**, Trev được đọc và **Settings**; thẻ **Study** chứa các việc học. **Run settings** gom Plan first, Limits và **Progress notes** mới; Approval chọn ngay trong ô nhập, project chọn ở dải phía trên.
- **Subagent:** chạy bằng chính model của lượt (subagent đọc thấp hơn một mức effort, worker giữ nguyên), trừ khi bạn ghi tên model khác trong việc giao, ở bất kỳ provider nào bạn được dùng.
- **Trích dẫn:** câu trả lời của agent về notebook trích đoạn bằng **[n]** mở được nguồn. Phần AI tự đọc được trích theo từng trang PDF, hoặc từng đoạn với nguồn khác. Trích dẫn gần như không khớp đoạn nó chỉ tới hiện **[n]?** màu hổ phách, kèm gợi ý đoạn khớp hơn.
- **Models:** hai chế độ xem, **Chat models** và **Roles** (mỗi việc một thẻ: Embedding, Reranker, Image, Voice, Title, Decision, Agent Plan và Subagent). Mọi vai trò dùng chung kiểu bảng với Chat models và menu **⋯**, giá gõ trong ô bật ra từ cột **Price** (model vẽ có giá theo ảnh), cột context hiện đủ giới hạn của model.
- **Usage:** ô tổng gọn kèm biểu đồ nhỏ, biểu đồ vùng xếp chồng tách theo loại token, model, provider hoặc việc, chọn token / số lần gọi / tiền cho mọi biểu đồ, câu trả lời chat gom theo chế độ (Agent, Notebook, Trev, chat thường), model gom chung giữa các provider.
- **Skill:** thả file `.zip` hay thư mục skill vào trang Skills để cài; notebook cũng nhận thư mục thả vào.
- **MCP:** server HTTP cần đăng nhập, như `https://mcp.notion.com/mcp` của Notion, hiện nút **Sign in** trên thẻ và app giữ phiên đăng nhập. Tool của mỗi server bật/tắt được từng cái (hoặc **All on** / **All off**); tool đã tắt không gửi cho AI nữa, nên server lớn không còn chiếm hết context.
- **Desktop:** server đi kèm hiện tên `trev-llm-server.exe` trong Task Manager, hộp chọn file có icon của app.

## Có gì mới ở 1.2.2

- **Model quyết định:** tab mới **Models → Decision** cho model System One như Jev, từ 9Router, TypeSafe, OpenRouter, Ollama, Vercel hoặc API quyết định riêng của Google. Khi có nó, **Auto** chọn model và, với effort **Auto**, chọn mức suy luận cho từng tin nhắn; notebook tìm lại khi các đoạn tìm được không trả lời câu hỏi; agent hỏi lại một lần trước lệnh nó cho là rủi ro; và ô chat hỏi trước khi gửi key hay mật khẩu lên model cloud.
- **Agent:** **command_wait** cho lượt chạy chờ một lệnh dài (build, chạy test) rồi tự chạy tiếp khi lệnh xong; ảnh chụp màn hình phóng to được một phần; helper giữ lại những gì đã đọc.
- **Giao diện:** video nền chạy lặp; chữ, ô nhập và chữ Ultracode vẫn đọc rõ trên ảnh nền sáng; đổi ảnh hay video có tác dụng ngay, và ảnh lớn lưu được. Tab của panel bên cạnh không đủ chỗ thì vào menu.

## Có gì mới ở 1.2.1

- **Trev:** trang Trev thiết kế lại (Local only, nguồn và Instructions thành nút ở trên cùng, chat và một cây file nằm cạnh nhau, nút **Run as agent**) và panel bên cạnh trong chat Trev bố trí giống agent: Files mở ngay trong panel, Info, và Instructions sửa tại chỗ; bỏ thanh header phía trên chat Trev.
- **Context gọn hơn:** chat liệt kê mỗi skill bằng phần đầu mô tả kèm prompt ngắn (agent vẫn nhận đầy đủ), và thanh context có thêm dòng **Tools** cho biết phần tool chiếm bao nhiêu.
- **Tiến độ:** khi model đang viết một lệnh gọi tool dài, chat hiện file đang được viết và đã viết được bao nhiêu ký tự, thay vì trông như bị treo.
- **Agent mang ít tool hơn ở mỗi bước:** `app_overview` và `app_help` chỉ có khi task nói về app (hoặc lượt chạy không có folder), `skill_create` chỉ có khi task nhắc đến skill; `nb_read` giờ đọc được cả chat, bản đồ của nguồn dài và mục Studio (thay `nb_chat`, `nb_outline`, `nb_studio_read`); `browser_open` đổi cỡ trang đang mở (thay `browser_resize`) và `browser_batch` cuộn trang (thay `browser_scroll`); tool xem ảnh không gửi cho model không xem được ảnh; bỏ `app_set_icon` và `old_result`.

## Có gì mới ở 1.2.0

- **Studio:** video có thuyết minh (MP4), thêm 5 kiểu slide và 4 style poster, đổi style sau khi tạo, slide Presenter hoặc Detailed, trình chiếu toàn màn hình, sửa riêng một slide kèm Undo, video Brief, chuyển cảnh mờ dần giữa các slide, mức chi tiết cho infographic, và Quiz thêm dạng chọn nhiều, điền khuyết, ghép cặp cùng làm lại câu sai/bỏ qua.
- **Notebooks:** **/tutor**, gia sư kiểu Socrates dựa trên nguồn của bạn; chat notebook không dùng MCP hay skill mà bạn không gọi.
- **Agent:** project cục bộ chứa nhiều thư mục (tạo/sửa bằng hộp thoại), bảng lượt chạy mới, trình duyệt xem trực tiếp và dùng được, effort tới Max và **Ultracode** kèm **worker subagent** song song (sửa file & chạy lệnh theo phạm vi dưới cơ chế duyệt), cấu hình Plan/Subagent model dùng chung ở **Models → Agent**, chip skill và `skill_create`.
- **Giao diện Models:** dropdown tìm kiếm model thống nhất (kèm icon, model gắn sao ở đầu và gõ tên model tuỳ ý) dùng chung giữa Chat và tất cả các tab ở trang Models.

## Công nghệ

- **Client:** [React 19](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS v4](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com) (Radix), [TanStack Query](https://tanstack.com/query), [zustand](https://zustand.docs.pmnd.rs), font [Geist](https://vercel.com/font)
- **Server:** [Node.js 24](https://nodejs.org) với SQLite có sẵn (`node:sqlite`, FTS5 để tìm), [Express 5](https://expressjs.com), [zod](https://zod.dev)
- **Model:** [OpenAI SDK](https://github.com/openai/openai-node), [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript), [Google Gen AI SDK](https://github.com/googleapis/js-genai), [llama.cpp](https://github.com/ggml-org/llama.cpp), [Model Context Protocol SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- **Tài liệu:** [unpdf](https://github.com/unjs/unpdf) (PDF.js), [Tesseract.js](https://tesseract.projectnaptha.com), [docx](https://docx.js.org), [PptxGenJS](https://gitbrent.github.io/PptxGenJS), [PDFKit](https://pdfkit.org)

<p align="right">(<a href="#readme-top">lên đầu trang</a>)</p>

## Bắt đầu

### Cần có

- **Node.js 24** trở lên (server dùng `node:sqlite` có sẵn)
- **pnpm** (`npm install -g pnpm`, hoặc `corepack enable`)
- Ít nhất một model:
  - API key của OpenAI, Google (AI Studio), Anthropic hoặc OpenRouter, hoặc
  - 9router chạy ở cổng 20128, hoặc
  - llama.cpp và một model `.gguf` để chạy trên máy (xem [bên dưới](#model-chạy-trên-máy-bằng-llamacpp))

### Cài và chạy

```bash
pnpm install
pnpm dev
```

Mở http://localhost:7331. API chạy ở `127.0.0.1:7332` (đổi bằng biến `API_PORT`).

### Dùng hằng ngày

Bấm đúp **`Trev LLM.bat`**, hoặc chạy `pnpm app`. Lệnh này build lại trang nếu code của nó đã đổi (khoảng 10 giây), chạy server ở cùng địa chỉ http://localhost:7331 (nên trình duyệt giữ nguyên cài đặt, hồ sơ), rồi mở app trong một cửa sổ Edge riêng. App đang chạy rồi thì chỉ mở cửa sổ. Đóng cửa sổ console là tắt app. Không chạy cùng lúc với `pnpm dev`, vì cùng cổng. Chương trình khác đang giữ 7331 thì app tự chuyển sang một cổng trống và giữ nó (`appPort` trong `%APPDATA%\trev-llm\config.json`); app desktop cũng vậy, bắt đầu từ 7333.

Muốn có icon ngoài Desktop: chuột phải `Trev LLM.bat` → Send to → Desktop (create shortcut).

### App desktop (bản cài)

`pnpm desktop` build bản cài Windows (Tauri, NSIS) vào `desktop/src-tauri/target/release/bundle/nsis/`. Cần thêm Rust (`rustup`) ngoài Node. Bản cài mang theo Node, server và trang đã build, cài cho người dùng hiện tại, không cần quyền admin. Lần mở đầu, app hỏi nơi giữ dữ liệu và llama.cpp, rồi chạy ở http://localhost:7333, nên chạy song song được với `pnpm dev` và `pnpm app`. Muốn chạy model trên máy thì đặt một bản llama.cpp vào `bin\<tên bất kỳ>\` của folder llama. Làm video cần ffmpeg trong PATH, như các cách chạy khác.

### Những bước đầu tiên

1. **Settings → Providers**, bấm thẻ của một provider (hoặc **Add OpenAI / Anthropic / Google Compatible** cho server khác), dán API key, rồi **Test connection**. Key phải trả tiền thì đánh dấu **Paid** để có [giới hạn chi tiêu](#nối-với-model).
2. Chọn provider ở dải phía trên ô chat và chọn model ở dưới ô chat, hoặc để **Auto**.
3. Mở **Notebooks**, tạo một notebook và thả tài liệu môn học vào.

Trang **Help** trong app (thanh bên, `/help`) hướng dẫn mọi thứ kèm hình, bằng tiếng Việt và tiếng Anh.

<p align="right">(<a href="#readme-top">lên đầu trang</a>)</p>

## Cách dùng

### Nối với model

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/providers-dark.png">
  <img alt="Danh mục provider" src="client/public/help-img/providers-light.png" width="640">
</picture>

**Settings → Providers** là một danh mục chia ba nhóm: **Cloud Providers**, **Local Providers** và **API Key Providers**, với các tab **All / Cloud / Local / Paid**. Bấm một thẻ như **OpenAI**, **Google Gemini**, **Anthropic Claude** hoặc **OpenRouter** để điền sẵn địa chỉ và loại, rồi dán API key (có link lấy key ngay dưới ô). **Add OpenAI / Anthropic / Google Compatible** nối với server bất kỳ khác. Mỗi provider mở ra trang riêng với các tab **Connection**, **Models** và **Guardrails**; **Test All** kiểm tra mọi kết nối một lượt.

Mỗi provider có một **Category**: **Local** (trên máy này), **Cloud** hoặc **Paid** (key tính tiền theo token).

Ô **Type** là loại API mà provider nói:

| Loại | Dùng cho | Ghi chú |
|---|---|---|
| **OpenAI-compatible** | OpenAI, OpenRouter, 9router, Ollama, hầu hết server | Với OpenAI, `max_tokens` được gửi thành `max_completion_tokens` |
| **Anthropic-compatible** | Claude, và dịch vụ nói cùng Messages API | Có prompt caching, phần suy nghĩ và mức effort; không gửi `temperature`/`top_p` (các bản Claude mới từ chối) |
| **Google SDK (Gemini)** | Gemini với key của Google AI Studio | API riêng của Google qua `@google/genai`: chat có gọi tool (giữ chữ ký thought), embedding, ảnh (Gemini và Imagen) và giọng đọc |

- Danh sách model bỏ những model không chat được (embedding, giọng nói, tạo ảnh, video).
- Ô **Context** trong chat hiện số token đã dùng so với giới hạn của model (OpenAI không công bố giới hạn, nên với OpenAI chỉ hiện số token đã dùng), chia thành **System & built-in**, **Custom & extensions** (file trí nhớ, skill, từng server MCP) và **Conversation**; mở từng dòng để xem mỗi tool hay file. Quá 90% thì chat tự compact.
- **Giá:** bấm ô **Price** của một model ở trang Models rồi gõ USD cho 1M token (input, cached, output), hoặc giá mỗi ảnh với model vẽ. Có giá thì mỗi câu trả lời hiện số tiền, trang Usage cộng tổng.
- Key lưu trên máy này (`server/data/app.db`, không mã hóa) và không bao giờ gửi về trình duyệt.

**Giới hạn cho key Paid** (tab **Guardrails** của provider, bật sẵn):

| Giới hạn | Mặc định | Tác dụng |
|---|---|---|
| **Manual pick only** | bật | **Auto** không bao giờ chọn key này; đặt tiêu đề chat, tóm tắt nguồn và viết lại câu tìm kiếm không chạy trên nó |
| **Daily token limit** | 500.000 | Input chưa cache + output mỗi ngày; cảnh báo ở 80%, dừng ở 100% kèm **Allow once** |
| **Default Agent limits** | 25 bước, 300.000 token | Áp dụng khi một lượt agent chạy trên key này |
| **Large prompt confirmation** | 80.000 token | Hỏi trước khi gửi prompt lớn hơn |
| **Loop & burst guard** | 12 yêu cầu/phút, 4 lỗi | Chặn vòng lặp mất kiểm soát |

**Unrestricted mode** tắt hết cho một key; **Reset defaults** đưa về mặc định.

Trang **Models** có hai chế độ xem. **Chat models** liệt kê model chat của một provider (sao, context, giá, test, và menu **⋯** để chat, thử, chỉnh, ẩn hay gỡ). **Roles** có một thẻ cho mỗi việc khác cùng model đang đặt cho nó: **Embedding** và **Reranker** (tìm theo nghĩa trong notebook), **Image** (vẽ ảnh), **Voice** (podcast và video), **Title** (đặt tên chat), **Decision** (model System One cho Auto, tìm lại trong notebook, lệnh rủi ro và kiểm tra secret) và **Agent** (**Plan** mặc định dùng model của lượt chạy; **Subagent** linh hoạt). Mỗi vai trò mở ra cùng kiểu bảng như Chat models và dùng được **sub provider** (**Add a sub provider…**): địa chỉ, key và loại API riêng (OpenAI-compatible hoặc Google SDK). Anthropic không có API cho embedding, ảnh hay giọng đọc.

### Model chạy trên máy bằng llama.cpp

1. Cài llama.cpp: `winget install ggml.llamacpp` (app tự tìm `llama-server`).
2. **Models** → provider **llama.cpp** → **Add folder…** để chọn thư mục chứa file `.gguf` trong Explorer, chọn GPU, lưu.
3. App tự bật `llama-server` ở chế độ router khi cần (chỉ nghe 127.0.0.1, có API key ngẫu nhiên) và tắt cùng app. Model được nạp khi chat hoặc bấm **Load**, có hiện % tiến độ.
4. **Load settings** của từng model (context, GPU offload, batch, Flash Attention, KV cache, mmap/mlock, giới hạn suy nghĩ) được ghi vào `server/data/llama/models.ini`.
5. **Card NVIDIA:** bản CUDA đọc prompt nhanh hơn rõ rệt so với Vulkan hay CPU. Tải `llama-<bản>-bin-win-cuda-13.4-x64.zip` và `cudart-llama-bin-win-cuda-13.4-x64.zip` từ [release llama.cpp](https://github.com/ggml-org/llama.cpp/releases), giải nén chung một thư mục, chọn `llama-server.exe` trong đó bằng nút **Browse…**, rồi chọn GPU `CUDA0`. Chỉ cần driver NVIDIA mới, không cần CUDA Toolkit.

### Notebooks

Một notebook gồm các **nguồn** (tối đa 300, tính cả ghi chú) và các chat hỏi đáp về chúng, tách riêng khỏi Trev.

- **Tìm đoạn:** mỗi câu hỏi chỉ gửi các đoạn nguồn khớp với nó (BM25 bỏ dấu, cộng embedding nếu bật, có số trang), ít token hơn nhiều so với gửi nguyên tài liệu. AI tìm thêm bằng `source_search` và đọc bằng `source_read`. Bật **Search first** thì không gửi kèm đoạn nào, AI tự tìm.
- **Trích dẫn:** mỗi ý lấy từ nguồn có **[n]**, bấm để mở đoạn đó (PDF mở đúng trang). Số không khớp đoạn nào bị gạch; **[n]? màu hổ phách** là trích dẫn gần như không khớp đoạn nó chỉ tới, kèm gợi ý đoạn khớp hơn. **Check citations** dưới câu trả lời nhờ một model đọc từng câu có trích dẫn cùng đoạn nguồn và liệt kê câu nào nguồn không chứng minh được.
- **PDF scan** được đọc bằng OCR trên máy, tối đa 8 trang cùng lúc: khoảng 0,4–0,5 giây một trang trên CPU 16 luồng.
- **Ghi chú:** **Create note** mở trình soạn: `/` để chèn khối, phím tắt Markdown (`#`, `-`, `>`), thanh công cụ khi bôi đen, trích dẫn **[n]** thành nhãn bấm mở đoạn nguồn, **Source** để xem Markdown gốc, và tự lưu. Chat đọc ghi chú được tick như một nguồn. **History** liệt kê các bản cũ của ghi chú (lưu trước khi agent sửa) để khôi phục.
- **Prepare summaries** tóm tắt mỗi nguồn lớn một lần, dùng cho chế độ **Overview** và cho Studio.
- **/tutor** ở đầu một chat notebook dạy một chủ đề từ nguồn theo kiểu hỏi từng câu: kiểm tra đầu vào ngắn, bản đồ kỹ năng cập nhật liên tục và bài kiểm tra cuối. **/guide** giúp bạn tự làm một bài tập từng bước, có gợi ý.
- **Studio** làm study guide, flashcard, quiz, sơ đồ tư duy, infographic, slide, video và podcast. Nhờ trong chat ("tạo 20 flashcard về chương 2") thì AI gửi sang Studio bằng `studio_create`; kết quả hiện ngay trong chat và ở cột Studio. Mỗi mục hiện chi phí, và menu **⋮** dừng được mục đang tạo.
- **Slide:** 10 kiểu (Classic, Whiteboard, Neon, Editorial, Pop, Chalkboard, Blueprint, Notebook, Minimal, Glass), **Format** (Presenter: ít chữ, giải thích nằm trong ghi chú; Detailed: câu đầy đủ để tự đọc), ảnh minh hoạ do model **Image** vẽ. Đổi kiểu sau khi tạo không tốn token, **Present** trình chiếu toàn màn hình (F), hoặc **Revise slide** để viết lại riêng slide đang xem, có **Undo**. Tải PDF, ảnh PNG hoặc file .zip chứa các ảnh. **Review the slides first** (slide và video) dừng lại khi chữ vừa viết xong để bạn sửa trước khi vẽ ảnh và thu giọng.
- **Infographic:** một poster dài gồm số liệu, biểu đồ và ý chính do app tự vẽ (chữ luôn đúng chính tả, công thức toán thành chữ thường), 11 style và ba mức chi tiết; đoạn trích chưa đối chiếu được có dấu **!** màu vàng. Tải SVG hoặc PNG đã nhúng font.
- **Video:** các slide với một người đọc ghi chú của từng slide, từ Brief (~1 phút, 4–5 slide) tới Long (8–9 phút); các slide mờ dần sang nhau và kết thúc bằng cảnh logo. File MP4 do ffmpeg ghép ngay trên máy.
- **Podcast:** sáu dạng (deep dive, tóm tắt nhanh, phê bình, tranh luận, talk show, bài giảng) với 1–4 giọng, ngắn, vừa hay dài. AI viết kịch bản trước, rồi đọc từng câu bằng model **Voice**. Trình phát có sóng âm, tốc độ, âm lượng, và kịch bản tô sáng câu đang đọc. Âm thanh nằm ở `server/data/studio-audio/`.
- **Tìm nguồn:** ô ở đầu cột **Sources** tìm trên web, tin tức hoặc cơ sở dữ liệu học thuật (**Search**, khoảng mười nguồn trong chưa tới một phút, hoặc **Deep research** kèm báo cáo); tick nguồn muốn thêm trong **Discover sources**.
- **Compare table** và **Research report** (Studio, nhóm **Analyse**): mỗi nguồn một hàng, mỗi câu hỏi một cột, hoặc báo cáo viết từng mục theo dàn ý bạn sửa, câu trả lời nào cũng dựa trên đoạn nguồn đã đối chiếu.
- Xóa nguồn hay xóa notebook không xóa tệp mà Trev, chat hoặc notebook khác còn dùng.

### Agent

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/agent-dark.png">
  <img alt="Trang Agent trong Trev LLM" src="client/public/help-img/agent-light.png" width="640">
</picture>

Mục **Agent** ở thanh bên nhận một việc nhiều bước:

- trong một **project cục bộ** (một hoặc nhiều thư mục trên máy, tạo bằng **New project** trên thẻ **Where it works**): đọc, sửa file, chạy lệnh, và Undo cả lượt;
- trên các **notebook** (công tắc **Notebooks** cho phép sửa): đọc nguồn, viết ghi chú và kế hoạch học, tick nguồn, tạo mục Studio, kể cả podcast với đủ thông số, trích đoạn nguồn bằng **[n]**;
- hoặc **ngay trong app** (**Conversation (No project)**).

Trang trông như một chat mới: ô nhập ở dưới cùng (có **Approval** bên trong, project ở dải phía trên), thẻ **Where it works** và thẻ **Study** với ba việc học. **Settings** trên thẻ mở **Run settings**: Limits, Progress notes và Worktree.

**Approval** hỏi trước mọi thay đổi, chỉ hỏi trước lệnh và mục Studio, hoặc không hỏi gì; lệnh Git chỉ đọc (`git status`, `diff`, `log`…) không bao giờ phải duyệt. **/plan**, **/review**, **/debug**, **/browser**, **/init** và **/learn** trong ô nhập bắt đầu các việc hay gặp. **Limits** (bước, token, tiền) mặc định không giới hạn, trừ khi bạn đặt. Model **Plan** (bước đầu và khi sửa lỗi gọi tool) đặt ở **Models → Roles → Agent**; subagent chạy bằng các model **Subagent** ở **Models → Agent** (đặt nhiều model thì agent chọn một cho mỗi việc), nếu không thì bằng model của lượt chạy, subagent đọc thấp hơn một mức effort, hoặc bằng model bạn ghi trong việc giao, ở bất kỳ provider nào bạn được dùng. **Effort** cho lượt agent đi từ Low tới **Max**; **Ultracode** cho model suy nghĩ ở mức cao nhất, gấp đôi giới hạn bước và token bạn đặt, giao việc song song cho **worker subagent** (`mode: "write"`) sửa file và chạy lệnh theo phạm vi tách biệt kèm khoá ghi theo file dưới cùng mức duyệt, và luôn được dặn kiểm chứng mọi thứ.

- **Nhắn khi agent đang làm:** **Enter** đưa tin vào hàng chờ để gửi sau khi chạy xong (tối đa 5); **Ctrl + Enter** nói ngay với agent, nó đọc trước bước kế tiếp.
- **Thông báo:** khi lượt chạy xong, hỏi bạn hoặc chờ bạn duyệt trong lúc bạn ở chỗ khác (tắt ở **Settings → Appearance**).
- **Lệnh chạy nền:** dev server hay trình theo dõi file chạy với `background: true`, và lệnh nào chạy quá 2 phút cũng chuyển sang nền; agent đọc output mới (`command_output`), chụp trang để kiểm, rồi tắt (`command_stop`). Tối đa 5 lệnh mỗi folder; tắt khi bấm **Stop** hoặc đóng app.
- **Bấm thử trên trang:** `browser_open` mở một trang trên máy (dev server, hoặc file .html trong folder) bằng trình duyệt ẩn và trả về chữ của trang, với một con số trên mỗi nút, link và ô nhập; `browser_click`, `browser_type`, `browser_press` (phím, giữ hoặc tổ hợp), `browser_drag` (kéo chuột) và `browser_batch` (nhiều bước, kể cả cuộn, trong một lần gọi) thao tác trên đó, còn `browser_open` với device hoặc kích thước mà không có địa chỉ thì thử trang đang mở ở cỡ cửa sổ khác, nên model không xem được ảnh cũng dùng được; `browser_snapshot` với `look` gửi ảnh trang cho model xem được ảnh. Khung trình duyệt cạnh chat hiện trang trực tiếp, với con trỏ của agent di chuyển, cuộn và gõ trên đó. Bấm và gõ đều hỏi trước, trừ **Never ask**. Trang web cũng mở được, mỗi trang đều hỏi trước; link sang trang chưa được hỏi bị chặn, và chế độ Local only giữ trình duyệt trong máy này.
- **Worktree và Git:** bật **Worktree** trong Run settings thì lượt chạy trong kho Git làm trên nhánh riêng, trong một worktree nằm ở thư mục dữ liệu của app, nên bản checkout của bạn không bị đụng tới. Tab **Git** commit, push, mở pull request (`gh`, hoặc trang của GitHub) hoặc squash vào nhánh gốc; còn agent thì luôn hỏi trước khi push, `gh pr` hay chạy lệnh làm đổi lịch sử.
- **Web:** `web_search` (các engine trong **Manage → Tools → Web search** theo thứ tự bạn xếp: DuckDuckGo không cần key, tool tìm kiếm MCP như Tavily hay Exa, cơ sở dữ liệu học thuật) và `web_fetch` (HTML, text, JSON, PDF). Mỗi lần tìm và mỗi tên miền mới đều hỏi trước, trừ **Never ask**; Local only mode bỏ hẳn hai công cụ này.
- **Tài liệu:** `ws_read` đọc chữ của PDF, Word, PowerPoint, Excel trong folder; `ws_search` lấy được vài dòng quanh mỗi kết quả.
- **Review và Undo:** trước mỗi lượt, folder được chụp bằng Git trong kho riêng của app (không đụng `.git` của bạn). Tab **Files** của lượt chạy liệt kê mọi file đã đổi (U/M/D, số dòng thêm bớt), mở diff từng file, hiện cây folder, và Undo một lượt hay một file. Xoá một tin nhắn có thể đưa folder về như trước tin đó; file bạn tự sửa được giữ.
- **AGENTS.md** (hoặc `AGENT.md`, `CLAUDE.md`) ở gốc folder chứa luật của folder, và agent ghi thêm vào khi bạn bảo "nhớ là…".

### Trevs (project)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/project-dark.png">
  <img alt="Một Trev với các nguồn" src="client/public/help-img/project-light.png" width="640">
</picture>

Một **Trev** (project) có **Instructions** và **Sources**: từng file hoặc cả folder (PDF, Word, Excel, PowerPoint, text, Markdown, CSV, code, LaTeX, ảnh; tối đa 1000 file, 200 MB).

- File vừa một nửa context của model (tối đa khoảng 100k token) được gửi nguyên văn; còn lại model chỉ thấy danh sách và tự mở bằng `project_search`, `project_read`, `project_list`.
- AI tạo được file chữ, code, **Word, Excel, PowerPoint và PDF**, slide và trang HTML. Với file Office, AI chỉ viết Markdown, app tự dựng file nên chữ Việt luôn đúng dấu. AI không bao giờ sửa file của bạn: muốn sửa thì nó tạo một bản sao đã sửa cạnh bản gốc. Còn file do AI viết thì thành phiên bản mới (tối đa 50), sửa được tại chỗ, từng mục, hoặc bôi đen một phần rồi dùng **Edit with AI**.
- **Add** tạo file từ mẫu (văn bản, slide Markdown, slide HTML, bảng tính, dashboard). Trang chạy trong hộp cát không có mạng; trang giữ được dữ liệu, hỏi AI sau khi hỏi bạn, và đọc được một tool MCP.
- Tải về luôn là file đính kèm, và tải script do AI viết sẽ hỏi lại trước. Hãy đọc code trước khi chạy.

### Ảnh và giọng đọc

- **Ảnh:** trong chat thường, Trev và Agent, AI vẽ hoặc sửa ảnh bằng `image_create`, dùng model **Image** (Models → Roles; 9router `/v1/images/generations`, Gemini, Imagen, OpenAI). Notebook không có công cụ tạo ảnh.
- **Giọng đọc:** chỉ notebook mới có, dùng cho podcast. **edge-tts** của 9router miễn phí, có giọng tiếng Việt (Hoài My, Nam Minh); model TTS của Gemini có 30 giọng.

### MCP, skill và /compact

Cả ba nằm ở **Manage → Tools** (`/tools/skills`, `/tools/mcp`, `/tools/search`).

- **MCP:** danh mục server theo nhóm (thêm bằng key, hoặc đăng nhập), tìm trong MCP Registry chính thức, hoặc server của bạn: server stdio (lệnh như `npx -y @modelcontextprotocol/server-filesystem <thư mục>`) hoặc HTTP (URL và header, hoặc nút **Sign in** OAuth cho server như Notion). Dán được JSON `mcpServers` giống Claude Desktop.
- **Skill:** thư mục có `SKILL.md` (front matter `name`, `description`) kèm tùy ý `scripts/`, `references/`, `assets/`, thêm bằng file `.zip` hoặc thư mục (chọn, hoặc thả vào tab Skills). Gõ `/tên-skill` ở bất kỳ đâu trong tin nhắn để dùng. **Availability** của mỗi skill là Chat & Agent, Chat only hoặc Agent only (front matter `scope`; skill có `scripts/` mặc định là Agent only), còn **Manual only** (`manual: true`) giữ skill ngoài prompt cho tới khi bạn gọi. Chỉ Agent chạy được script của skill. **Create** tạo skill bằng Agent hoặc form; menu **⋯** của mỗi skill để sửa, tải về, thay hoặc xóa. Agent tạo skill giúp bạn được (`skill_create`): viết `SKILL.md` và script, chạy thử bằng `skill_run`; và sửa từng file (`skill_write`). **trev-search-lite** được cài sẵn; ba skill có sẵn khác nằm ở mục **Suggested**.
- **Web search:** các engine mà `web_search` thử, theo từng loại (Web, News, Academic), theo thứ tự, mỗi engine có giới hạn ngày; tool tìm kiếm MCP được thêm làm engine ở đây.
- Mỗi lần AI gọi tool MCP hoặc chạy script đều hỏi trước (Allow / Always allow / Deny).
- **/compact** tóm tắt chat dài để các tin sau tốn ít token hơn nhiều.

<p align="right">(<a href="#readme-top">lên đầu trang</a>)</p>

## Riêng tư

- Mỗi provider được gắn nhãn **Local** (chạy trên máy này, dữ liệu không ra ngoài), **Cloud** (gửi qua internet) hoặc **Paid** (cloud, tính tiền theo token, có giới hạn chi tiêu). 9router tính là cloud vì nó chuyển tiếp lên các model online.
- Dòng dưới ô chat luôn cho biết tin nhắn đi đâu. Gửi file cho model cloud sẽ hỏi lại trước.
- **Local only**, bật cho một Trev hay cả app, khiến server từ chối mọi provider cloud.
- Tên và bio chỉ gửi cho model local, trừ khi bạn cho phép gửi cả cho model cloud.
- **Khóa app** (tùy chọn): phải nhập mật khẩu thì app và API mới mở. Quên mật khẩu thì chạy `pnpm --dir server reset-lock`. Khóa app không mã hóa dữ liệu trên ổ; muốn mã hóa thì bật BitLocker hoặc Device encryption của Windows.
- Xóa chat, tin nhắn hay Trev thì xóa luôn file không còn dùng, và SQLite ghi đè vùng đã xóa (`secure_delete`).

## Cấu trúc dự án

```text
.
├── client/                 trang React (Vite); import dùng @/… cho client/src/
│   └── src/
│       ├── api/            gọi server, các query TanStack
│       ├── components/     chat, notebooks, agent, projects, models, help, ui-intelligent, ui (shadcn) …
│       ├── pages/          mỗi route một trang (router.tsx nối chúng lại)
│       ├── state/          store zustand
│       └── lib/            hàm thuần, kèm test
├── server/                 Express 5 + node:sqlite; dữ liệu ở server/data/
│   └── src/
│       ├── chat/           sinh câu trả lời (generate, stream, history), notebook, Studio, ảnh, giọng đọc, file Office và PDF
│       ├── models/         provider, Auto, llama.cpp, bộ chuyển cho Anthropic và Gemini, custom endpoint
│       ├── rag/            chia đoạn và tìm (BM25, embedding, rerank), OCR, ảnh trong tài liệu
│       ├── agent/          công cụ của agent trên folder, notebook và app; snapshot để Undo
│       ├── tools/          MCP và skill
│       ├── routes/         router Express
│       └── core/           database, lỗi HTTP, job chạy nền, mạng
├── desktop/                app desktop Tauri: trang thiết lập lần đầu, shell Rust, đóng gói bộ cài
├── scripts/                lệnh chạy pnpm dev và pnpm app
└── Trev LLM.bat            chạy app hằng ngày
```

Test nằm ở `server/tests/` và `client/tests/`, cùng cấu trúc với `src/`.

| Lệnh | Làm gì |
|---|---|
| `pnpm dev` | Chạy server và trang, tự tải lại khi sửa code |
| `pnpm app` | Build nếu cần rồi mở app trong cửa sổ riêng |
| `pnpm test` | Chạy test của server và client |
| `pnpm build` | Kiểm kiểu server, build client |
| `pnpm --filter server rag-eval data/rag-eval/<bộ>.json [--show]` | Chấm việc tìm đoạn của một notebook trên bộ câu hỏi có đáp án |

Không đưa lên git: `server/data/` (dữ liệu của app, có cả API key: đừng bao giờ commit), và ghi chú riêng trong `.agent/`, `.claude/` và `docs/`.

## Lộ trình

- [x] Notebook có trích dẫn, OCR, tóm tắt và Studio
- [x] Podcast có giọng đọc
- [x] Agent trên folder, notebook và trong app
- [x] Gọi thẳng API riêng của Claude và Gemini
- [x] Video bài giảng có thuyết minh, xuất ra MP4
- [ ] Đọc lại trang OCR khó bằng model có thị giác
- [ ] OCR nhanh hơn (Tesseract cài trên máy hoặc chạy trên GPU)
- [x] App desktop có bộ cài (Tauri)

## Đóng góp

Mọi đóng góp đều được hoan nghênh.

1. Fork repo và tạo nhánh (`git checkout -b feature/y-tuong-cua-ban`).
2. Dùng **pnpm**, giữ nguyên kiểu xuống dòng của từng file (repo lẫn CRLF và LF), và thêm một test nhỏ cho logic mới.
3. Đảm bảo `pnpm test` và `pnpm build` qua.
4. Mở pull request, ghi rõ đã đổi gì và đã kiểm thế nào.

## Giấy phép

Phát hành theo giấy phép MIT. Xem [`LICENSE`](LICENSE).

Logo các model lấy từ [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT); mỗi logo là nhãn hiệu của hãng đó.

## Lời cảm ơn

- [llama.cpp](https://github.com/ggml-org/llama.cpp), chạy model trên GPU ở nhà
- 9router, một địa chỉ cho nhiều model
- [Google NotebookLM](https://notebooklm.google), ý tưởng của Notebooks và Studio
- [Tesseract.js](https://tesseract.projectnaptha.com) và [PDF.js](https://mozilla.github.io/pdf.js)
- [shadcn/ui](https://ui.shadcn.com) và [LobeHub Icons](https://github.com/lobehub/lobe-icons)
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template), bố cục của README này

<p align="right">(<a href="#readme-top">lên đầu trang</a>)</p>
