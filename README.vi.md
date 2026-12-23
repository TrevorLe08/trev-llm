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

> **Phát triển với sự hỗ trợ của AI:** Dự án này được thiết kế và xây dựng với phần lớn hỗ trợ lập trình từ **Claude** và **Gemini**.

> AI có thể sai. Hãy dùng trích dẫn để kiểm lại, nhất là trước khi thi.

### Vì sao có dự án này

Trev LLM ban đầu ra đời từ một nhu cầu học tập cá nhân khá đơn giản: có một không gian **Chat & Notebooks** chạy ngay trên máy mình để nạp giáo trình, slide, sách scan, hỏi đáp có trích dẫn số trang đối chiếu được và tự tạo tài liệu ôn tập mà không phụ thuộc hoàn toàn vào các web app bên ngoài. Trong quá trình sử dụng hằng ngày cho việc học và làm đồ án, các phần **Trevs** (không gian project xuất file Office/slide) và **Agent** (tự động hoá tác vụ học tập, lập trình nhiều bước) dần phát triển thêm xoay quanh cốt lõi đó.

<p align="right">(<a href="#readme-top">lên đầu trang</a>)</p>

## Tính năng

| | |
|---|---|
| 📚 **Notebooks** | Không gian học kiểu Gemini Notebook: tối đa 300 nguồn (PDF, Word, PowerPoint, Excel, text, ảnh), trả lời có trích dẫn số trang được đối chiếu với đoạn nguồn, tìm theo từ khóa và theo nghĩa, tóm tắt cả cuốn sách, tìm nguồn mới trên web hoặc trong cơ sở dữ liệu học thuật, và xuất trích dẫn BibTeX / APA 7th từ metadata nguồn |
| 🔎 **Sách scan & slide** | PDF scan được đọc cục bộ bằng Tesseract native không tốn token, kèm role **Vision OCR** tuỳ chọn cho trang mờ/chữ viết tay và `source_clip` cắt/hiển thị sơ đồ, slide vẽ bằng shape ngay trong chat |
| 🧠 **Studio** | Study guide (kèm tóm tắt, ý chính, FAQ và bảng), flashcard, quiz (có chế độ Extend viết bài tập mới), sơ đồ tư duy, infographic (11 style, từ gọn tới chi tiết, tỉ lệ **Portrait / Landscape (16:9) / Square (1:1)**, có **Revise** & Undo), slide (10 kiểu, Presenter hoặc Detailed, nhúng ảnh/sơ đồ thật từ nguồn & tự crop sơ đồ PDF bằng vision, trình chiếu toàn màn hình, sửa riêng từng slide), podcast, cùng bảng so sánh và báo cáo nghiên cứu trên nhiều nguồn |
| 🎬 **Video** | Video giảng giải có thuyết minh, xuất MP4: slide theo 10 kiểu kèm ảnh minh hoạ hoặc ảnh/sơ đồ thật từ nguồn, một người đọc, từ Brief (~1 phút) tới Long (~9 phút), các slide chuyển cảnh mờ dần sang nhau, kèm **Revise slide** (chỉ đọc lại voice của slide đó, có Undo cả slide lẫn audio); ffmpeg ghép ngay trên máy trong vài giây |
| 🎧 **Podcast** | Sáu dạng (deep dive, tóm tắt nhanh, phê bình, tranh luận, talk show, bài giảng) với 1–4 giọng, từ ngắn tới dài, đọc bằng giọng Edge miễn phí hoặc giọng Gemini, OpenAI; trình phát có sóng âm và kịch bản bên cạnh |
| 🤖 **Agent** | Làm việc nhiều bước trong các project cục bộ nhiều thư mục (đọc, sửa nhiều chỗ một lúc, xoá và di chuyển file; chạy lệnh và dev server ở nền với ID `bg<N>` giữ nguyên qua lần mở lại; dùng tab Terminal tương tác ngay trong app; chạy thử phần mềm desktop; đọc và lướt web; xem lại diff và Undo cả lượt, một bước hay từng file; commit, push hoặc mở PR ngay trên repo git thường lẫn worktree; chạy `.trev/hooks.json` kèm xác nhận tin cậy SHA-256), trên các notebook hoặc ngay trong app, có chế độ 2 pha **Plan → Execute** (`Agent · Plan` kèm **Planning effort** riêng), mức duyệt, subagent giữ được lượt nối tiếp qua SQLite, subagent `browser` chuyên test giao diện live (`mode: "browser"`), bảng tách **Cost by role**, và **Ultracode** dùng worker song song |
| 🗂️ **Trevs** | Project có hướng dẫn và file nguồn riêng, nơi AI tạo file Word, Excel, PowerPoint, PDF, slide HTML và web app nhỏ; file có phiên bản, mở cạnh chat và sửa được ngay tại chỗ (văn bản, ô, slide `.deck.html` trực quan với 8 tay nắm đổi cỡ & đường gióng căn hàng) hoặc nhờ AI |
| 🧩 **Giao diện thông minh** | Biểu đồ, máy tính, checklist, mốc thời gian, so sánh, form, bộ flashcard và quiz theo cấp độ, vẽ ngay trong chat |
| 🖼️ **Tạo ảnh** | AI vẽ và sửa ảnh trong chat, Trev và Agent |
| 🔌 **Mọi loại model** | Provider OpenAI-compatible, Anthropic-compatible (Messages API, có prompt caching) và Google SDK (Gemini); llama.cpp do app tự bật; Auto chọn model cho từng tin nhắn |
| 📝 **Ghi chú** | Trình soạn ghi chú trong notebook: menu `/`, phím tắt Markdown, thanh công cụ khi bôi đen, trích dẫn dạng nhãn bấm mở đoạn nguồn, chế độ xem Markdown gốc và tự lưu |
| 🔒 **Riêng tư** | Mỗi provider gắn nhãn Local, Cloud hay Paid, chế độ **Local only** chặn cloud, chat bằng model local tự động giữ các tác vụ phụ (`Title`, `Decision`, viết commit, rerank) ở local, kèm khoá app tuỳ chọn và dòng dưới ô chat báo nơi gửi tin nhắn |
| 💸 **Chi phí và giới hạn** | Mọi lần gọi model kèm token, tỉ lệ prompt-cache hit, tiền tiết kiệm ước tính và chi phí, biểu đồ theo thời gian, tách theo model, provider, việc hay chế độ chat; chỉ báo độ ấm cache trực tiếp trên lượt chạy và subagent; giá gõ thẳng trong bảng Models; API key trả phí có hạn mức token mỗi ngày, giới hạn cho agent, hỏi trước prompt lớn và chặn vòng lặp |
| 🎨 **Giao diện** | Theme graphite dịu mắt với một màu nhấn và font Geist, sáng và tối, panel bên mờ kiểu kính; tự chọn bảng màu, font và ảnh hoặc video nền chạy lặp; kèm bé mèo chuối động tuỳ chọn ngồi trên thanh chat; **Lite mode** cho máy yếu |
| 🌐 **Hai ngôn ngữ** | Trang Help có sẵn trong app, 17 hướng dẫn kèm hình và modal **Changelog** (`v1.2.3`+) bằng tiếng Việt và tiếng Anh |

## Có gì mới ở 1.9.3

- **Cổng `finish` thông minh hơn, nhận diện dọn file tạm & chặn lặp bounce:** xoá file code tạm vừa tạo hoặc thư mục không chứa code bằng `ws_delete` không còn bắt chạy lại kiểm tra (`ws_move` giữ nguyên theo dõi), sửa code xoá trạng thái `failedCheck` cũ, lệnh nền kết thúc sớm cập nhật trạng thái check, giới hạn `maxRejects: 2` tránh vòng lặp sửa-lỗi vô hạn, và hướng dẫn dùng `sub_agent` (`mode: "browser"`) / `browser_*` thay cho script Playwright/Puppeteer viết tay.
- **Xử lý cảnh báo stderr `2>&1` trên PowerShell 5.1 & dọn `RUN_ENV`:** coi `NativeCommandError*` kèm `$LASTEXITCODE -eq 0` là thành công trên lệnh đơn và chuỗi `&&` / `||` (vẫn bắt lỗi thật và lỗi cmdlet), đồng thời bỏ `FORCE_COLOR` trong `RUN_ENV()` khi đã đặt `NO_COLOR=1` để tránh cảnh báo stderr của Node.js.
- **Đo context chuẩn hơn, tỉa ảnh/reasoning & nén screenshot JPEG:** tách `lastCompletionTokens` cho `Last reply` và auto-compact, tính thêm `reasoning_content` và ảnh inline kèm giới hạn scale `2.5×` trong `splitContext()`, đếm tổng số ảnh trong `pruneOldImages()` và tỉa sớm hơn trên cloud (`trigger = 4`), dọn `reasoning_content` cũ trong `dropOldResults()`, và tự nén ảnh cục bộ `> 128 KB` (trừ `.gif`) sang JPEG trong `screenshot` khi nhẹ hơn.
- **Bật GPU/WebGL cho headless Chromium & căn giữa `ZoomImage` toàn màn hình:** bật cờ GPU/ANGLE theo hệ điều hành trong `headlessArgs()` kèm tự fallback về render phần mềm nếu lỗi, và căn giữa hộp thoại phóng to ảnh `ZoomImage` theo toàn khung nhìn thay cho giới hạn `50vw`.
- **Giao diện chờ lệnh nền lâu (`wait_s >= 120`) & đếm số task đang chạy:** `command_output` từ 120s trở lên tự chuyển sang giao diện chờ gọn giống subagent (ẩn thẻ tool đang quay lúc live, mở khoá ô chat và tỉnh ngay khi bạn nhắn tin), đếm tổng subagent + background command (`N task(s) running` kèm đồng hồ), và gắn nhãn đếm task đang chạy lên `WaitLine` của `command_wait`.
- **Ẩn nút Stop trên mọi screenshot & ẩn con trỏ agent khi tự chụp:** `withHiddenOverlays` ẩn `agent-shield` (nút Stop) trên mọi ảnh AI chụp mà vẫn giữ con trỏ, nút **Save screenshot** của bạn (`?clean=1`) ẩn cả Stop lẫn `agent-cursor`/Thinking rồi khôi phục lại ngay, và chặn `hold` vẽ lại `agent-shield` giữa lúc tool đang thao tác.

*(Ở bản 1.9.2 trước đó: chuột Browser nhanh hơn, sửa Save screenshot & tải `blob:` trên desktop, hộp thoại chọn đường dẫn lưu cho mọi nút tải file, giữ trọn câu trả lời nháp, và nhận diện lệnh kiểm tra monorepo.)*

## Công nghệ

- **Client:** [React 19](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS v4](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com) (Radix), [TanStack Query](https://tanstack.com/query), [zustand](https://zustand.docs.pmnd.rs), [TipTap](https://tiptap.dev), [xterm.js](https://xtermjs.org), [Shiki](https://shiki.style), [KaTeX](https://katex.org), [AntV Infographic](https://github.com/antvis/Infographic), font [Geist](https://vercel.com/font)
- **Server:** [Node.js 24](https://nodejs.org) với SQLite có sẵn (`node:sqlite`, FTS5 để tìm), [Express 5](https://expressjs.com), [zod](https://zod.dev), `@lydell/node-pty`, [Puppeteer](https://pptr.dev) (`puppeteer-core`), [Chart.js](https://www.chartjs.org), [D3](https://d3js.org)
- **Model:** [OpenAI SDK](https://github.com/openai/openai-node), [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript), [Google Gen AI SDK](https://github.com/googleapis/js-genai), [llama.cpp](https://github.com/ggml-org/llama.cpp), [Model Context Protocol SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- **Tài liệu & Media:** [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) cài trên máy, [Tesseract.js](https://tesseract.projectnaptha.com), [unpdf](https://github.com/unjs/unpdf) (PDF.js), [docx](https://docx.js.org), [PptxGenJS](https://gitbrent.github.io/PptxGenJS), [PDFKit](https://pdfkit.org) và [FFmpeg](https://ffmpeg.org) (xuất video MP4)
- **Desktop:** [Tauri v2](https://v2.tauri.app) (Rust + bộ cài NSIS & webview gốc)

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
- **Giá:** bấm ô **Price** của một model ở tab Models của provider rồi gõ USD cho 1M token (input, cached, output), hoặc giá mỗi ảnh với model vẽ. Có giá thì mỗi câu trả lời hiện số tiền, trang Usage cộng tổng.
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

Trang **Models** có hai chế độ xem. **Chat models** liệt kê model chat của một provider (sao, context, giá, test, và menu **⋯** để chat, thử, chỉnh, ẩn hay gỡ). **Roles** có một thẻ cho mỗi việc khác cùng model đang đặt cho nó: **Embedding** và **Reranker** (tìm theo nghĩa trong notebook), **Image** (vẽ ảnh), **Video** (tạo clip ngắn), **Voice** (podcast và video), **Vision OCR** (đọc lại trang scan khó và fallback vision tự crop sơ đồ PDF), **Title** (đặt tên chat), **Decision** (model System One cho Auto, tìm lại trong notebook, lệnh rủi ro và kiểm tra secret) và **Agent** (**Plan** mặc định dùng model của lượt chạy kèm **Planning effort** riêng; **Subagents** linh hoạt; **Browser** ghim model vision cho subagent test trình duyệt). Mỗi vai trò mở ra cùng kiểu bảng như Chat models và dùng được **sub provider** (**Add a sub provider…**): địa chỉ, key và loại API riêng (OpenAI-compatible hoặc Google SDK). Anthropic không có API cho embedding, ảnh hay giọng đọc.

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
- **Slide:** 10 kiểu (Classic, Whiteboard, Neon, Editorial, Pop, Chalkboard, Blueprint, Notebook, Minimal, Glass), **Format** (Presenter: ít chữ, giải thích nằm trong ghi chú; Detailed: câu đầy đủ để tự đọc), nhúng ảnh thật từ tài liệu PDF/Word/PPTX & tự crop sơ đồ trên trang PDF bằng vision (kể cả khi chưa có model **Image**, fallback qua **Vision OCR** nếu cần), hoặc ảnh minh hoạ do model **Image** vẽ. Đổi kiểu sau khi tạo không tốn token, **Present** trình chiếu toàn màn hình (F), hoặc **Revise slide** (hỗ trợ gắn/đổi ảnh nguồn) để viết lại riêng slide đang xem, có **Undo**. Tải PDF, ảnh PNG hoặc file .zip chứa các ảnh. **Review the slides first** (slide và video) dừng lại khi chữ vừa viết xong để bạn sửa trước khi vẽ ảnh và thu giọng.
- **Infographic:** một poster dài gồm số liệu, biểu đồ và ý chính do app tự vẽ (chữ luôn đúng chính tả, công thức toán thành chữ thường), 11 style, ba mức chi tiết và tỉ lệ **Portrait / Landscape (16:9) / Square (1:1)** chọn được lúc tạo lẫn khi đang xem; đoạn trích chưa đối chiếu được có dấu **!** màu vàng; có **Revise** và **Undo** một bước. Tải SVG hoặc PNG đã nhúng font.
- **Video:** các slide (kèm ảnh vẽ hoặc ảnh/sơ đồ thật từ nguồn) với một người đọc ghi chú của từng slide, từ Brief (~1 phút, 4–5 slide) tới Long (8–9 phút); các slide mờ dần sang nhau và kết thúc bằng cảnh logo. **Revise slide** cho phép sửa và thu lại voice riêng từng slide rồi dựng lại MP4 (kèm **Undo** cả slide lẫn audio). File MP4 do ffmpeg ghép ngay trên máy.
- **Podcast:** sáu dạng (deep dive, tóm tắt nhanh, phê bình, tranh luận, talk show, bài giảng) với 1–4 giọng, ngắn, vừa hay dài. AI viết kịch bản trước, rồi đọc từng câu bằng model **Voice**. Trình phát có sóng âm, tốc độ, âm lượng, và kịch bản tô sáng câu đang đọc. Âm thanh nằm ở `server/data/studio-audio/`.
- **Tìm nguồn & Xuất trích dẫn:** ô ở đầu cột **Sources** tìm trên web, tin tức hoặc cơ sở dữ liệu học thuật (**Search**, khoảng mười nguồn trong chưa tới một phút, hoặc **Deep research** kèm báo cáo); tick nguồn muốn thêm trong **Discover sources**. Nguồn học thuật/web nhập về giữ nguyên metadata (`authors`, `year`, `venue`, `doi`, `arxiv`) để sao chép hoặc tải file **BibTeX (`.bib`)** và **APA 7th** qua **Export Citations** ở Sources hoặc nút chép nhanh trong **SourceView**.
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

**Approval** hỏi trước mọi thay đổi, chỉ hỏi trước lệnh và mục Studio, hoặc không hỏi gì; lệnh Git chỉ đọc (`git status`, `diff`, `log`…) không bao giờ phải duyệt. **/plan**, **/review**, **/debug**, **/first-test**, **/browser**, **/init** và **/learn** trong ô nhập bắt đầu các việc hay gặp. **Limits** (bước, token, tiền) mặc định không giới hạn, trừ khi bạn đặt. Chỉ riêng trong chế độ Agent, model **Plan** (bước đầu và khi sửa lỗi gọi tool, kèm tuỳ chọn **Planning effort** riêng và chỉ hiện 1 dòng `Exited plan mode` gọn khi thành công) đặt ở **Roles → Agent**; lệnh `/compact` (thủ công lẫn tự động) luôn chạy bằng model đang chọn của phiên chat. Subagent chạy bằng các model **Subagent** ở **Roles → Agent** (đặt nhiều model thì agent chọn một cho mỗi việc), riêng tác vụ kiểm tra UI/web/game mặc định giao cho subagent `browser` (`mode: "browser"`, có thể ghim model vision ở **Roles → Agent → Browser**, nếu không ghim sẽ fallback thẳng về **model thực thi** đang chạy và luôn được cấp tool khi bạn yêu cầu) phát live lên khung Browser và khung chat; tab **Cost** có thêm dropdown **Cost by role** tách riêng **Planner** / **Execute** / **Subagents**. **Effort** cho lượt agent đi từ Low tới **Max**; **Ultracode** cho model suy nghĩ ở mức cao nhất, gấp đôi giới hạn bước và token bạn đặt, giao việc song song cho **worker subagent** (`mode: "write"`) sửa file và chạy lệnh theo phạm vi tách biệt kèm khoá ghi theo file dưới cùng mức duyệt, và luôn được dặn kiểm chứng mọi thứ.

- **Nhắn khi agent đang làm:** **Enter** đưa tin vào hàng chờ để gửi sau khi chạy xong (tối đa 5); **Ctrl + Enter** nói ngay với agent, tự tách gọn phần làm dở phía trên thành lượt riêng rồi mở ngay bong bóng chat của bạn và lượt trả lời mới bên dưới để agent đọc trước bước kế tiếp.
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
- AI tạo được file chữ, code, **Word, Excel, PowerPoint và PDF**, slide và trang HTML. Với file Office, AI chỉ viết Markdown, app tự dựng file nên chữ Việt luôn đúng dấu. AI không bao giờ sửa file của bạn: muốn sửa thì nó tạo một bản sao đã sửa cạnh bản gốc. Còn file do AI viết thì thành phiên bản mới (tối đa 50), sửa được tại chỗ, từng mục, sửa trực quan với slide `.deck.html` (8 tay nắm đổi cỡ, đường gióng căn hàng, bấm xuyên khung bố cục kèm `↑ Parent`, co an toàn không tràn chữ và tự dọn overlay khi lưu), hoặc bôi đen một phần rồi dùng **Edit with AI**.
- **Add** tạo file từ mẫu (văn bản, slide Markdown, slide HTML, bảng tính, dashboard). Trang chạy trong hộp cát không có mạng; trang giữ được dữ liệu, hỏi AI sau khi hỏi bạn, và đọc được một tool MCP.
- Tải về luôn là file đính kèm, và tải script do AI viết sẽ hỏi lại trước. Hãy đọc code trước khi chạy.

### Ảnh và giọng đọc

- **Ảnh:** trong chat thường, Trev và Agent, AI vẽ hoặc sửa ảnh bằng `image_create`, dùng model **Image** (Roles; 9router `/v1/images/generations`, Gemini, Imagen, OpenAI). Notebook không có công cụ tạo ảnh. Trang **Generation** tạo ảnh và clip thẳng từ mô tả, có phiên bản và nhân vật dùng lại, hoặc qua khung chat agent cạnh bảng ảnh, tự viết prompt tiếng Anh rồi tạo.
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
- [x] Đọc lại trang OCR khó bằng model có thị giác
- [x] OCR nhanh hơn (ưu tiên Tesseract cài trên máy qua Settings → Storage, tự fallback về WASM)
- [x] Mở rộng OCR cho PDF scan trong chat thường và Trev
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

- **Claude Opus 5.5**, **Claude Fable 5.2** và **Gemini 4 Neon**, vì đã hỗ trợ lập trình xuyên suốt quá trình phát triển dự án
- [llama.cpp](https://github.com/ggml-org/llama.cpp), chạy model `.gguf` trên GPU ở nhà
- [9Router](https://github.com/decolua/9router), một cổng chung cho nhiều model cloud
- [Gemini Notebook](https://notebook.google/) (trước đây là NotebookLM), nguồn cảm hứng cho Notebooks và Studio
- [Tauri](https://v2.tauri.app), cho bộ cài desktop Windows và webview gốc
- [Model Context Protocol](https://modelcontextprotocol.io), kết nối công cụ và MCP server ngoài
- [Tesseract OCR](https://github.com/tesseract-ocr/tesseract), [Tesseract.js](https://tesseract.projectnaptha.com) và [unpdf](https://github.com/unjs/unpdf) ([PDF.js](https://mozilla.github.io/pdf.js)) để OCR cục bộ và đọc PDF
- [TipTap](https://tiptap.dev), [xterm.js](https://xtermjs.org), [Puppeteer](https://pptr.dev), [FFmpeg](https://ffmpeg.org) và [AntV Infographic](https://github.com/antvis/Infographic)
- [shadcn/ui](https://ui.shadcn.com), [Lucide](https://lucide.dev), [LobeHub Icons](https://github.com/lobehub/lobe-icons) và [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template), bố cục của README này

<p align="right">(<a href="#readme-top">lên đầu trang</a>)</p>
