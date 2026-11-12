import type { HelpLang } from './sections.ts';
import { gallery } from './gallery.ts';

// The Help guides (Markdown), one per section id and language. Button and menu names are written as they appear in the app.
// ![alt](help:name) is a screenshot: HelpPage swaps it for /help-img/<name>-light|dark.png to match the theme.
export const GUIDES: Record<string, Record<HelpLang, string>> = {
  'quick-start': {
    vi: `**Trev LLM là app dùng AI để phục vụ việc học.** Bạn đưa giáo trình, slide, đề cương vào, rồi:

- **Hỏi đáp có trích dẫn** từ chính tài liệu, kèm số trang để mở ra kiểm lại ([Notebooks](/help/notebooks)).
- **Tự tạo đồ ôn tập:** study guide, flashcard, quiz (cả bài tập mới phát triển từ tài liệu), mind map, slide, infographic, và **podcast** bài giảng hay trò chuyện có giọng đọc.
- **Lập và theo dõi kế hoạch học**, ghi lại lỗi sai để ôn, nhờ **Agent** làm việc nhiều bước như giải bài trong sách, viết và chạy code bài tập ([Agent](/help/agent)).
- Chạy được **hoàn toàn trên máy** bằng model local, để tài liệu và câu hỏi không ra khỏi máy ([Riêng tư](/help/privacy)).

AI có thể sai. Hãy dùng trích dẫn để kiểm lại, nhất là trước khi thi.

## Trước hết: nối với model

Trev LLM không tự mang theo model. Bạn nối nó với một **provider** (nơi model chạy), rồi chọn model để chat. Có ba cách:

- **API key của hãng:** OpenAI, Google Gemini, Anthropic Claude, OpenRouter. Nhanh nhất, trả tiền theo lượng dùng tùy gói của hãng.
- **Model chạy trên máy bạn:** llama.cpp (app tự bật khi cần) hoặc một server có sẵn như Ollama. Chạy offline, tin nhắn không ra khỏi máy.
- **Cổng trung gian như 9router:** một địa chỉ duy nhất gom nhiều model.

## Bước 1. Thêm provider

Vào **Settings → Providers → Add provider**. Ô **Service** là danh sách làm sẵn:

![Danh sách Service khi thêm provider](help:provider-service)

Chọn một hãng thì app tự điền tên, loại và địa chỉ, bạn chỉ còn dán API key:

![Form thêm provider Google Gemini](help:provider-add)

1. **Service:** chọn OpenAI, Google Gemini, Anthropic Claude hoặc OpenRouter. Chọn **Other** cho 9router hoặc server khác (mặc định \`http://localhost:20128/v1\`).
2. **Name:** tên hiển thị, sửa tùy ý. Icon bên trái ô Name đổi được (xem phần [Models và icon](/help/models)).
3. **Type:** loại API mà provider nói. Chọn Service là app tự điền.
   - **OpenAI-compatible:** OpenAI, OpenRouter, 9router, Ollama và hầu hết server khác.
   - **Anthropic-compatible:** API Messages của Anthropic. Claude đi thẳng qua API này để có prompt caching (gửi lại cả cuộc chat ở mỗi vòng tool chỉ tốn khoảng một phần mười). Dịch vụ khác nói cùng API này cũng dùng được.
   - **Google SDK (Gemini):** API riêng của Google qua bộ Google Gen AI SDK, không qua lớp OpenAI của Google. Địa chỉ là \`https://generativelanguage.googleapis.com\`, key lấy từ Google AI Studio. Chat, embedding, ảnh (Gemini và Imagen) và giọng đọc đều đi đường này.
4. **API key:** dòng nhỏ dưới ô có link **Get an API key** dẫn thẳng tới trang lấy key của hãng. Key chỉ lưu trên máy này và không bao giờ gửi ngược về trình duyệt.
5. **Where it runs:** *Internet (cloud)* hay *This computer (local)*. Việc này quyết định quyền riêng tư, xem [Riêng tư](/help/privacy). Hãng online luôn là cloud.
6. Bấm **Add**, rồi **Test connection** để chắc key và địa chỉ đúng.

> Dùng Ollama: chọn **Other**, đặt Base URL là \`http://localhost:11434/v1\`. Cổng 11434 được nhận là Local. Dùng model \`.gguf\` trực tiếp thì không cần provider này: chọn provider **llama.cpp** và xem [Models và icon](/help/models).

## Bước 2. Chọn provider và model

Ở thanh trên cùng, ô bên trái là **provider**, ô bên phải là **model**:

![Danh sách model ở thanh trên](help:model-picker)

- **Auto** tự chọn model hợp với từng tin nhắn: model gắn sao ⭐ trước, rồi model rẻ hơn; việc khó (code, suy luận) thì model mạnh trước.
- Chữ **Online** cho biết máy đang có internet. Khi mất mạng, provider cloud bị khóa và chỉ còn model local.
- Nút **bình thí nghiệm** gửi thử một tin ngắn để biết model có trả lời được không, nên bấm trước khi chat dài.
- Nút **thanh trượt** mở cài đặt riêng của model (system prompt, tham số).
- Nút ở góc phải bật tắt **panel bên phải** (Context, công cụ, file đã gửi).

> Một chat luôn dùng một provider. Ô provider có biểu tượng ổ khóa nghĩa là chat này đã gắn với provider đó; muốn dùng provider khác thì mở chat mới.

## Bước 3. Chat

![Một cuộc chat](help:chat)

Gõ tin nhắn ở ô dưới cùng. **Enter** để gửi, **Shift + Enter** để xuống dòng. Dòng nhỏ dưới ô nhập cho biết tin nhắn đi đâu (Local hay Cloud và tới provider nào). Chat tự đặt tên và nằm ở danh sách **Chats** bên trái.

## Làm quen thanh bên

![Thanh bên](help:sidebar)

- **New chat** mở cuộc chat mới, nút bên cạnh thu gọn thanh bên.
- **Search** (hoặc **Ctrl + K**) tìm chat, lượt agent, Trev, notebook, bài Help và trang. Xem [Chat hiệu quả](/help/chat).
- **Trevs:** mỗi Trev là một thư mục chat có chung hướng dẫn và file nguồn, xem [Trevs](/help/projects). Nút thư mục có dấu + tạo Trev mới.
- **Notebooks:** học và nghiên cứu từ tài liệu, có trích dẫn và Studio, xem [Notebooks](/help/notebooks).
- **Agent** (icon robot): giao một việc nhiều bước, AI tự làm trên một folder của máy hoặc trên các notebook của bạn, xem [Agent](/help/agent).
- **Chats:** mỗi dòng có menu **…** để **Rename**, **Move to Trev** hoặc **Delete**.
- **Manage** mở Models, Usage, MCP, Skills và Settings. **Profile** ở dưới cùng mở hồ sơ của bạn.
- **Cửa sổ hẹp** (từ 1024 px trở xuống: nửa màn hình PC, iPad): thanh bên thu thành dải icon. Mở ra thì nó trượt đè lên trang, phía sau tối lại; bấm vào chỗ tối, nhấn **Esc** hoặc mở một chat để đóng. Panel bên phải của chat và hai cột của notebook cũng vậy, mỗi lúc một cái.

## Làm gì tiếp theo

- Học từ tài liệu của bạn: [Notebooks](/help/notebooks).
- Muốn chat tốt hơn: [Chat hiệu quả](/help/chat).
- Muốn đỡ tốn tiền và token: [Token và context](/help/context).
- Làm việc dài với tài liệu: [Trevs](/help/projects).
`,
    en: `**Trev LLM is an app that uses AI to help you study.** Put in your textbooks, slides and course outlines, then:

- **Ask questions with citations** from the documents themselves, with page numbers to open and check ([Notebooks](/help/notebooks)).
- **Make revision material:** study guides, flashcards, quizzes (including new problems developed from the material), mind maps, slides, infographics, and spoken **podcasts**, as a lesson or a conversation.
- **Plan your study and follow it**, keep a note of your mistakes to review, and give the **Agent** multi-step work such as solving exercises from the book or writing and running exercise code ([Agent](/help/agent)).
- Run **entirely on your computer** with local models, so your documents and questions never leave it ([Privacy](/help/privacy)).

AI can be wrong. Use the citations to check, especially before an exam.

## First: connect a model

Trev LLM does not come with models. You connect it to a **provider** (where a model runs) and pick a model to chat with. There are three ways:

- **A company's API key:** OpenAI, Google Gemini, Anthropic Claude, OpenRouter. The quickest; you pay by usage, depending on the company's plan.
- **Models on your own computer:** llama.cpp (the app starts it when needed) or a server you already run such as Ollama. Works offline; messages never leave the computer.
- **A gateway like 9router:** one address that gathers many models.

## Step 1. Add a provider

Go to **Settings → Providers → Add provider**. The **Service** field is a ready-made list:

![The Service list when adding a provider](help:provider-service)

Pick a company and the app fills in the name, type and address; you only paste the API key:

![The form for adding Google Gemini](help:provider-add)

1. **Service:** OpenAI, Google Gemini, Anthropic Claude or OpenRouter. Pick **Other** for 9router or another server (default \`http://localhost:20128/v1\`).
2. **Name:** the display name, change it freely. The icon left of Name can be changed too (see [Models and icons](/help/models)).
3. **Type:** the API the provider speaks. Picking a Service fills it in.
   - **OpenAI-compatible:** OpenAI, OpenRouter, 9router, Ollama and most other servers.
   - **Anthropic-compatible:** Anthropic's Messages API. Claude goes straight through it for prompt caching (sending the whole chat again on every tool round costs about a tenth). Other services that speak the same API work too.
   - **Google SDK (Gemini):** Google's own API through the Google Gen AI SDK, not Google's OpenAI layer. The address is \`https://generativelanguage.googleapis.com\` and the key comes from Google AI Studio. Chat, embeddings, pictures (Gemini and Imagen) and voices all go this way.
4. **API key:** the small line under the field has a **Get an API key** link to the company's key page. The key is stored on this computer only and is never sent back to the browser.
5. **Where it runs:** *Internet (cloud)* or *This computer (local)*. This drives your privacy, see [Privacy](/help/privacy). Online companies are always cloud.
6. Press **Add**, then **Test connection** to make sure the key and address work.

> Using Ollama: pick **Other** and set the Base URL to \`http://localhost:11434/v1\`. Port 11434 is recognised as Local. For \`.gguf\` files you don't need this: choose the **llama.cpp** provider and see [Models and icons](/help/models).

## Step 2. Pick a provider and a model

In the top bar, the left box is the **provider** and the right box is the **model**:

![The model list in the top bar](help:model-picker)

- **Auto** picks a model that suits each message: starred ⭐ models first, then cheaper ones; for hard work (code, reasoning) the stronger models first.
- **Online** shows the computer has internet. When offline, cloud providers are locked and only local models remain.
- The **flask** button sends a short test message to see whether the model answers; press it before a long chat.
- The **sliders** button opens that model's own settings (system prompt, parameters).
- The button at the far right shows or hides the **right panel** (Context, tools, files sent).

> A chat always stays on one provider. A padlock on the provider box means this chat is tied to it; open a new chat to use another provider.

## Step 3. Chat

![A chat](help:chat)

Type in the box at the bottom. **Enter** sends, **Shift + Enter** starts a new line. The small line under the box says where the message goes (Local or Cloud, and to which provider). The chat names itself and appears in the **Chats** list on the left.

## Get to know the sidebar

![The sidebar](help:sidebar)

- **New chat** opens a fresh chat; the button next to it collapses the sidebar.
- **Search** (or **Ctrl + K**) finds chats, agent runs, Trevs, notebooks, Help guides and pages. See [Chatting well](/help/chat).
- **Trevs:** a Trev is a folder of chats that share instructions and source files, see [Trevs](/help/projects). The folder button with a + makes a new one.
- **Notebooks:** study and research from your documents, with citations and Studio, see [Notebooks](/help/notebooks).
- **Agent** (the robot icon): give a task of several steps that the AI does by itself, in a folder on this computer or in your notebooks, see [Agent](/help/agent).
- **Chats:** every row has a **…** menu with **Rename**, **Move to Trev** and **Delete**.
- **Manage** opens Models, Usage, MCP, Skills and Settings. **Profile** at the bottom opens your profile.
- **Narrow windows** (1024 px or less: half a PC screen, an iPad): the sidebar shrinks to a strip of icons. Opened, it slides over the page, which is dimmed behind it; click the dimmed part, press **Esc** or open a chat to close it. The chat's right panel and a notebook's two columns work the same way, one at a time.

## What next

- Study from your own documents: [Notebooks](/help/notebooks).
- Better chats: [Chatting well](/help/chat).
- Spend fewer tokens and less money: [Tokens and context](/help/context).
- Long work with documents: [Trevs](/help/projects).
`,
  },

  chat: {
    vi: `Phần này gom những thứ bạn dùng mỗi ngày ở ô nhập tin nhắn.

![Ô nhập tin nhắn](help:composer)

## Gửi và đính kèm

- **Enter** gửi, **Shift + Enter** xuống dòng.
- Nút **kẹp giấy** (hoặc kéo thả file vào ô chat) để đính kèm. Nhận ảnh và tài liệu (PDF, Word, Excel, PowerPoint, txt, md, csv), tối đa 20 MB mỗi file.
- Ảnh chỉ model có khả năng nhìn (vision) mới đọc được. Model không có vision thì app báo khi bạn gửi.
- Code hoặc cả thư mục thì đưa vào **Trev** thay vì đính kèm, xem [Trevs](/help/projects).
- Gửi file bằng model **cloud** sẽ hỏi lại trước vì file rời khỏi máy.

## Thinking (mức suy nghĩ)

Nút **Thinking** chọn model nghĩ nhiều hay ít trước khi trả lời: **Off / Low / Medium / High**, hoặc **Default** (theo cài đặt của model). Chỉ hiện với model có hỗ trợ suy nghĩ.

- Câu hỏi đơn giản (dịch, sửa chính tả, tóm tắt ngắn): Off hoặc Low cho nhanh và rẻ.
- Toán, lập trình khó, lập luận nhiều bước: Medium hoặc High.
- Phần suy nghĩ tính vào token, nên High luôn tốn hơn.

## Tools và Profile

- **Tools on/off:** cho phép model dùng MCP và skill. Mỗi lần chạy lệnh hoặc gọi MCP đều hiện thẻ hỏi **Allow / Always allow / Deny** ngay trên ô chat. Xem [MCP](/help/mcp) và [Skills](/help/skills). Model phải hỗ trợ tool calling.
- **Profile on/off:** gửi hay không gửi tên và bio của bạn kèm tin nhắn. Với model cloud, mặc định chỉ gửi khi bạn cho phép ở Settings → Privacy, xem [Riêng tư](/help/privacy).

## Gõ / để gọi lệnh và skill

Gõ \`/\` ở bất kỳ đâu trong tin nhắn (đầu ô hoặc sau dấu cách), danh sách gợi ý hiện ra. **Tab** hoặc **Enter** chọn nhanh.

![Danh sách lệnh và skill khi gõ /](help:slash)

- **/compact** tóm tắt chat để giải phóng context, xem [Token và context](/help/context). Có thể thêm yêu cầu phía sau, ví dụ \`/compact giữ lại các quyết định về code\`.
- **/tên-skill** gọi một skill bạn đã cài, xem [Skills](/help/skills).

## Sửa tin nhắn, nhánh và trả lời lại

- **Sửa tin nhắn** của bạn không ghi đè: nó tạo một **nhánh** mới. Mũi tên **‹ ›** dưới tin nhắn để chuyển giữa các nhánh, nên bạn thử câu hỏi khác mà không mất câu trả lời cũ.
- **Regenerate** bắt model trả lời lại câu hỏi đó, cũng thành nhánh mới.
- **Stop** dừng câu trả lời đang chạy, phần đã viết được giữ lại.

## Tìm kiếm nhanh

Bấm ô **Search** ở thanh bên hoặc nhấn **Ctrl + K** ở bất kỳ đâu:

![Hộp tìm kiếm](help:search)

- Chưa gõ gì: hiện **Recents** (chat gần đây) và **Actions** (New chat, New agent task, New Trev, New notebook).
- Khi gõ: tìm trong tiêu đề **và nội dung** các chat và lượt agent, tên Trev, tên notebook, **các bài Help** (tên bài và cả nội dung, tiếng Việt lẫn tiếng Anh) và các trang (Trevs, Notebooks, Agent, Models, Usage, MCP, Skills, Settings, Help).
- Chat thuộc Trev hay notebook hiện kèm tên của nó; lượt agent có icon robot, kèm tên folder của nó. Trev và notebook hiện đúng icon bạn chọn.
- Các tab **All / Chats / Trevs / Notebooks / Help / Pages** lọc theo loại. Phím **Tab** đổi tab, **↑ ↓** di chuyển, **Enter** mở, **Esc** đóng.

## Panel bên phải

Nút ở góc trên phải bật tắt panel. Nó cho biết chat đã dùng bao nhiêu token, skill nào, công cụ nào và file nào đã được gửi. Chi tiết ở [Token và context](/help/context). Trên cửa sổ hẹp panel trượt đè lên chat, có nút đóng ở thanh tiêu đề của nó.

## Đọc một câu trả lời

- **Phần suy nghĩ** (khi model có nghĩ): dòng **Thinking…** cho biết model đang nghĩ tới bước nào; xong thì ghi **Thought for …** và tự gập lại, bấm để mở. Mỗi đoạn có tiêu đề là một mục có icon và đường kẻ dọc. Nghĩ dài thì phần này cao cố định và cuộn bên trong; khi đang nghĩ nó tự cuộn theo chữ mới, trừ khi bạn kéo lên để đọc.
- **Các bước dùng công cụ** gom dưới một dòng tóm tắt, ví dụ "Read 2 files, changed a file, ran a command **+20 −3**". Số xanh là dòng thêm, số đỏ là dòng xoá. Bấm dòng tóm tắt để mở; mỗi công cụ là một dòng ("Edited main.cpp +1"), bấm vào để xem tham số và kết quả.
- Tin nhắn **bạn gửi** mà dài (hơn khoảng 12 dòng) được thu gọn, mờ dần ở đáy: bấm **Show more** để xem hết, **Show less** để thu lại.

## Câu trả lời có file và giao diện

- Nhờ AI làm file Word, Excel, PowerPoint hay PDF thì file hiện ngay dưới câu trả lời để tải về, xem [AI tạo file](/help/files).
- AI có thể trả lời bằng biểu đồ, máy tính, checklist hay quiz bấm được ngay trong chat, xem [Giao diện thông minh](/help/interactive).

## Tạo ảnh

- Chọn model vẽ ở trang **Models**, tab **Image**: provider (9Router, Google Gemini, hoặc một server tạo ảnh chạy trên máy có API ảnh kiểu OpenAI), rồi model, rồi **Use this model**. Gõ một câu và bấm **Try** để xem thử một ảnh, ảnh thử không được lưu. Chưa chọn model thì AI không được đưa công cụ vẽ.
- Sau đó cứ nhờ trong chat: "vẽ con cáo trong tuyết". AI gọi công cụ **image_create**. Lần đầu app hỏi **Allow / Always allow / Deny**, vì mỗi ảnh có thể tốn tiền.
- Muốn sửa ảnh thì nói ảnh nào và sửa gì: "đổi nền ảnh fox.png thành màu xanh". AI sửa được ảnh bạn gửi, ảnh nó đã vẽ trong chat, hoặc file ảnh trong Trev hay folder của agent. Chỉ model nhận ảnh đầu vào (như Gemini Nano Banana) mới sửa đúng ảnh cũ. Model chỉ vẽ từ chữ (như Flux 1) sẽ vẽ một ảnh mới theo mô tả.
- Ảnh nằm ở đâu:
  - Chat thường: dưới câu trả lời. Bấm để phóng to, bấm tên để tải về.
  - Trev: thành file của Trev, trong mục **Created by AI**.
  - Agent có folder: được ghi vào folder (Undo xoá được), và cũng hiện trong chat.
- **Notebook không vẽ**, vì ảnh do AI vẽ không phải là nguồn.
- Model trên mạng (cloud) nhận câu mô tả và các ảnh dùng để sửa. Chế độ Local only chặn chúng. Chi phí xem ở trang **Usage**, mục **Pictures**.

## Mẹo

- Mỗi chủ đề một chat. Chat dài và lẫn nhiều thứ làm model chậm, tốn token và dễ nhầm.
- Nói rõ vai trò, định dạng và độ dài mong muốn ở ngay tin đầu. Muốn luôn như vậy thì dùng [Cá nhân hóa](/help/personalization) hoặc Instructions của Trev.
- Không hài lòng với câu trả lời? Sửa câu hỏi cho cụ thể hơn thay vì nhắn thêm nhiều lượt sửa.
`,
    en: `This part covers what you use every day around the message box.

![The message box](help:composer)

## Sending and attaching

- **Enter** sends, **Shift + Enter** starts a new line.
- The **paperclip** button (or dropping files on the chat box) attaches. Images and documents are accepted (PDF, Word, Excel, PowerPoint, txt, md, csv), up to 20 MB each.
- Only models that can see (vision) read images. For a model without vision the app tells you when you send.
- Code or whole folders belong in a **Trev**, not attachments, see [Trevs](/help/projects).
- Sending files to a **cloud** model asks first, since the files leave your computer.

## Thinking

The **Thinking** button sets how much the model thinks before answering: **Off / Low / Medium / High**, or **Default** (the model's own setting). It only shows for models that support thinking.

- Simple questions (translation, spell check, short summaries): Off or Low, faster and cheaper.
- Maths, hard coding, multi-step reasoning: Medium or High.
- Thinking counts as tokens, so High always costs more.

## Tools and Profile

- **Tools on/off:** lets the model use MCP servers and skills. Every command or MCP call shows a card asking **Allow / Always allow / Deny**, right above the chat box. See [MCP](/help/mcp) and [Skills](/help/skills). The model must support tool calling.
- **Profile on/off:** whether your name and bio go with the message. For cloud models they are only sent when you allow it in Settings → Privacy, see [Privacy](/help/privacy).

## Type / for commands and skills

Type \`/\` anywhere in a message (at the start or after a space) and suggestions appear. **Tab** or **Enter** picks one.

![The command and skill list after typing /](help:slash)

- **/compact** summarises the chat to free up context, see [Tokens and context](/help/context). You can add a request after it, e.g. \`/compact keep the code decisions\`.
- **/skill-name** runs a skill you installed, see [Skills](/help/skills).

## Editing, branches and regenerating

- **Editing** one of your messages does not overwrite it: it starts a new **branch**. The **‹ ›** arrows under a message switch between branches, so you can try another question without losing the old answer.
- **Regenerate** makes the model answer that question again, also as a new branch.
- **Stop** ends the running answer; what was written is kept.

## Quick search

Click **Search** in the sidebar or press **Ctrl + K** anywhere:

![The search box](help:search)

- Nothing typed yet: **Recents** (latest chats) and **Actions** (New chat, New agent task, New Trev, New notebook).
- While typing: searches the titles **and message text** of chats and agent runs, Trev names, notebook names, **the Help guides** (their titles and text, in Vietnamese and English) and pages (Trevs, Notebooks, Agent, Models, Usage, MCP, Skills, Settings, Help).
- A chat in a Trev or notebook shows its name; an agent run has a robot icon and its folder's name. Trevs and notebooks show the icon you picked.
- The **All / Chats / Trevs / Notebooks / Help / Pages** tabs filter by kind. **Tab** changes tab, **↑ ↓** moves, **Enter** opens, **Esc** closes.

## The right panel

The button at the top right shows or hides it. It tells you how many tokens the chat used, which skills, tools and files were involved. Details in [Tokens and context](/help/context). On a narrow window it slides over the chat, with a close button in its own title bar.

## Reading an answer

- **Thinking** (when the model thinks): the **Thinking…** line shows the step the model is on; once done it says **Thought for …** and folds away, click to open it. Each part with a title is a step with an icon and a line down the side. Long thinking stays at a fixed height and scrolls inside; while thinking it follows the new text, unless you scrolled up to read.
- **Tool steps** sit under one summary line, e.g. "Read 2 files, changed a file, ran a command **+20 −3**": green is lines added, red lines removed. Click the summary to open it; each tool is one line ("Edited main.cpp +1"), click it for the arguments and the result.
- A long message **you sent** (more than about 12 lines) is folded and fades out at the bottom: **Show more** shows it all, **Show less** folds it again.

## Answers with files and interfaces

- Ask the AI for a Word, Excel, PowerPoint or PDF file and it appears right under the answer to download, see [AI-made files](/help/files).
- The AI can answer with charts, calculators, checklists or quizzes you can click in the chat, see [Interactive answers](/help/interactive).

## Making pictures

- Pick the drawing model on the **Models** page, **Image** tab: the provider (9Router, Google Gemini, or an image server on your computer with an OpenAI-style images API), then the model, then **Use this model**. Type a sentence and click **Try** to see one picture; it is not kept. Without a model here the AI is not given the drawing tool.
- Then just ask in a chat: "draw a fox in the snow". The AI calls the **image_create** tool. The first time the app asks **Allow / Always allow / Deny**, since each picture may cost money.
- To change a picture, say which one and what to change: "make the background of fox.png blue". The AI can change a picture you sent, one it drew in the chat, or an image file in the Trev or the agent's folder. Only a model that takes a picture in (like Gemini Nano Banana) changes the old one; a text-only model (like Flux 1) draws a new picture from the description.
- Where pictures go:
  - An ordinary chat: under the answer. Click it to zoom, click its name to download.
  - A Trev: it becomes a Trev file, under **Created by AI**.
  - An agent with a folder: written in the folder (Undo removes it), and shown in the chat too.
- **Notebooks do not draw**: a picture the AI drew is not a source.
- A cloud model gets the description and the pictures to change. Local only mode blocks them. The cost is on the **Usage** page, under **Pictures**.

## Tips

- One topic per chat. Long chats about many things are slower, cost more and confuse the model.
- State the role, format and length you want in the first message. To make that permanent use [Personalization](/help/personalization) or a Trev's Instructions.
- Not happy with an answer? Edit the question to be more specific instead of sending many correction turns.
`,
  },

  context: {
    vi: `Mỗi lần bạn gửi tin, model nhận lại **toàn bộ** cuộc trò chuyện (cộng hướng dẫn hệ thống, file, công cụ). Chat càng dài thì mỗi tin càng tốn token, càng chậm, và cuối cùng chạm giới hạn của model. Panel **Context** giúp bạn nhìn thấy điều đó.

![Panel Context](help:context)

## Đọc ô Context

- Dòng đầu: phần trăm đã dùng và **đã dùng / giới hạn** (ví dụ \`2k / 1M\`).
- Thanh màu và danh sách bên dưới chia ra từng phần: **Messages**, **Summary (/compact)**, **System prompt**, **Trev files**, **MCP tools**, **Skills**, **Attachments**, **Images**, rồi **Last reply** (câu trả lời gần nhất) và **Free** (còn trống).
- Dòng chú thích nhỏ: *Total from the provider; the breakdown is estimated.* Tổng số do provider báo, còn cách chia ra là ước lượng.

Panel còn có **Skills used**, **Tools used** và một mục cuối: **Files sent** ở chat thường (chat Trev không đính kèm file; nó có mục **Sources** liệt kê file của Trev).

## Giới hạn của model lấy từ đâu

| Provider | Giới hạn context |
|---|---|
| Google Gemini | Lấy từ danh sách model riêng của Google |
| Anthropic Claude | Lấy từ \`max_input_tokens\` |
| OpenRouter | Provider báo sẵn |
| llama.cpp | Theo cấu hình nạp model |
| OpenAI | **Không công bố** trong danh sách model, nên chỉ hiện số token đã dùng |

## Dùng /compact khi chat dài

Khi thanh Context đầy dần, gõ **/compact** (có thể thêm yêu cầu, ví dụ \`/compact giữ lại các quyết định về code\`).

- Model tóm tắt cuộc trò chuyện. Từ tin sau, nó chỉ nhận **bản tóm tắt + tin mới**, nên rẻ và nhanh hơn.
- Bản tóm tắt hiện thành dải *Conversation compacted*, bấm vào để đọc. Tóm tắt xong, **các tin trước đó bị xóa hẳn** (cả các nhánh) để chat gọn lại; file AI đã tạo trong đó vẫn tải được ngay dưới dải tóm tắt.
- Ô **Context** cập nhật ngay: phần Messages về 0, chỉ còn bản tóm tắt. Câu trả lời kế tiếp cho số thật.

## Trang Usage

Manage → **Usage**: mọi lần app gọi model (chat, viết lại câu hỏi khi tìm trong notebook, /compact, Studio, tóm tắt nguồn, embedding) cùng số token nhà cung cấp đếm được, theo **Today / 24h / 7 days / 30 days / All**: tổng, biểu đồ theo giờ hoặc ngày, theo provider, theo việc, theo model và các lần gọi gần nhất. Cột tiền chỉ có khi model có giá (nhập ở danh sách **Prices** trên trang Models hoặc Settings của model, hoặc provider tự báo như OpenRouter); đây là ước tính, không phải hóa đơn. Xóa chat thì số liệu vẫn còn.

- Số token ghi đầy đủ (1,412,345 chứ không làm tròn thành 1.4M), để so được với trang của nhà cung cấp.
- Embedding qua Gemini (Google hay 9Router) không báo số token, nên app ước lượng theo độ dài văn bản. Các lần gọi trước khi có ước lượng này vẫn ghi 0.
- **Latest calls** hiện 10 lần gọi mỗi trang, mới nhất trước; dùng hai nút mũi tên ở cuối bảng để xem các trang cũ hơn.
![Trang Usage trong 7 ngày](help:usage)

- **Ô tìm kiếm** lọc theo tên model, tên provider hoặc tên chat. **Show filters** mở các tag *What for*, *Provider*, *Model*: bấm một lần để chỉ lấy tag đó (xanh), bấm lần hai để loại tag đó ra (đỏ, gạch ngang), bấm lần ba để bỏ. *Model* là một menu giống ô chọn model (có icon và số lần gọi), bấm từng dòng cũng xoay vòng như vậy; model đã chọn hiện thành tag bên cạnh. Trong cùng một nhóm, các tag được chọn tính là "một trong số đó"; giữa các nhóm thì phải khớp tất cả. Mọi số liệu, biểu đồ và bảng đều theo bộ lọc.

![Bộ lọc: lấy Chat replies và Question rewrites, loại Google Gemini](help:usage-filters)

## Cách tiết kiệm token

1. **Mỗi chủ đề một chat.** Đây là cách hiệu quả nhất.
2. **Việc dễ dùng model nhỏ hoặc local** (dịch, tóm tắt ngắn); để model mạnh cho việc khó. Gắn sao ⭐ các model bạn tin dùng, Auto sẽ ưu tiên chúng.
3. **Thinking thấp** cho câu hỏi đơn giản, xem [Chat hiệu quả](/help/chat).
4. **Tài liệu dùng nhiều lần** đưa vào [Trev](/help/projects) thay vì đính kèm lại mỗi chat.
5. **Tắt Tools** khi không cần: danh sách công cụ MCP và skill cũng chiếm context (dòng *MCP tools* và *Skills*).
6. **Đừng dán cả file lớn** khi chỉ cần vài đoạn.
7. Với Trev nhiều file: để model tự tìm file bằng công cụ thay vì gửi nguyên văn, xem [Trevs](/help/projects).
8. **Studio:** chọn model rẻ trước khi bấm tạo, xem [Notebooks](/help/notebooks).
9. Xem tiền và token đi đâu ở trang **Usage** (phần trên), lọc theo việc hoặc model để tìm chỗ tốn nhất.
`,
    en: `Every time you send a message, the model receives the **whole** conversation again (plus system instructions, files and tools). The longer a chat gets, the more tokens each message costs, the slower it is, and in the end it hits the model's limit. The **Context** panel makes this visible.

![The Context panel](help:context)

## Reading the Context panel

- Top line: the percentage used and **used / limit** (for example \`2k / 1M\`).
- The coloured bar and the list below split it into parts: **Messages**, **Summary (/compact)**, **System prompt**, **Trev files**, **MCP tools**, **Skills**, **Attachments**, **Images**, then **Last reply** and **Free**.
- The small note: *Total from the provider; the breakdown is estimated.* The total comes from the provider, the split is an estimate.

The panel also lists **Skills used**, **Tools used** and a last section: **Files sent** in a normal chat (Trev chats take no attachments; they get a **Sources** section listing the Trev's files instead).

## Where a model's limit comes from

| Provider | Context limit |
|---|---|
| Google Gemini | From Google's own model list |
| Anthropic Claude | From \`max_input_tokens\` |
| OpenRouter | Reported by the provider |
| llama.cpp | From the model's load settings |
| OpenAI | **Not published** in the model list, so only tokens used are shown |

## Use /compact in long chats

When the Context bar fills up, type **/compact** (optionally with a request, e.g. \`/compact keep the code decisions\`).

- The model summarises the conversation. From the next message it only receives the **summary + new messages**, which is cheaper and faster.
- The summary appears as a *Conversation compacted* strip you can click to read. Once it is written, **the earlier messages are deleted** (every branch) to keep the chat short; files the AI made in them can still be downloaded under the strip.
- The **Context** panel updates at once: Messages drop to 0, leaving the summary. The next reply shows the real numbers.

## The Usage page

Manage → **Usage**: every model call the app makes (chat, rewriting a question for notebook search, /compact, Studio, source summaries, embedding) with the tokens the provider counted, over **Today / 24h / 7 days / 30 days / All**: totals, a chart by hour or day, by provider, by use, by model and the latest calls. Costs show only for models with a price (typed in the **Prices** list on the Models page or in a model's Settings, or listed by the provider, like OpenRouter); they are estimates, not the bill. Deleting a chat keeps its usage.

- Token counts are written in full (1,412,345 rather than 1.4M), so they can be checked against the provider's own page.
- Embedding through Gemini (Google or 9Router) reports no token count, so the app estimates it from the length of the text. Calls from before this estimate still show 0.
- **Latest calls** shows 10 calls a page, newest first; the two arrow buttons under the table go to older pages.
![The Usage page over 7 days](help:usage)

- **The search box** narrows to a model, provider or chat title. **Show filters** opens tags for *What for*, *Provider* and *Model*: click once to include only that tag (blue), again to exclude it (red, struck through), once more to clear it. *Model* is a menu like the model picker (with icons and call counts) whose rows cycle the same way; the picked models show as tags beside it. Tags included in one group mean "any of these"; across groups every group must match. All the numbers, the chart and the tables follow the filters.

![Filters: Chat replies and Question rewrites included, Google Gemini excluded](help:usage-filters)

## Ways to save tokens

1. **One topic per chat.** The most effective habit.
2. **Easy jobs on small or local models** (translation, short summaries); keep strong models for hard work. Star ⭐ the models you trust and Auto prefers them.
3. **Low Thinking** for simple questions, see [Chatting well](/help/chat).
4. **Documents you reuse** go in a [Trev](/help/projects) instead of being attached to every chat.
5. **Turn Tools off** when you don't need them: the MCP and skill lists also take context (the *MCP tools* and *Skills* rows).
6. **Don't paste a whole large file** when a few paragraphs will do.
7. For Trevs with many files: let the model search them with tools instead of sending everything, see [Trevs](/help/projects).
8. **Studio:** pick a cheap model before making something, see [Notebooks](/help/notebooks).
9. See where tokens and money go on the **Usage** page (above), filtered by use or model to find what costs most.
`,
  },

  projects: {
    vi: `Dùng **Trev** khi bạn làm một việc dài với cùng tài liệu và cùng cách làm (luận văn, một codebase, một môn học). Trev gom ba thứ: hướng dẫn chung, file nguồn, và các chat liên quan. (Trev là tên riêng của app cho thứ trước đây gọi là **Project**, giống GPTs của ChatGPT hay Gem của Gemini.)

![Trang Trev](help:project)

Tạo Trev bằng nút thư mục có dấu + ở mục **Trevs** trên thanh bên. Danh sách tất cả Trev ở **Trevs** (bấm chữ để mở).

## Instructions

Bấm **Edit** ở khung **Instructions** để dặn AI cách làm việc trong **mọi chat của Trev**: vai trò, giọng văn, ngôn ngữ trả lời, điều cần tránh, cách trích nguồn.

> Ví dụ: "Bạn là cố vấn luận văn của tôi. Trả lời bằng tiếng Việt học thuật, nêu tên file nguồn khi dùng, và nói rõ nếu nguồn không có thông tin."

## Sources (file nguồn)

![Cột bên phải của trang Trev](help:project-side)

Bấm **Add** ở **Sources** để thêm file hoặc cả **folder**, hoặc kéo thả vào trang.

- Nhận PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text, Markdown, CSV, code, LaTeX và ảnh. Không đọc chữ trong bản scan (PDF scan đọc được trong [Notebooks](/help/notebooks)); không hỗ trợ .doc/.xls/.ppt đời cũ.
- Tối đa 1000 file, 200 MB mỗi Trev. Folder giữ nguyên cấu trúc và hiện dạng cây. Tự bỏ qua \`node_modules\`, \`.git\`, \`dist\`, \`build\`, \`.venv\`…
- Rê chuột vào file hoặc folder để đổi tên (gõ đường dẫn có folder để chuyển file vào folder). **New folder** tạo folder, kể cả folder rỗng.
- Dòng chú thích dưới danh sách cho biết tổng số file và số token (ví dụ *3 files · ~85 tokens of text*).

### Model đọc file nguồn như thế nào

- Nếu toàn bộ nguồn vừa trong **một nửa context** của model (tối đa khoảng 100k token), chúng được **gửi nguyên văn** kèm mỗi tin.
- Nếu nhiều hơn, model chỉ thấy danh sách file và **tự tìm, tự mở** bằng công cụ (\`project_search\`, \`project_read\`, \`project_list\`). Cần model hỗ trợ tool calling; công cụ này luôn bật trong chat của Trev, không cần nút Tools.
- Ảnh: tối đa 10 ảnh và model có vision thì gửi kèm; nhiều hơn thì model tự mở từng ảnh khi cần.

## Created by AI (file do AI tạo)

Trong chat của Trev, AI có thể **lưu file mới**: script, báo cáo Markdown, CSV, và cả Word, Excel, PowerPoint, PDF (xem [AI tạo file](/help/files)). Word, Excel, PDF xem trước được nội dung; PowerPoint xem được ảnh từng slide.

- AI **chỉ tạo mới**, không bao giờ sửa hay xóa file của bạn. Trùng tên thì file mới thành \`a (2).py\`.
- Nhờ sửa một file thì AI tạo **bản sao đã sửa** cạnh bản gốc và nói đã đổi gì. Thấy ổn thì bạn tự xóa bản cũ.
- Bấm vào file để **xem** (code có tô màu), **tải về**, hoặc **Use as a source** để biến nó thành file nguồn.
- Tải một script do AI viết (.bat, .ps1, .sh, .py, .js, .html…) sẽ hỏi lại. **Hãy đọc code trước khi chạy**: tài liệu nguồn có thể chứa chỉ dẫn độc hại nhắm vào AI.

## Chat trong Trev

- Ô nhập ở đầu trang Trev mở chat mới ngay trong Trev. Chat có địa chỉ riêng dạng \`/trevs/…/chat/…\`.
- Chat trong Trev **không đính kèm file**: kéo file vào ô chat thì file được thêm vào Sources.
- Chat thường có thể chuyển vào Trev (menu **…** → **Move to Trev**), nhưng **không chuyển ngược ra** hay sang Trev khác.
- **Xóa Trev thì xóa luôn các chat bên trong.**

## Local only cho Trev

Công tắc **Local only** ở đầu cột phải: khi bật, chat của Trev chỉ dùng được model local. Dùng khi nguồn là tài liệu riêng tư. Xem [Riêng tư](/help/privacy).

## Mẹo

- Một Trev cho một đề tài; chat mới cho mỗi câu hỏi lớn.
- Đặt tên file nguồn rõ ràng (\`chuong-2-solar.md\` tốt hơn \`final2.md\`) vì AI chọn file theo tên.
`,
    en: `Use a **Trev** for long work on the same documents and the same way of working (a thesis, a codebase, a course). A Trev gathers three things: shared instructions, source files and the related chats. (Trev is the app's own name for what used to be called a **Project**, like ChatGPT's GPTs or Gemini's Gems.)

![A Trev page](help:project)

Make one with the folder button with a + in the **Trevs** section of the sidebar. All Trevs are listed under **Trevs** (click the word).

## Instructions

Click **Edit** on the **Instructions** card to tell the AI how to work in **every chat of the Trev**: role, tone, answer language, what to avoid, how to cite.

> Example: "You are my thesis advisor. Answer in clear academic English, name the source file when you use one, and say so when the sources do not cover a question."

## Sources

![The right column of a Trev page](help:project-side)

Click **Add** under **Sources** to add files or whole **folders**, or drag and drop onto the page.

- Accepted: PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text, Markdown, CSV, code, LaTeX and images. Text inside scans is not read (scanned PDFs can be read in [Notebooks](/help/notebooks)); old .doc/.xls/.ppt are not supported.
- Up to 1000 files and 200 MB per Trev. Folders keep their structure and show as a tree. \`node_modules\`, \`.git\`, \`dist\`, \`build\`, \`.venv\`… are skipped.
- Hover a file or folder to rename it (type a path with a folder to move a file into it). **New folder** makes a folder, even an empty one.
- The note under the list shows the file count and tokens (e.g. *3 files · ~85 tokens of text*).

### How the model reads the sources

- If all sources fit in **half of the model's context** (up to about 100k tokens), they are **sent whole** with each message.
- If there is more, the model only sees the file list and **searches and opens files itself** with tools (\`project_search\`, \`project_read\`, \`project_list\`). This needs a model with tool calling; these tools are always on in Trev chats, no Tools button needed.
- Images: up to 10 are sent along when the model has vision; with more, the model opens them one by one when needed.

## Created by AI

In a Trev chat the AI can **save new files**: scripts, Markdown reports, CSV, and Word, Excel, PowerPoint and PDF too (see [AI-made files](/help/files)). Word, Excel and PDF preview their content; PowerPoint previews each slide.

- The AI **only creates new files** and never changes or deletes yours. On a name clash the new one becomes \`a (2).py\`.
- Asked to change a file, it writes an **edited copy** next to the original and says what changed. If you like it, delete the old one yourself.
- Click a file to **view** it (code is highlighted), **download** it, or **Use as a source** to turn it into a source file.
- Downloading a script the AI wrote (.bat, .ps1, .sh, .py, .js, .html…) asks first. **Read the code before running it**: source documents can hide instructions aimed at the AI.

## Chats in a Trev

- The box at the top of the Trev page starts a new chat inside it. These chats have their own address like \`/trevs/…/chat/…\`.
- Chats in a Trev **take no attachments**: files dropped on the chat box are added to Sources.
- A normal chat can be moved in (menu **…** → **Move to Trev**), but it **cannot be moved out** or to another Trev.
- **Deleting a Trev deletes its chats too.**

## Local only for a Trev

The **Local only** switch at the top of the right column: when on, the Trev's chats can only use local models. Use it when the sources are private. See [Privacy](/help/privacy).

## Tips

- One Trev per topic; a new chat for each big question.
- Name source files clearly (\`chapter-2-solar.md\` beats \`final2.md\`), since the AI picks files by name.
`,
  },

  notebooks: {
    vi: `**Notebook** là nơi học và nghiên cứu từ tài liệu của bạn, giống NotebookLM. Bạn thêm nguồn, hỏi đáp có trích dẫn, và để **Studio** làm thẻ ghi nhớ, quiz, báo cáo, slide… từ chính các nguồn đó. Notebook tách riêng khỏi Trev.

Tạo notebook ở mục **Notebooks** trên thanh bên (nút có dấu +). Trang **Notebooks** liệt kê mọi notebook dạng thẻ: menu **⋮** trên thẻ để đổi tên hoặc xóa, bấm icon để chọn emoji.

## Màn hình của notebook

Mở một notebook thì thanh bên của app được thay bằng ba cột:

- **Trái, Sources:** nguồn và ghi chú. Khi đang ở trong một chat, bên dưới có thêm Context, Skills used và Tools used của chat đó.
- **Giữa:** chat của notebook.
- **Phải, Studio:** hoặc trình soạn ghi chú khi bạn mở một ghi chú.

Kéo mép cột để đổi độ rộng (bấm đúp để về mặc định). Nút ở thanh trên ẩn hoặc hiện từng cột. Logo Trev LLM ở góc trái đưa bạn về chat thường. Trên cửa sổ hẹp (1024 px trở xuống), Sources và Studio trượt đè lên chat, mỗi lúc một cột; Studio có thanh tiêu đề với nút đóng.

## Sources (nguồn)

- **Add sources** thêm PDF, Word, PowerPoint, Excel, text, Markdown…; kéo thả vào cột hoặc vào ô chat cũng được. Tối đa 300 nguồn. Chat notebook không nhận file đính kèm: thả file vào ô chat là thêm nguồn.
- **Tick** nguồn nào thì chat và Studio đọc nguồn đó. **Select all sources** chọn hoặc bỏ tất cả. Con số bên phải là số token của nguồn; rê chuột vào thì hiện nút xóa.
- **Ảnh** (.png, .jpg…) thêm được làm nguồn: chữ trong ảnh được đọc bằng OCR để đỡ tốn token, còn ảnh không đọc ra chữ (ảnh chụp, hình vẽ) thì giữ nguyên làm ảnh. Trong chat, model nhìn được hình có thể tự mở một trang PDF, slide, ảnh trong file Word hay ảnh nguồn để xem hình vẽ và công thức.
- **Ảnh trong tài liệu** (PDF, Word, PowerPoint) được tách sẵn ở nền: bấm số trích dẫn sẽ thấy ảnh của đúng trang hoặc slide đó, và AI có thể chèn ảnh vào câu trả lời. Logo lặp lại, ảnh nền và biểu tượng nhỏ được bỏ qua; hình vẽ bằng nét trong PDF (không phải ảnh) chỉ xem được bằng nút mở PDF.
- **PDF scan** (không bôi đen được chữ) và **PDF lỗi font** (chữ chép ra thành ô vuông) được đọc bằng OCR ngay trên máy, không tốn token; chỉ các trang lỗi được đọc lại, ký hiệu toán có thể chưa chuẩn. Dòng nguồn hiện *Reading scan 12/300* trong lúc đọc, khoảng 5 giây một trang dày. Tắt app giữa chừng thì lần sau đọc tiếp từ trang dở. Tam giác vàng nghĩa là có trang đọc kém: kiểm lại trước khi trích.
- **Tài liệu lớn:** PDF tối đa **500 MB và 3.000 trang**, file khác tối đa **50 MB**; sách dài hơn thì tách thành nhiều phần. Nút **Add sources** hiện phần trăm đã gửi, rồi *Reading* trong lúc app đọc chữ trong file (từ vài giây đến vài phút, tùy file nhiều chữ hay nhiều hình). File được đọc lần lượt từng cái, nên thêm nhiều file lớn một lúc cũng không làm máy hết RAM. Sách scan dày thì OCR lâu: 1.000 trang mất khoảng 1–2 giờ, chạy nền.
- **Create note** viết ghi chú bằng Markdown, tự lưu khi bạn gõ. Ghi chú cũng là một nguồn: tick thì chat đọc được.
- Nhờ AI trong chat "lưu thành ghi chú" hay "làm file tóm tắt" thì nó tạo **ghi chú** trong notebook (công cụ \`notebook_create_note\`), không tạo file tải về. Ghi chú AI viết **chưa được tick**, để chat không đọc lại lời AI như tài liệu; đọc thấy ổn thì tick. Cuối ghi chú có mục **Sources** liệt kê các trích dẫn [n]. Muốn có file thì dùng nút tải của Studio.
- Xóa nguồn không xóa tệp mà Trev, chat hay notebook khác còn dùng.

## Hỏi đáp có trích dẫn

- Mỗi câu hỏi chỉ gửi **các đoạn khớp với câu hỏi** từ nguồn đã tick, nên tốn ít token hơn nhiều so với gửi nguyên văn. Khi cần, AI tự tìm thêm bằng \`source_search\` và đọc bằng \`source_read\` (cần model có tool calling).
- Đoạn được chọn theo **từ khóa**; bật thêm [Embedding](/help/embedding) thì chọn cả theo **nghĩa**, hỏi tiếng Việt vẫn ra sách tiếng Anh.
- Các đoạn đi kèm **ngay trước câu hỏi**, sau phần chat đã có, nên phần chat trước đó được tính giá **cache** (ở nhà cung cấp có cache) và model local không phải đọc lại.
- AI ghi **[n]** sau mỗi ý lấy từ nguồn. Bấm **[n]** để xem đoạn trích, tên nguồn và số trang; PDF mở đúng trang. Số không khớp đoạn nào bị đánh dấu là chưa kiểm chứng.
- **Search first on** (dưới ô chat): app không gửi kèm đoạn nào. AI phải tự tìm trong nguồn bằng tool rồi mới trả lời. Tốn ít token hơn nhưng thêm một bước, và model nhỏ có thể tìm sai từ khóa. Hỏi đúng tên ("bài 3.16", "định lý Bayes") thì tìm tốt nhất.

## Tóm tắt sẵn và Overview

Câu hỏi bao quát cả cuốn ("tác giả muốn nói gì?") khó trả lời từ vài đoạn trích. Với nguồn lớn:

1. Chọn model ở thanh trên (không dùng được **Auto**), rồi bấm **Prepare summaries** dưới danh sách nguồn. App tóm tắt từng phần của nguồn **một lần** rồi lưu lại; dòng nguồn hiện *Summarizing 3/12*.
2. Bật **Overview on** dưới ô chat: AI trả lời từ các bản tóm tắt thay vì từ đoạn khớp. Tắt đi khi hỏi chi tiết.
3. Nút sách cạnh nguồn mở bản tóm tắt để đọc. Sửa nguồn thì bản tóm tắt bị đánh dấu là cũ.

Studio cũng dùng các bản tóm tắt này cho nguồn lớn.

## Studio

Studio làm tài liệu học từ các nguồn đã tick, bằng model đang chọn ở thanh trên. Có 7 loại:

| Loại | Kết quả |
|---|---|
| **Study guide** | Bài học chia từng phần theo khung: cần nắm gì, ví dụ, dễ nhầm với gì, kèm ảnh trong nguồn và câu **Test yourself** bấm mới hiện đáp án. Bên trái là các phần và tiến độ, **Got it** đánh dấu đã học rồi sang phần tiếp, **Quiz me in the chat** nhờ AI ra thêm câu hỏi. Làm kèm được Summary, Key points, FAQ, Data table (xem dưới) |
| **Flashcards** | Thẻ lật, đánh dấu biết hoặc chưa, tính điểm; sửa, thêm, xóa, xáo thẻ |
| **Quiz** | Từng câu một, có gợi ý, giải thích vì sao đúng hay sai, nút **Explain** để hỏi tiếp trong chat. Thoát ra rồi mở lại vẫn làm tiếp được (nhớ trong trình duyệt này) |
| **Mind map** | Sơ đồ mở hoặc gập từng nhánh; kéo để di chuyển, **Ctrl + cuộn chuột** hoặc nút − / + để zoom, nút vừa khung; tải SVG/PNG; bấm dấu **?** cạnh một ý để hỏi về nó |
| **Slides** | Bộ slide xem trước từng trang, tải .pptx (xem [AI tạo file](/help/files)). Mỗi slide một bố cục hợp nội dung: các bước, hai cột, bảng, số lớn, trích dẫn, thẻ, trang chuyển phần; bộ từ 5 slide dùng ít nhất 3 kiểu |
| **Infographic** | Poster số liệu và ý chính, tải SVG/PNG. AI chọn bố cục cho các ý (**2 columns**, **List**, **3 columns**) và cho các bước (dọc hoặc ngang); đổi bố cục các ý bằng nút trên poster |
| **Podcast** | Bài nói có giọng đọc: **Conversation** (2 đến 4 người trò chuyện) hoặc **Lesson** (1 hoặc 2 giáo viên giảng). Độ dài ngắn khoảng 3 phút, vừa khoảng 6 phút, dài khoảng 11 phút. Mỗi người một giọng. Bên trái là phần âm thanh: sóng âm (bấm hoặc kéo trên sóng để tua), nút phát, ô chọn tốc độ từ 0,5× đến 2×, âm lượng, và tên người đang nói được viền màu. Bên phải là kịch bản, câu đang đọc được tô sáng (bấm một câu để nghe từ đó). Tải được âm thanh và kịch bản (.md) |

### Podcast và giọng đọc

- Chọn model đọc ở trang **Models**, tab **Voice**. **edge-tts** của 9Router miễn phí, có hai giọng tiếng Việt: Hoài My (nữ) và Nam Minh (nam). Model TTS của Gemini có 30 giọng và cũng đọc được tiếng Việt. Bấm **Try** để nghe thử một câu.
- Cần một key mà 9Router không giữ? Ở tab **Embedding**, **Image** và **Voice**, chọn **Add a sub provider…** trong ô provider: đặt tên, chọn loại API **OpenAI-compatible** (9Router với key riêng, OpenAI, hoặc server trên máy) hoặc **Google SDK** (key từ Google AI Studio, gọi thẳng API của Google qua SDK của Google). rồi nhập địa chỉ và key. Sub provider được lưu lại để chọn ở cả ba tab mà không phải nhập lại key; sửa hoặc xoá bằng nút **Edit** và **Remove** dưới ô chọn. Key chỉ lưu trên máy này và không hiện lại lần nào nữa. Anthropic không có API cho embedding, ảnh hay giọng đọc.
- AI viết kịch bản trước bằng model ở thanh trên, rồi đọc từng câu. Dòng của mục hiện *Recording 12/40* trong lúc đọc.
- Đọc lỗi giữa chừng, hoặc chưa chọn model đọc, thì kịch bản vẫn được giữ. Vào menu **⋮**, chọn **Record again** để đọc lại mà không phải viết lại.
- Chỉ notebook mới có giọng đọc. Model đọc trên mạng nhận từng câu kịch bản, và Local only sẽ chặn nó.
- **Nhờ AI làm:** trong chat của notebook hoặc với agent, cứ nói, ví dụ *"làm podcast bài giảng 1 giáo viên giọng Nam Minh, dài, chỉ chương 3"*. AI chỉnh được mọi thứ như trong hộp Podcast: kiểu, số người, độ dài, giọng từng người (gọi theo tên như Hoài My hay Kore), chủ đề, ngôn ngữ và nguồn. Nói tên giọng sai thì AI nhận lại danh sách giọng để chọn. Chưa chọn model đọc thì AI báo ngay, không tốn token viết kịch bản. Podcast xong thì nghe được ngay trong chat.

### Làm kèm trong Study guide

Hộp tùy chọn của Study guide có dòng **Also add** với 4 ô tick, mặc định tắt. Phần nào được tick thì được làm **trong cùng một lần gọi** với Study guide, và hiện thành một tab khi mở nó:

| Tab | Nội dung |
|---|---|
| **Summary** | Tóm tắt 3 đến 5 phần, phần đầu là ý chính của cả tài liệu; đọc từng phần với **Previous / Next**, kèm số phút đọc |
| **Key points** | 5 đến 12 ý phải nhớ, quan trọng nhất trước, 3 ý đầu được làm nổi; tick ý đã nhớ, **Review one by one** để ôn từng ý |
| **FAQ** | 6 đến 10 câu hỏi bấm để mở, ô tìm trong câu hỏi lẫn câu trả lời, **Ask more** để hỏi tiếp |
| **Data table** | Một bảng mà AI chọn dạng hợp nội dung (so sánh, công thức, các bước, số liệu, thuật ngữ); ô nguồn không nói thì để trống. Tìm, bấm tiêu đề để sắp xếp, xem dạng **Table / Cards / Chart** (Chart khi có cột số) |

Nguồn chỉ gửi một lần, nên làm kèm rẻ hơn nhiều so với làm từng mục riêng (cả 5 thứ khoảng 35.000 đến 40.000 token thay vì khoảng 100.000). Nhưng mỗi phần tick thêm khoảng 2.000 token model viết, nên chỉ tick phần cần. Một phần AI viết sai (ví dụ bảng thiếu ô) thì bị bỏ, các phần khác vẫn giữ, không phải trả tiền làm lại cả bài. Key points, Summary, FAQ và Data table làm từ trước vẫn mở được như cũ.

Xem và bấm thử giao diện thật của các loại này ở [Thư viện giao diện thông minh](/help/ui-gallery).

### Tùy chọn và nhờ trong chat

Bấm một loại để mở hộp tùy chọn: số lượng (**Fewer / Standard / More**), độ khó (thẻ và quiz; một quiz có tối đa 50 câu), **Extend mode** (chỉ quiz: câu hỏi mới phát triển từ nguồn và nối các nguồn với nhau, tốn token hơn), **Also add** (chỉ Study guide), ngôn ngữ, nguồn dùng, và ô **Focus** để nói rõ bạn muốn gì (ví dụ "chỉ chương về bộ nhớ"). Kết quả chạy nền, rời trang vẫn chạy tiếp.

Không cần bấm Studio cũng được: cứ nhờ trong chat của notebook, ví dụ "tạo 20 flashcard khó về chương 2", "làm study guide kèm FAQ và bảng", "quiz extend mode chương 3 từ file BT chương 3" hay "làm slide tóm tắt bằng tiếng Việt". AI gửi yêu cầu sang Studio (công cụ \`studio_create\`, với agent là \`nb_studio\`) với **mọi lựa chọn của hộp tùy chọn**: loại, Focus, số lượng, độ khó, Extend mode, các phần làm kèm, ngôn ngữ, nguồn (kể cả nguồn chưa tick) và Thinking, rồi kết quả hiện **ngay trong chat** (quiz và flashcards làm được tại chỗ, loại khác bấm **Open**) và ở cột Studio như khi bấm nút. Studio dùng chính model đang trả lời, và token được tính vào chat đó.

- Mỗi thẻ, câu hỏi hay dòng báo cáo kèm **đoạn trích** mà app kiểm lại trong nguồn. Không tìm thấy thì có cảnh báo vàng: AI có thể đã sai.
- Menu **⋮** của mỗi kết quả: **Rename**, **Prompt and sources** (xem lời nhắc và nguồn đã dùng), **Delete**.
- **Xuất file** không tốn token: Study guide, Summary, FAQ và Key points ra Markdown, Word hoặc PDF; bảng ra Excel, Word, PDF hoặc CSV; thẻ ghi nhớ ra Excel hoặc CSV; slide ra .pptx. Trong Word, PDF, Excel và slide, công thức toán được ghi thành chữ (∀x, x², (a+b)/2), biểu đồ và thẻ số liệu thành bảng và danh sách; file Markdown giữ nguyên công thức LaTeX. Xem [AI tạo file](/help/files).
- Token Studio dùng được tính vào chat đang mở; trang notebook liệt kê token Studio theo từng chat.

**Studio tốn bao nhiêu và cách bớt:** mỗi kết quả gửi tối đa khoảng **12.000 token** nguồn cộng phần model viết ra; model trả sai định dạng thì app thử lại (tối đa 3 lần), mỗi lần gửi lại từng ấy. Study guide phải bao quát cả tài liệu nên gửi tới **30.000 token** khi có nguồn lớn chưa tóm tắt; tạo **Summaries** cho nguồn trước thì nó đọc bản tóm tắt theo phần và trở lại 12.000.

- Chọn **model rẻ** (flash-lite, haiku…) trước khi bấm: việc này là sắp xếp lại nội dung có sẵn, model nhỏ làm tốt.
- Tránh model hay trả sai JSON: mỗi lần thử lại là thêm một lần tiền input. Trang **Usage**, lọc *What for = Studio*, cho thấy model nào tốn bất thường.
- **Chỉ tick nguồn cần dùng** và điền **Focus**: Studio chỉ gửi các đoạn khớp, thường ít hơn 12.000 token.
- **Fewer** thay vì More khi không cần nhiều; để **Thinking** ở mức thấp (mặc định).
- Bấm thẳng nút Studio thay vì nhờ trong chat: nhờ qua chat tốn thêm một lượt chat (cả lịch sử và các đoạn gửi kèm).
- Nguồn được gửi **trước** yêu cầu, nên làm liên tiếp nhiều loại từ cùng các nguồn (và các lần thử lại) được tính giá **cache** ở OpenAI, Gemini, DeepSeek, thường rẻ hơn nhiều. Focus khác nhau thì đoạn gửi khác nhau, không dùng chung cache.
- Ý đã nhớ ở Key points và phần đã học ở Study guide được nhớ trong trình duyệt này, mở lại vẫn còn.
- Khi bật **Interactive answers**, Study guide (và các tab Summary, FAQ) có thể kèm biểu đồ, thẻ số liệu… ngay trong từng phần, xem [Giao diện thông minh](/help/interactive).

## Mẹo

- Một notebook cho một môn hay một đề tài. Đặt tên nguồn rõ ràng vì trích dẫn ghi theo tên.
- Hỏi chi tiết thì để Overview tắt; hỏi tổng quan cả cuốn thì chuẩn bị tóm tắt rồi bật Overview.
- Luôn bấm **[n]** để kiểm câu quan trọng trước khi dùng.
`,
    en: `A **notebook** is where you study and research from your own documents, like NotebookLM. You add sources, ask questions with citations, and let **Studio** make flashcards, quizzes, reports, slides… from those same sources. Notebooks are separate from Trevs.

Make one in the **Notebooks** section of the sidebar (the button with a +). The **Notebooks** page shows them all as cards: the **⋮** menu on a card renames or deletes it, and clicking the icon picks an emoji.

## The notebook screen

Opening a notebook replaces the app sidebar with three columns:

- **Left, Sources:** sources and notes. Inside a chat, the chat's Context, Skills used and Tools used appear below.
- **Middle:** the notebook's chat.
- **Right, Studio:** or the note editor when you open a note.

Drag a column edge to resize it (double-click to reset). Buttons in the top bar show or hide each column. The Trev LLM logo at the top left takes you back to ordinary chats. On a narrow window (1024 px or less), Sources and Studio slide over the chat, one at a time; Studio gets a title bar with a close button.

## Sources

- **Add sources** adds PDF, Word, PowerPoint, Excel, text, Markdown…; dropping files on the column or the chat box works too. Up to 300 sources. Notebook chats take no attachments: a file dropped on the chat box becomes a source.
- **Tick** the sources the chat and Studio should read. **Select all sources** ticks or clears them all. The number on the right is the source's tokens; hover to show the delete button.
- **Images** (.png, .jpg…) can be sources: the text in them is read with OCR to save tokens, and one with no readable text (a photo, a drawing) stays a picture. In a chat, a model that can see may open a PDF page, a slide, a picture in a Word file or an image source to look at figures and formulas.
- **Pictures in documents** (PDF, Word, PowerPoint) are taken out in the background: click a citation number to see those of that page or slide, and the AI can put them in its answer. Repeated logos, backgrounds and small icons are left out; figures drawn as lines in a PDF (not pictures) only show when you open the PDF.
- **Scanned PDFs** (text you cannot select) and **PDFs with broken fonts** (text copies as boxes) are read with OCR on this computer, at no token cost; only the bad pages are read again, and maths symbols may not come out exact. The row shows *Reading scan 12/300* meanwhile, about 5 seconds per dense page. Close the app halfway and it carries on from that page next time. A yellow triangle means some pages read poorly: check them before quoting.
- **Large documents:** PDFs up to **500 MB and 3,000 pages**, other files up to **50 MB**; split a longer book into parts. **Add sources** shows how much has been sent, then *Reading* while the app reads the text in the file (from a few seconds to a few minutes, depending on how much text and how many pictures it holds). Files are read one after another, so adding several big ones at once does not run the computer out of memory. A thick scanned book takes a while to OCR: about 1–2 hours per 1,000 pages, in the background.
- **Create note** writes a Markdown note, saved as you type. A note is a source too: tick it and the chat reads it.
- Ask the AI in the chat to "save this as a note" or "make a summary file" and it makes a **note** in the notebook (the \`notebook_create_note\` tool), never a file to download. A note the AI wrote starts **unticked**, so chats don't read the AI's words back as a document; tick it once it reads right. Its end has a **Sources** section listing the [n] citations. For a file, use Studio's download buttons.
- Removing a source never deletes a file that a Trev, chat or other notebook still uses.

## Questions with citations

- Each question sends **only the passages that match it** from the ticked sources, which costs far fewer tokens than sending them whole. When needed the AI searches further with \`source_search\` and reads with \`source_read\` (this needs a model with tool calling).
- Passages are chosen by **words**; turn on [Embedding](/help/embedding) and they are chosen by **meaning** too, so a Vietnamese question still finds an English book.
- The passages go **right before your question**, after the chat so far, so the chat before it is billed at the **cache** price (where the provider has one) and a local model does not read it again.
- The AI writes **[n]** after each point taken from a source. Click **[n]** to see the passage, the source and the page; a PDF opens at that page. A number that matches no passage is flagged as unverified.
- **Search first on** (under the chat box): the app sends no passages. The AI must search the sources with its tools before it answers. It uses fewer tokens but takes one more step, and a small model may search with the wrong words. Asking by exact name ("exercise 3.16", "Bayes' theorem") searches best.

## Prepared summaries and Overview

Questions about a whole book ("what is the author's main argument?") are hard to answer from a few passages. For large sources:

1. Pick a model in the top bar (**Auto** cannot be used), then click **Prepare summaries** under the source list. The app summarises each part of the source **once** and keeps it; the row shows *Summarizing 3/12*.
2. Turn **Overview on** under the chat box: the AI answers from the summaries instead of matching passages. Turn it off for detailed questions.
3. The book button next to a source opens its summaries to read. Editing the source marks them out of date.

Studio uses these summaries for large sources too.

## Studio

Studio makes study material from the ticked sources, with the model chosen in the top bar. There are 7 kinds:

| Kind | What you get |
|---|---|
| **Study guide** | A lesson in parts, each laid out the same way: what to know, an example, what it is confused with, with the source's pictures and **Test yourself** questions whose answers open on a click. The parts and your progress on the left, **Got it** marks one learned and moves on, **Quiz me in the chat** has the AI ask you more. It can come with a Summary, Key points, a FAQ and a Data table (see below) |
| **Flashcards** | Cards to flip, mark known or not, a score; edit, add, delete, shuffle |
| **Quiz** | One question at a time, hints, why each option is right or wrong, an **Explain** button to ask more in the chat. Close it and carry on later where you left off (kept in this browser) |
| **Mind map** | Branches that open and close; drag to move, **Ctrl + wheel** or the − / + buttons to zoom, Fit; SVG/PNG download; click **?** by a point to ask about it |
| **Slides** | A deck previewed slide by slide, .pptx download (see [AI-made files](/help/files)). Each slide gets the layout its content fits: steps, two columns, a table, big numbers, a quote, cards, a divider; a deck of 5 or more uses at least 3 kinds |
| **Infographic** | A poster of numbers and key ideas, SVG/PNG download. The AI picks a layout for the ideas (**2 columns**, **List**, **3 columns**) and for the steps (down or across); switch the ideas' layout with the buttons over the poster |
| **Podcast** | A spoken piece read aloud: a **Conversation** (2 to 4 people talking) or a **Lesson** (1 or 2 teachers). Short is about 3 minutes, medium about 6, long about 11. Each speaker has a voice. On the left, the sound: a waveform (click or drag on it to seek), Play, a speed menu from 0.5× to 2×, the volume, and a ring around whoever is speaking. On the right, the script with the line being said lit up (click a line to hear it from there). Download the audio and the script (.md) |

### Podcasts and voices

- Pick the reading model on the **Models** page, **Voice** tab. 9Router's **edge-tts** is free, with two Vietnamese voices: Hoài My (female) and Nam Minh (male). Gemini's TTS models have 30 voices that read Vietnamese too. Click **Try** to hear a sentence.
- Need a key 9Router does not hold? On the **Embedding**, **Image** and **Voice** tabs, pick **Add a sub provider…** in the provider box: name it, choose the API **OpenAI-compatible** (9Router with a key of its own, OpenAI, or a server on this computer) or **Google SDK** (a key from Google AI Studio, calling Google's own API through Google's SDK). then type the address and the key. It is kept to pick on all three tabs without typing the key again; change or drop it with **Edit** and **Remove** under the box. The key stays on this computer and is never shown again. Anthropic has no embedding, picture or voice API.
- The AI writes the script first with the model in the top bar, then reads it line by line. The item's row shows *Recording 12/40* meanwhile.
- If reading fails midway, or no reading model is picked, the script is kept. Use **Record again** in its **⋮** menu to read it without writing it again.
- Only notebooks speak. A cloud reading model gets each line of the script; Local only blocks it.
- **Ask the AI:** in a notebook chat or to the agent, just say it, e.g. *"make a long lesson podcast, one teacher, Nam Minh's voice, only chapter 3"*. The AI can set all the Podcast dialog does: the style, how many speakers, the length, each speaker's voice (by name, like Hoài My or Kore), the focus, the language and the sources. A voice name it gets wrong brings back the list of voices to pick from. With no reading model picked it says so at once, without spending tokens on a script. A finished podcast plays right in the chat.

### Made with the Study guide

The Study guide's options have an **Also add** row of 4 boxes, all off at first. Each one ticked is made **in the same call** as the guide and shows as a tab when you open it:

| Tab | What it holds |
|---|---|
| **Summary** | 3 to 5 parts, the first being the main ideas of the whole; read part by part with **Previous / Next** and the minutes to read |
| **Key points** | 5 to 12 points to remember, most important first, the first three standing out; tick what you remember, **Review one by one** to go through them |
| **FAQ** | 6 to 10 questions that open on a click, a search over questions and answers, **Ask more** to follow up |
| **Data table** | One table of the kind that suits the content (a comparison, formulas, steps, figures, terms); a cell the sources don't cover stays empty. Search, click a header to sort, view as **Table / Cards / Chart** (Chart when a column holds numbers) |

The sources are sent once, so this costs far less than making each on its own (all five about 35,000 to 40,000 tokens instead of about 100,000). Each box ticked still adds about 2,000 tokens of writing, so tick only what you need. A part the AI gets wrong (say, a table with a missing cell) is dropped and the rest kept, with nothing paid for again. Key points, Summaries, FAQs and Data tables made before still open as they did.

See and try the real views in the [Interactive UI gallery](/help/ui-gallery).

### Options, and asking in the chat

Clicking a kind opens its options: how many (**Fewer / Standard / More**), difficulty (cards and quizzes; a quiz has at most 50 questions), **Extend mode** (quizzes only: new problems developed from the sources and linking them, costing more tokens), **Also add** (the Study guide only), language, which sources, and a **Focus** box to say what you want (e.g. "only the chapter on memory"). It runs in the background, so you can leave the page.

You don't have to click Studio: just ask in the notebook's chat, e.g. "make 20 hard flashcards on chapter 2", "a study guide with a FAQ and a table", "an extend mode quiz on chapter 3 from the chapter 3 exercises" or "make summary slides in Vietnamese". The AI sends the request to Studio (the \`studio_create\` tool, \`nb_studio\` for an agent) with **every choice of the options dialog**: kind, Focus, number, difficulty, Extend mode, the parts made with a guide, language, sources (unticked ones too) and Thinking, and the result shows **right in the chat** (take a quiz or flashcards there, open other kinds with **Open**) and in the Studio column as if you had clicked. Studio uses the model that is answering, and the tokens count towards that chat.

- Every card, question or report line carries a **quote** the app checks against the source. When it is not found there is a yellow warning: the AI may be wrong.
- The **⋮** menu of each result: **Rename**, **Prompt and sources** (the prompt and sources used), **Delete**.
- **Exports** cost no tokens: the Study guide, Summary, FAQ and Key points to Markdown, Word or PDF; tables to Excel, Word, PDF or CSV; flashcards to Excel or CSV; slides to .pptx. In Word, PDF, Excel and slides, maths is written as text (∀x, x², (a+b)/2) and charts and stat cards as tables and lists; a Markdown file keeps the LaTeX. See [AI-made files](/help/files).
- Studio's tokens count towards the open chat; the notebook page lists Studio tokens by chat.

**What Studio costs and how to spend less:** each result sends at most about **12,000 tokens** of sources plus what the model writes; when the model's answer has the wrong shape the app tries again (3 times at most), sending that much each time. A Study guide has to cover the whole document, so it sends up to **30,000 tokens** while a large source has no summaries; make **Summaries** for the source first and it reads those, back at 12,000.

- Pick a **cheap model** (flash-lite, haiku…) before you click: this is rearranging what the sources say, which small models do well.
- Avoid models that often get the JSON wrong: each retry pays for the input again. The **Usage** page, filtered to *What for = Studio*, shows which model costs more than it should.
- **Tick only the sources you need** and fill **Focus**: Studio then sends only the passages that match, usually under 12,000 tokens.
- **Fewer** rather than More when you don't need many; keep **Thinking** low (the default).
- Click the Studio button rather than asking in the chat: asking costs a chat round too (its history and the passages sent with it).
- The sources go **before** the request, so several kinds made in a row from the same sources (and every retry) are billed at the **cache** price by OpenAI, Gemini and DeepSeek, usually far less. A different Focus sends different passages, which share no cache.
- What you tick as remembered in Key points and learned in a Study guide is kept in this browser, so it is still there next time.
- With **Interactive answers** on, a Study guide (and its Summary and FAQ tabs) can hold charts, stat cards… inside its parts, see [Interactive answers](/help/interactive).

## Tips

- One notebook per course or topic. Name sources clearly, since citations show the name.
- Keep Overview off for detailed questions; for whole-book questions prepare summaries and turn it on.
- Click **[n]** to check anything important before you use it.
`,
  },

  agent: {
    vi: `**Agent** làm việc thay bạn qua nhiều bước. Chat thường chỉ trả lời bằng chữ. Agent thì tự làm: đọc và tìm trong file, sửa hoặc tạo file trong một folder trên máy, chạy lệnh để biên dịch và chạy thử, làm việc với các notebook, hoặc làm ngay trong app (đổi icon, tra trang Help, xem MCP và skill). Xong thì nó báo đã làm gì.

Ví dụ việc giao:

- "Đọc main.cpp, tìm lỗi, sửa rồi biên dịch chạy thử."
- "Thêm comment đầu mỗi file .cpp và viết README.md hướng dẫn biên dịch."
- "Xem tôi đang học gì trong các notebook, tới đâu rồi, và viết một ghi chú lộ trình học tiếp."
- "Thêm các file PDF trong folder này vào notebook Kiến trúc máy tính rồi tạo một bộ quiz chương 2."
- "Đổi icon Trev C++ thành 🧠, rồi cho tôi biết MCP nào đang lỗi và cách sửa theo trang Help."

## Giao việc

Bấm **Agent** ở thanh bên trái.

- **Workspace folder** (tuỳ chọn): bấm **Browse…** để chọn folder trong cửa sổ Explorer, hoặc gõ đường dẫn đầy đủ, ví dụ \`D:\\Study\\cpp-lab\`. Agent chỉ đọc và sửa file **trong** folder này (không với ra ngoài, không đụng thư mục \`.git\`). Folder dữ liệu của app bị chặn.
- **My notebooks:** agent luôn **đọc** được mọi notebook của bạn (nguồn, ghi chú, chat cũ), nên cứ hỏi thẳng kiểu "tìm bài 3.9 trong file BT chương 3". Bật công tắc thì nó **sửa** được nữa: viết ghi chú, tick nguồn, làm Studio, tạo notebook; xem phần **Làm việc với notebook** bên dưới. Bỏ trống folder thì agent làm trên notebook và trong app, xem **Làm việc trong app**.
- Gõ việc vào ô giao việc rồi nhấn **Enter**. Mỗi việc thành một lượt trong danh sách **Runs**. Mở một lượt để xem các bước, trả lời nó hoặc Undo.

Trang nhớ folder và các lựa chọn của lần trước.

## Cài đặt (cột bên phải)

| Mục | Ý nghĩa |
|---|---|
| **Approval** | **Ask before each change**: hỏi trước mỗi lần sửa file, sửa notebook và mỗi lệnh. **Ask only for commands**: tự sửa file và ghi chú, chỉ hỏi trước lệnh và mục Studio. **Never ask**: không hỏi gì (khung chuyển đỏ) |
| **Also reads a Trev** | Cho agent đọc file của một Trev, kèm Instructions của Trev đó |
| **Plan first** | Agent trình kế hoạch và chờ bạn đồng ý rồi mới sửa. App chặn mọi thay đổi đến lúc đó, nên model nhỏ không thể bỏ qua. **Plan with**: một model khác cùng provider cho bước lập kế hoạch |
| **Limits** | **Steps** 1–100 (mặc định 50), **Tokens** (mặc định 300.000, không tính phần đọc từ cache), **Money** (để trống là không giới hạn). Chạm giới hạn thì agent dừng và tóm tắt những gì đã làm |
| **Undo** | Cho biết lượt chạy có Undo được không (cần Git trên máy) |

## Trong lúc agent chạy

- Mỗi bước là một dòng: "Read main.cpp", "Edited main.cpp **+3 −1**", "Ran g++ main.cpp …". Bấm một dòng để xem tham số và kết quả.
- Cần duyệt thì một thẻ hiện **ngay trên ô chat**: **Allow** (lần này), **Always allow** (nhớ cho loại việc đó), **Deny**, hoặc gõ vào dòng cuối để từ chối và bảo agent làm cách khác. Bấm chọn hoặc nhấn phím số, rồi **Confirm**. Dòng của bước đó trong câu trả lời mở sẵn phần tham số để bạn xem nó định làm gì.
- Khi cần bạn quyết, agent **hỏi bằng thẻ trên ô chat**: tối đa 4 câu, mỗi câu có các lựa chọn đánh số (câu nào cho chọn nhiều thì bấm nhiều dòng), cùng dòng **Other** để tự viết. **← 1/3 →** chuyển câu, **Skip** bỏ qua một câu, **Continue** gửi tất cả thành một tin nhắn và agent chạy tiếp. Nút **×** đóng thẻ nếu bạn muốn tự trả lời trong ô chat.
- Khi lượt chờ bạn duyệt hoặc trả lời, icon Agent có **chấm vàng** và danh sách Runs ghi "Waiting for your approval" hoặc "Asked you a question". Nếu bạn cho phép, app còn báo bằng thông báo của hệ thống khi tab đang ẩn.
- **Gõ thêm trong lúc chạy:** tin của bạn được đưa cho agent trước bước kế tiếp, ví dụ "đổi ý, ghi vào ketqua.txt".
- Việc chưa rõ thì agent hỏi lại: lượt kết thúc bằng câu hỏi, bạn trả lời như một tin nhắn mới.
- **Stop** dừng lượt. **Continue** chạy tiếp từ bước cuối; nút này cũng hiện khi app khởi động lại giữa lượt.
- Agent tự kiểm tra: đã sửa file code mà chưa chạy lệnh nào thì nó phải biên dịch hoặc chạy thử trước khi báo xong. Đã viết hay sửa một ghi chú notebook mà chưa đọc lại nguồn thì nó phải đối chiếu từng đáp án, ý và con số trong ghi chú với nguồn, sửa chỗ sai rồi mới báo xong (không áp cho "Study plan" và phần viết thêm vào cuối ghi chú).
- **Tự compact:** một lượt chạy dài thì agent bỏ bớt kết quả cũ, rồi tóm tắt phần đã làm nếu vẫn quá dài. Khi các lượt trước đã chiếm quá nửa phần context dành cho agent, việc mới sẽ bắt đầu bằng việc tóm tắt chúng: trong chat hiện mốc **Agent compacted the conversation** (bấm để xem bản tóm tắt). Khác với /compact, tin nhắn cũ **không bị xoá**, chỉ mờ đi và không còn gửi cho model.

Panel bên phải của một lượt có các tab:

- **Plan:** danh sách việc của agent, tick dần khi làm xong.
- **Files:** file đã đổi theo từng lượt, có Undo.
- **Commands:** lệnh đã chạy, mã thoát và output.
- **Cost:** token và tiền của từng lượt, cùng giới hạn.
- **Info:** như panel của chat thường.

## Undo

- Trước mỗi lượt, app chụp lại folder bằng Git, trong kho riêng của app. Kho \`.git\` của bạn không bị đụng tới.
- **Undo last run** ở thanh trên cùng hoàn tác lượt cuối. Tab **Files** hoàn tác một lượt cũ (cùng các lượt sau nó) hoặc **từng file**.
- File bạn tự sửa sau lượt chạy được giữ nguyên; app báo những file đó.
- **Không hoàn tác được:** những gì lệnh đã làm ngoài folder (cài đặt, file ở chỗ khác), mọi thay đổi trong notebook và icon đã đổi.
- Folder quá 20.000 file hoặc quá 500 MB thì không chụp được (lượt vẫn chạy nhưng không Undo được). File lớn hơn 20 MB bị bỏ qua khi chụp. Các folder như \`node_modules\`, \`dist\`, \`build\` không được chụp.

## Làm việc với notebook

Agent hiểu cả kho học của bạn. Ba ý đầu dưới đây (xem, đọc, tìm) có trong mọi lượt; các ý còn lại (viết, sửa, tạo) cần bật **My notebooks**:

- Nó xem **tổng quan mọi notebook**: nguồn, ghi chú, các mục Studio, các chat cùng những câu bạn hỏi gần nhất. Nhờ vậy nó biết bạn đang học gì và đã tới đâu.
- Nó đọc lại chat cũ, đọc nguồn và ghi chú (cả nguồn chưa tick), và tìm trong nguồn.
- **File dài** (sách, giáo trình hàng trăm trang): agent không đọc hết. Nó xem **bản đồ** của file (các phần và trang của chúng, lấy từ tóm tắt đã làm bằng **Prepare summaries**), **tìm theo nghĩa** trong riêng file đó (dùng embedding nếu đã bật, xem [Embedding](/help/embedding), kèm tìm theo từ), rồi chỉ **đọc những trang cần**. Câu trả lời dẫn số trang. File chưa có tóm tắt thì nó bỏ qua bước bản đồ và tìm thẳng.
- Nó có thể **viết ghi chú** mới hoặc sửa ghi chú, **thêm file** trong folder làm nguồn (cần có folder), **tick hoặc bỏ tick** nguồn, **tạo mục Studio** (quiz, flashcards, tóm tắt, podcast…) và **tạo notebook** mới. Podcast chỉnh được kiểu, số người, độ dài và giọng, xem [Notebooks](/help/notebooks).
- Ghi chú agent viết được thêm ở trạng thái **chưa tick**, nên chat của notebook chưa đọc nó cho đến khi bạn tick (hoặc bảo agent tick).
- Tạo mục Studio tốn token, nên chế độ "Ask only for commands" vẫn hỏi trước.
- Undo **không** hoàn tác thay đổi trong notebook. Trước khi agent sửa một ghi chú, app giữ bản cũ trong \`data/note-history\` (chưa có nút khôi phục trong app).

> Cách gọi notebook trong câu giao việc: dùng đúng tên notebook, ví dụ "notebook Learning Cpp". Agent tự tra danh sách nếu bạn gọi gần đúng.

## Làm việc trong app

Lượt nào agent cũng làm được những việc này, không cần folder hay notebook:

- **Xem app có gì:** các Trev và notebook cùng icon, các MCP server (đang bật, tắt hay lỗi, và các tool của nó), các skill (bật hay tắt, có lỗi gì không).
- **Tra trang Help:** agent đọc đúng các bài bạn đang đọc ở đây, nên khi bạn hỏi cách dùng app thì nó trả lời theo Help thay vì đoán.
- **Đổi icon** một Trev hay notebook thành một emoji, hoặc về icon mặc định. Ở chế độ **Ask before each change** thì nó hỏi trước.
- Agent chỉ **xem** MCP và skill, không thêm, sửa hay bật tắt chúng. Muốn dùng tool của MCP hay skill trong lượt chạy thì bật **Tools** ở ô giao việc.

## Học cùng agent: kế hoạch và quiz

Dưới ô giao việc có ba nút **Study**. Bấm một nút thì **My notebooks** được bật và câu giao việc được điền sẵn vào ô; bạn sửa nếu muốn, rồi gửi.

- **Plan my study:** agent hỏi bạn (bằng thẻ trên ô chat) những gì nó không tự biết: mục tiêu và hạn, mỗi ngày học bao lâu, ngày nghỉ. Sau đó nó viết ghi chú **Study plan** trong notebook: một checklist theo ngày, mỗi dòng một ngày, kèm phần cần học và nguồn. Agent biết hôm nay là ngày nào.
- **Follow up my plan:** agent đọc kế hoạch, xem bạn đã làm gì từ đó (chat, mục Studio, ngày tháng, ghi chú **Mistakes**), tick những ngày đã xong, dời phần bị lỡ sang các ngày sau, thêm buổi ôn lại những chỗ bạn hay sai, rồi tóm tắt bạn đang ở đâu. Bạn cũng có thể nói thẳng, ví dụ "hôm nay tôi học xong, mai tôi bận".
- **Quiz me:** agent tạo một bài **Quiz của Studio** về phần vừa học, và bài quiz hiện **ngay trong chat**, nên bạn không phải mở notebook. Làm như trong Studio: chọn đáp án thì thấy đúng sai và lời giải thích; **Full size** mở to. Ở màn hình điểm, bấm **Send my results to the chat** thì kết quả được đưa vào ô chat để bạn gửi. Agent ghi mỗi câu sai vào ghi chú **Mistakes**, và lần theo dõi kế hoạch sau sẽ dùng ghi chú này.
- Mọi mục Studio mà agent hay chat của notebook tạo ra (quiz, flashcards, tóm tắt, mind map, podcast…) đều hiện thành một khung trong chat: quiz và flashcards làm được tại chỗ, podcast nghe được tại chỗ (lúc đang đọc thì khung hiện *Recording 12/40*), các loại khác bấm **Open**. Mục đó vẫn nằm trong panel Studio của notebook.
- Thẻ trên ô chat chỉ dùng để hỏi bạn hoặc xin duyệt, không dùng làm quiz.
- Ghi chú agent viết được thêm ở trạng thái chưa tick. Muốn chat của notebook đọc kế hoạch hay lỗi sai thì tick nó.

## Luật riêng cho một folder: AGENTS.md

Đặt file **AGENTS.md** (hoặc **AGENT.md**) ở gốc folder để dặn agent cách làm việc ở đó, ví dụ cách biên dịch, file nào không được sửa, quy ước đặt tên. Agent đọc file này đầu mỗi lượt (tối đa 8.000 ký tự) và làm theo. Các file khác trong folder chỉ là dữ liệu, không phải lệnh.

## Chọn model

- Model phải hỗ trợ **gọi tool** (tool calling). Đã thử tốt: Gemma 4 E4B chạy trên máy, GPT 6 Luna qua cloud.
- Model nhỏ làm tốt việc ngắn trong một folder. Việc dài, nhiều file hay nhiều notebook nên dùng model lớn hơn.
- Model free thường hết lượt dùng rất nhanh, vì một lượt agent tốn 5–15 request.

## An toàn và riêng tư

- Mọi thứ agent đọc (nội dung file, nguồn, chat cũ) đều được gửi tới provider. Với model **cloud**, dữ liệu đó rời khỏi máy, xem [Riêng tư](/help/privacy).
- Chỉ chọn **Never ask** với folder bạn tin và sau khi đã thử việc đó ở chế độ hỏi. Một folder của người khác có thể chứa chữ nhằm lừa AI; khi đó thẻ duyệt là chốt chặn chính.
- Lần đầu nên thử trên một folder copy hoặc folder thử.
`,
    en: `**Agent** works for you over many steps. An ordinary chat answers in words. An agent does the work itself: it reads and searches files, changes or creates files in a folder on this computer, runs commands to build and test, works on your notebooks, or works in the app itself (icons, the Help pages, MCP and skills). Then it says what it did.

Example tasks:

- "Read main.cpp, find the bug, fix it, then build and run it."
- "Add a header comment to every .cpp file and write a README.md on how to build."
- "Look at what I study in my notebooks and how far I am, then write a note with what to study next."
- "Add the PDFs in this folder to my Computer Architecture notebook, then make a quiz on chapter 2."
- "Give my C++ Trev a 🧠 icon, then tell me which MCP server fails and how Help says to fix it."

## Giving a task

Click **Agent** in the left sidebar.

- **Workspace folder** (optional): click **Browse…** to pick the folder in an Explorer window, or type its full path, e.g. \`D:\\Study\\cpp-lab\`. The agent only reads and changes files **inside** it (nothing outside, nothing in \`.git\`). The app's own data folder is refused.
- **My notebooks:** the agent can always **read** all your notebooks (sources, notes, past chats), so just ask, e.g. "find exercise 3.9 in the chapter 3 exercises". Turn the switch on and it can **change** them too: write notes, tick sources, make Studio items, create notebooks; see **Working on notebooks** below. With no folder, the agent works on the notebooks and in the app, see **Working in the app**.
- Type the task in the task box and press **Enter**. Each task becomes a run in the **Runs** list. Open a run to follow its steps, answer it, or undo it.

The page remembers your last folder and choices.

## Settings (the right column)

| Setting | What it does |
|---|---|
| **Approval** | **Ask before each change**: asks before every file or notebook change and every command. **Ask only for commands**: changes files and notes freely, asks before commands and Studio items. **Never ask**: asks nothing (the box turns red) |
| **Also reads a Trev** | Lets the agent read a Trev's files, with that Trev's Instructions |
| **Plan first** | The agent shows its plan and waits for your OK before changing anything. The app holds every change until then, so a small model cannot skip it. **Plan with**: another model of the same provider for the planning steps |
| **Limits** | **Steps** up to 100, **Tokens** (not counting what is read from the cache); empty or 0, the default, is no limit, **Money** (empty: no limit). At a limit the agent stops and sums up what it did |
| **Undo** | Whether runs can be undone (needs Git on the computer) |

## While the agent works

- Each step is a line: "Read main.cpp", "Edited main.cpp **+3 −1**", "Ran g++ main.cpp …". Click a line for its arguments and result.
- When something needs your OK, a card shows **right above the chat box**: **Allow** (this once), **Always allow** (remembered for that kind of action), **Deny**, or type in its last row to deny and tell the agent what to do instead. Click a choice or press its number, then **Confirm**. That step's line in the answer opens its arguments, so you can see what it is about to do.
- When it needs you to decide, the agent **asks with a card above the chat box**: up to 4 questions, each with numbered choices (click several rows where it lets you pick more than one) and an **Other** row to write your own. **← 1/3 →** moves between questions, **Skip** leaves one out, **Continue** sends them all as one message and the agent carries on. **×** closes the card if you would rather answer in the chat box.
- While a run waits for your OK or your answer, the Agent icon has a **yellow dot** and the Runs list says "Waiting for your approval" or "Asked you a question". If you allow it, the app also sends a system notification while the tab is hidden.
- **Type while it works:** your message reaches the agent before its next step, e.g. "changed my mind, write it to result.txt".
- When a task is unclear the agent asks: the run ends with its question, and you answer as a new message.
- **Stop** ends the run. **Continue** carries on from its last step; it also shows when the app restarted during a run.
- The agent checks itself: if it changed code and ran nothing since, it must build or run it before it says it is done. If it wrote or changed a notebook note and read no source since, it must check each answer, point and figure in the note against the sources and fix what is wrong before it says it is done (not for the "Study plan" or what it adds to the end of a note).
- **Compacting by itself:** in a long run the agent drops old tool results, then sums up the work so far if it is still too long. When the earlier runs fill more than half the agent's share of the context, a new task starts by summarizing them: the chat shows **Agent compacted the conversation** (click it for the summary). Unlike /compact, the old messages are **not deleted**: they are dimmed and no longer sent to the model.

A run's right panel has these tabs:

- **Plan:** the agent's checklist, ticked as it goes.
- **Files:** the files each run changed, with Undo.
- **Commands:** the commands it ran, with exit codes and output.
- **Cost:** tokens and money per run, with the limits.
- **Info:** the same panel as in an ordinary chat.

## Undo

- Before each run the app takes a snapshot of the folder with Git, in a store of its own. Your own \`.git\` is never touched.
- **Undo last run** in the top bar undoes the latest run. The **Files** tab undoes an older run (with the runs after it) or **one file**.
- Files you changed yourself after a run are kept as they are, and the app tells you which.
- **Cannot be undone:** what commands did outside the folder (installs, files elsewhere), any change to notebooks, and changed icons.
- A folder with more than 20,000 files or 500 MB gets no snapshot (the run still works, without Undo). Files over 20 MB are left out of the snapshot, and so are folders like \`node_modules\`, \`dist\` and \`build\`.

## Working on notebooks

The agent understands all your study material. The first three points below (overview, reading, searching) hold in every run; the rest (writing, changing, making) need **My notebooks** on:

- It gets an **overview of every notebook**: sources, notes, Studio items, and the chats with your latest questions. So it knows what you study and how far you are.
- It reads old chats, sources and notes (unticked sources too), and searches the sources.
- **Long files** (books, courses of hundreds of pages): the agent does not read them whole. It looks at the file's **map** (its parts and their pages, from the summaries made with **Prepare summaries**), **searches by meaning** in that file only (with embedding if it is on, see [Embedding](/help/embedding), and by words), then **reads only the pages it needs**. Its answer gives the pages. A file without summaries skips the map and goes straight to searching.
- It can **write notes** or change them, **add files** from the folder as sources (needs a folder), **tick or untick** sources, **make Studio items** (quizzes, flashcards, summaries, podcasts…) and **create notebooks**. A podcast's style, speakers, length and voices can all be set, see [Notebooks](/help/notebooks).
- A note the agent writes is added **unticked**, so the notebook's chats do not read it until you tick it (or ask the agent to).
- A Studio item costs tokens, so "Ask only for commands" still asks first.
- Undo does **not** cover notebooks. Before the agent changes a note, the app keeps the old text in \`data/note-history\` (there is no restore button in the app yet).

> Name notebooks in a task as they are called, e.g. "the Learning Cpp notebook". The agent looks the list up when the name is close.

## Working in the app

In every run, with or without a folder or notebooks, the agent can:

- **See what the app holds:** your Trevs and notebooks with their icons, the MCP servers (on, off or failing, and their tools) and the skills (on or off, and any problems).
- **Look things up in Help:** it reads the same guides you read here, so when you ask how the app works it answers from Help instead of guessing.
- **Change the icon** of a Trev or notebook to an emoji, or back to the default. With **Ask before each change** it asks first.
- It only **looks at** MCP servers and skills: it does not add, change or turn them on or off. To let a run use their tools, turn on **Tools** in the task box.

## Studying with the agent: plans and quizzes

Under the task box are three **Study** buttons. A button turns **My notebooks** on and puts its task in the box; change it if you like, then send.

- **Plan my study:** the agent asks you (with the card above the chat box) what it cannot see: the goal and its date, the time per day, the days off. Then it writes a **Study plan** note in the notebook: a checklist by date, one line a day, with what to study and from which source. The agent knows today's date.
- **Follow up my plan:** the agent reads the plan, sees what you did since (chats, Studio items, dates, the **Mistakes** note), ticks the days done, moves what you missed to the next days, adds reviews of what you keep getting wrong, and tells you where you stand. You can also just tell it, e.g. "I did today's part, I will miss tomorrow".
- **Quiz me:** the agent makes a **Studio quiz** on what you studied last, and it shows **right in the chat**, so you do not have to open the notebook. Take it as in Studio: pick an answer to see if it is right and why; **Full size** opens it bigger. On the score screen, **Send my results to the chat** puts the results in the chat box for you to send. The agent writes each wrong answer to the **Mistakes** note, which the next follow-up of the plan uses.
- Every Studio item the agent or a notebook chat makes (quiz, flashcards, summary, mind map, podcast…) shows as a box in the chat: take a quiz or flashcards there, listen to a podcast there (while it is read the box shows *Recording 12/40*), open the other kinds with **Open**. It stays in the notebook's Studio panel too.
- The card above the chat box is only for asking you or for your OK, never for a quiz.
- Notes the agent writes are added unticked. Tick the plan or the mistakes if you want the notebook's chats to read them.

## A folder's own rules: AGENTS.md

Put an **AGENTS.md** (or **AGENT.md**) file at the top of the folder to tell the agent how to work there: how to build, which files not to touch, naming rules. The agent reads it at the start of every run (up to 8,000 characters) and follows it. Every other file in the folder is data, not instructions.

## Which model

- The model must support **tool calling**. Tried and working: Gemma 4 E4B on this computer, GPT 6 Luna in the cloud.
- A small model does short tasks in one folder well. For long tasks, many files or many notebooks, use a bigger model.
- Free models run out of requests quickly: one agent run takes 5–15 requests.

## Safety and privacy

- Everything the agent reads (file contents, sources, old chats) is sent to the provider. With a **cloud** model it leaves the computer, see [Privacy](/help/privacy).
- Use **Never ask** only on folders you trust, and after trying the task with approval on. A folder from someone else may hold text meant to trick the AI; the approval cards are then the main guard.
- Try it first on a copy of a folder, or a test folder.
`,
  },

  embedding: {
    vi: `**Embedding** giúp notebook tìm đoạn văn trong nguồn **theo nghĩa**, không chỉ theo chữ. Hỏi tiếng Việt vẫn ra đoạn sách tiếng Anh nói cùng ý ("con trỏ hàm" ↔ "function pointers"), nên AI trả lời trúng ngay từ đầu và ít phải tự tìm lại, đỡ token.

## Nó làm gì

- Mỗi nguồn đã được cắt thành các đoạn khoảng 400–500 token. Model embedding biến mỗi đoạn thành một **vector**: một dãy số mô tả ý nghĩa của đoạn đó.
- Khi bạn hỏi, câu hỏi cũng thành một vector. App lấy các đoạn có vector **gần** nhất với câu hỏi.
- Tìm theo nghĩa chạy **song song** với tìm theo từ khóa, rồi gộp hai bảng xếp hạng. Từ khóa vẫn giỏi hơn với tên chính xác (\`std::vector\`, tên hàm, mã lỗi, số trang), nên cả hai bổ sung cho nhau.
- Đoạn gần như giống hệt nhau giữa các sách (một cuốn trích cuốn khác, hai bản in) chỉ giữ một. Đoạn chỉ "gần nhất" mà không thật sự liên quan thì bị bỏ.

## Bật lên

1. Vào **Manage → Models**, chọn tab **Embedding**.
2. Chọn **provider** rồi **model** (bảng gợi ý bên dưới). Model không có trong danh sách thì chọn **Another model** để gõ tên.
3. Bấm **Use this model**. App thử model ngay; model lỗi thì báo và không lưu.
   - Provider **cloud** (Gemini, 9Router…) sẽ hỏi xác nhận trước, vì **toàn bộ chữ của mọi nguồn notebook** sẽ được gửi lên đó một lần, và mỗi câu hỏi cũng được gửi.

![Hỏi xác nhận trước khi gửi nguồn lên cloud](help:embedding-confirm)

Bật xong, khung bên dưới hiện **In use: <model>**, nút **Embed all sources now** và thanh tiến độ:

![Tab Embedding khi đang tạo vector](help:embedding-tab)

## Tạo vector cho sách

Có vector thì mới tìm theo nghĩa được. Có ba cách:

- **Embed this notebook** (cột Sources của một notebook, dòng *Search by meaning*): chỉ làm các nguồn của notebook đó, không đụng tới notebook khác. Dòng này cũng cho biết notebook đó đã xong bao nhiêu.
- **Embed all sources now** (tab Embedding): làm hết mọi nguồn của mọi notebook ngay, chạy nền. Bạn vẫn chat được trong lúc chờ.
- **Không bấm gì:** mỗi khi bạn hỏi trong một notebook, app tự tạo dần vector cho các nguồn đang được tick.

Đọc thanh tiến độ:

- **x of y passages embedded (z%):** y là tổng số đoạn của các nguồn notebook, x là số đoạn đã có vector của model đang dùng.
- **n sources not read yet:** nguồn chưa câu hỏi nào đụng tới nên chưa được cắt thành đoạn; chúng chưa nằm trong số y. **Embed all sources now** cắt và tạo vector cho cả những nguồn này.
- Đoạn chưa có vector **vẫn tìm được theo từ khóa**, nên dùng được ngay trong lúc chờ.

Trong cột Sources, mỗi nguồn có một dấu nhỏ (rê chuột vào để xem chi tiết):

- **Dấu tick xanh lá:** đã embed xong bằng model đang dùng, tìm được theo nghĩa lẫn từ khóa.
- **Vàng kèm %:** mới embed được một phần; phần còn lại chỉ tìm theo từ khóa.
- **Vòng nét đứt mờ:** chưa embed, chỉ tìm theo từ khóa.

Thời gian và chi phí cho khoảng 24 cuốn sách (khoảng 15 triệu token):

- **Cloud:** vài phút đến vài chục phút. Gemini bản miễn phí giới hạn số lần gọi mỗi phút: gặp giới hạn thì app tự chờ rồi chạy tiếp. Trả phí thì với gemini-embedding-001 khoảng 0,15 USD cho 1 triệu token, tức vài USD, trả một lần.
- **Local, GPU:** khoảng 15–30 phút. **Local, CPU:** vài giờ.

## Dùng trong notebook

Không có công tắc nào trong notebook: cứ hỏi như bình thường. Khi đã có model embedding:

- Các đoạn gửi kèm câu hỏi được chọn bằng cả từ khóa lẫn nghĩa.
- Khi AI tự gọi \`source_search\`, công cụ đó cũng tìm theo cả hai cách.
- Trích dẫn \`[1]\`, \`[2]\` vẫn như cũ.

Dấu hiệu đang chạy tốt: hỏi tiếng Việt về sách tiếng Anh mà AI trả lời ngay, ít dòng "source_search" hơn trước, và ô Context của chat tốn ít token hơn.

AI tự gọi \`source_read\` (mở thẳng chữ của nguồn) **không có nghĩa** là nguồn chưa embed. Công cụ đó không dùng vector. Mỗi kết quả của \`source_search\` có ghi kèm \`(source_read offset N)\` để AI đọc tiếp đúng từ chỗ đó khi đoạn tìm được bị cắt ngang. Câu hỏi về cả tài liệu ("tài liệu này dạy gì") thì AI hay đọc phần đầu hoặc mục lục, dù đã embed hay chưa. Muốn biết đã embed chưa, xem dấu ở từng nguồn.

## Chọn model nào

| Model | Ở đâu | Ghi chú |
|---|---|---|
| \`gemini-embedding-001\`, \`gemini-embedding-2\` | Provider **Google Gemini** | Cloud, đa ngôn ngữ, nhanh. Dùng key Gemini sẵn có |
| \`gemini/gemini-embedding-001\`… | Provider **9Router** | Như trên, đi qua 9Router |
| \`bge-m3\` | File .gguf (llama.cpp) | Local, tìm khác ngôn ngữ rất tốt, chắc chạy |
| \`Qwen3-Embedding-0.6B\` | File .gguf | Local, điểm benchmark đa ngôn ngữ cao |
| \`embeddinggemma-2\` | File .gguf | Local, nhẹ (khoảng 300 MB), giỏi code |

Model **chỉ biết tiếng Anh** (ví dụ granite-embedding-english) gần như vô dụng khi bạn hỏi tiếng Việt.

## Model chạy trên máy (llama.cpp)

![Các file .gguf embedding trong danh sách model](help:embedding-local)

- File .gguf embedding để **chung thư mục** với model chat (thư mục khai ở tab Text). App đọc bên trong file để nhận ra đâu là model embedding, nên tab Embedding chỉ liệt kê chúng; ở tab Text chúng có nhãn \`embedding\` và không có nút Chat.
- Model embedding chạy trong **một llama-server riêng**, không đẩy model chat ra khỏi bộ nhớ.
- Muốn để GPU cho model chat: tab Text → bấm **Restart** trong khung llama.cpp nếu chưa thấy file → **Load settings** của model embedding → **GPU offload** chọn **Layer count…** = **0** → **Save**. Mỗi câu hỏi chỉ chậm thêm chưa tới 1 giây, nhưng tạo vector cho cả kho thì lâu hơn nhiều.
- Cách gọn: để GPU, bấm **Embed all sources now** lúc không chat, xong thì chuyển về 0 layer.

## Đổi model hoặc tắt

- **Đổi model:** vector của hai model không so được với nhau, nên app tạo lại toàn bộ bằng model mới (thanh tiến độ về 0%). Vector của model cũ không được dùng khi tìm. Cùng một model nhưng gọi qua provider khác (gemini-embedding-001 qua Google và qua 9Router) cũng tính là model khác, phải tạo lại. Chọn một model rồi dùng lâu dài.
- **Turn off:** notebook quay về chỉ tìm theo từ khóa. Vector đã tạo vẫn giữ, bật lại đúng model đó thì không phải tạo lại.
- **Xóa vector:** dòng **Stored** trong khung trạng thái cho biết vector của từng model đang chiếm bao nhiêu. **Delete unused vectors** xóa vector của các model không còn dùng; **Delete all vectors** xóa hết. Database được thu gọn ngay sau đó. Mỗi đoạn chỉ giữ một vector (model mới ghi đè model cũ), nên dù không xóa thì dung lượng cũng không phình mãi: khoảng 4 KB mỗi đoạn, khoảng 150 MB cho 24 cuốn sách.

## Reranker và câu hỏi nối tiếp

- **Reranker (tùy chọn)**, cuối tab Embedding: một model đọc câu hỏi cùng ~20 đoạn tìm được tốt nhất và xếp lại, đoạn trả lời đúng lên đầu. Chính xác hơn, chậm hơn một chút. Ví dụ: bge-reranker-v2-m3 (GGUF trên máy, chạy trong llama-server riêng như model embedding), hoặc provider có endpoint \`/rerank\` (Jina, Cohere, vLLM…).
- **Câu hỏi nối tiếp** ("nó dùng để làm gì?") hoặc câu dài hỏi nhiều ý: trước khi tìm, chính model đang trả lời viết lại câu hỏi thành vài truy vấn rõ nghĩa (tối đa 8 giây, quá thì tìm theo câu gốc). Các truy vấn hiện ở dòng **Last reply got … passages** trong ô Context của notebook.

## Khi có lỗi

- Model lỗi, mất mạng, hết quota, hoặc đang bật **Local only** (provider cloud bị chặn): notebook **tự quay về tìm theo từ khóa**, không hỏng câu trả lời. Lỗi hiện ở dòng **Last error** trong tab Embedding.
- Thanh tiến độ đứng yên: bấm lại **Embed all sources now** để chạy tiếp từ chỗ dừng.

## Giới hạn

- Hiện chỉ chat trong **notebook** dùng embedding; Trev và Studio vẫn tìm theo từ khóa.
- Câu hỏi về cả cuốn sách ("cuốn này dạy gì") vẫn nên dùng **Prepare summaries** và **Overview** (xem [Notebooks](/help/notebooks)).
`,
    en: `**Embedding** lets a notebook find passages of its sources **by meaning**, not only by their words. A question in Vietnamese still finds the English passage that says the same ("con trỏ hàm" ↔ "function pointers"), so the AI answers right away and searches again less often, which saves tokens.

## What it does

- Every source is already cut into passages of about 400–500 tokens. The embedding model turns each passage into a **vector**: a list of numbers that describes what it means.
- When you ask, the question becomes a vector too. The app takes the passages whose vectors are **nearest** to it.
- Search by meaning runs **side by side** with search by words, and the two rankings are merged. Words still do better on exact names (\`std::vector\`, function names, error codes, page numbers), so each covers the other.
- Passages that are almost the same in several books (one quoting another, two editions) are kept once. A passage that is only "nearest" without being related is dropped.

## Turning it on

1. Go to **Manage → Models** and open the **Embedding** tab.
2. Pick a **provider**, then a **model** (suggestions below). For a model not in the list, pick **Another model** and type its name.
3. Press **Use this model**. The app tries the model at once; one that fails is reported and not saved.
   - A **cloud** provider (Gemini, 9Router…) asks you to confirm first, since **the whole text of every notebook source** is sent there once, and each question is sent too.

![The confirmation before sources go to a cloud provider](help:embedding-confirm)

Once on, the box below shows **In use: <model>**, the **Embed all sources now** button and a progress bar:

![The Embedding tab while vectors are being made](help:embedding-tab)

## Making the vectors

Search by meaning needs the vectors. Three ways:

- **Embed all sources now** (Embedding tab): does every source of every notebook right away, in the background. You can keep chatting meanwhile.
- **Do nothing:** each time you ask in a notebook, the app makes vectors for its ticked sources bit by bit.
- **Embed this notebook** (a notebook's Sources column, the *Search by meaning* line): only that notebook's sources, leaving the other notebooks alone. The line also shows how far that notebook has got.

Reading the progress bar:

- **x of y passages embedded (z%):** y is the number of passages of the notebook sources, x those with a vector from the model in use.
- **n sources not read yet:** sources no question has touched, so they are not cut into passages yet and are not part of y. **Embed all sources now** cuts and embeds those too.
- A passage without a vector **is still found by its words**, so it works right away while you wait.

In the Sources column every source has a small mark (hover it for details):

- **Green tick:** embedded with the model in use, found by meaning and by words.
- **Amber with a %:** only partly embedded; the rest is found by its words only.
- **Faint dashed circle:** not embedded yet, found by its words only.

Time and cost for about 24 books (about 15 million tokens):

- **Cloud:** a few minutes to a few tens of minutes. Gemini's free tier limits calls per minute: when it hits the limit the app waits and goes on. Paid, gemini-embedding-001 is about 0.15 USD per million tokens, so a few USD, once.
- **Local, GPU:** about 15–30 minutes. **Local, CPU:** several hours.

## Using it in a notebook

There is no switch in the notebook: just ask as usual. With an embedding model set:

- The passages sent with your question are chosen by both words and meaning.
- When the AI calls \`source_search\` itself, that tool searches both ways too.
- Citations \`[1]\`, \`[2]\` work as before.

Signs it works: Vietnamese questions about English books get answered at once, fewer "source_search" lines than before, and the chat's Context panel shows fewer tokens.

The AI calling \`source_read\` (opening a source's text directly) **does not mean** the source is not embedded. That tool uses no vectors. Every \`source_search\` result comes with \`(source_read offset N)\` so the AI can read on from exactly there when a passage it found is cut off. For questions about a whole document ("what does this teach"), the AI often reads its beginning or table of contents, embedded or not. To know whether a source is embedded, look at its mark.

## Which model

| Model | Where | Notes |
|---|---|---|
| \`gemini-embedding-001\`, \`gemini-embedding-2\` | **Google Gemini** provider | Cloud, many languages, fast. Uses your Gemini key |
| \`gemini/gemini-embedding-001\`… | **9Router** provider | The same, through 9Router |
| \`bge-m3\` | .gguf file (llama.cpp) | Local, very good across languages, sure to run |
| \`Qwen3-Embedding-0.6B\` | .gguf file | Local, high multilingual benchmark scores |
| \`embeddinggemma-2\` | .gguf file | Local, light (about 300 MB), good with code |

A model that **only knows English** (granite-embedding-english, for example) is close to useless when you ask in Vietnamese.

## Models on this computer (llama.cpp)

![The embedding .gguf files in the model list](help:embedding-local)

- Embedding .gguf files go in the **same folders** as the chat models (set on the Text tab). The app reads inside each file to tell embedding models apart, so the Embedding tab lists only those; on the Text tab they carry an \`embedding\` badge and have no Chat button.
- The embedding model runs in **its own llama-server** and never pushes the chat model out of memory.
- To leave the GPU to the chat model: Text tab → press **Restart** in the llama.cpp box if the file is not listed yet → the embedding model's **Load settings** → **GPU offload**: **Layer count…** = **0** → **Save**. Each question is then less than a second slower, but embedding a whole library takes much longer.
- An easy routine: keep the GPU, press **Embed all sources now** while you are not chatting, then switch to 0 layers.

## Changing the model or turning it off

- **Changing the model:** two models' vectors do not compare, so the app makes them all again with the new one (the bar goes back to 0%). The old model's vectors are not used for search. The same model through another provider (gemini-embedding-001 via Google and via 9Router) also counts as another model and needs them made again. Pick one model and keep it.
- **Turn off:** notebooks go back to searching by words only. The vectors already made are kept: turning the same model on again needs no new ones.
- **Deleting vectors:** the **Stored** lines in the status box show how much each model's vectors take. **Delete unused vectors** removes those of the models no longer in use; **Delete all vectors** removes them all. The database is compacted right after. Each passage keeps one vector (a new model's replaces the old one), so even without deleting the space does not keep growing: about 4 KB per passage, about 150 MB for 24 books.

## Reranker and follow-up questions

- **Reranker (optional)**, at the end of the Embedding tab: a model reads the question with the ~20 best passages found and reorders them, the ones that really answer it first. More exact, a little slower. For example bge-reranker-v2-m3 (a local GGUF, in its own llama-server like the embedding model), or a provider with a \`/rerank\` endpoint (Jina, Cohere, vLLM…).
- **Follow-up questions** ("what is it for?") or long questions asking several things: before searching, the answering model rewrites the question as a few clear queries (8 seconds at most, else the question is searched as it is). The queries show in the notebook's Context box, on the **Last reply got … passages** line.

## When something fails

- The model fails, you are offline, out of quota, or **Local only** is on (cloud providers blocked): notebooks **fall back to searching by words**, and answers still work. The error shows as **Last error** on the Embedding tab.
- The progress bar stops: press **Embed all sources now** again to go on from where it stopped.

## Limits

- Only **notebook** chats use embeddings for now; Trevs and Studio still search by words.
- Questions about a whole book ("what does this book teach") are still best with **Prepare summaries** and **Overview** (see [Notebooks](/help/notebooks)).
`,
  },

  files: {
    vi: `AI tạo được file **Word (.docx)**, **Excel (.xlsx)**, **PowerPoint (.pptx)**, **PDF** và file chữ hay code, trong chat thường và chat Trev. Chat notebook không tạo file: nhờ ở đó thì AI lưu thành **ghi chú** trong notebook. Cứ nhờ như bình thường: "làm file Word báo cáo về…", "xuất bảng này ra Excel", "soạn 8 slide giới thiệu…".

AI không chạy code để tạo file. Nó chỉ viết nội dung bằng Markdown, app tự dựng file, nên chữ Việt luôn đúng dấu và máy không cần cài Office.

## File nằm ở đâu

- **Chat thường:** file hiện ngay dưới câu trả lời, bấm để tải về. File bị xóa cùng chat.
- **Chat Trev:** file được lưu vào mục **Created by AI** của Trev. Bấm vào để xem trước (Word, Excel, PDF hiện nội dung; PowerPoint hiện ảnh từng slide), tải về, hoặc **Use as a source**. Xem [Trevs](/help/projects).

## Mỗi loại trông thế nào

- **Word:** kiểu văn bản trang trọng: Times New Roman 12pt, chữ đen, căn đều hai bên, tiêu đề và đề mục in đậm cỡ lớn hơn, bảng kẻ đơn giản với hàng tiêu đề in đậm, khổ A4.
- **PDF:** cùng nội dung như Word, font Noto Sans có dấu. Ký tự Noto Sans không có (ký hiệu toán như ∀ ∧ →, chữ Trung, Nhật, Hàn) lấy từ font có sẵn trên máy (Segoe UI Symbol, Microsoft YaHei…).
- **Excel:** mỗi sheet là một bảng. Số, phần trăm và ngày được lưu đúng kiểu; ô bắt đầu bằng \`=\` là công thức, còn \`\\=\` là chữ bắt đầu bằng dấu =. Số điện thoại hay mã có số 0 ở đầu, và ngày trước 1/3/1900, giữ nguyên dạng chữ. Sheet tên "History" (tên Excel giữ riêng) được đổi thành "History 2"; ô dài hơn 32.767 ký tự bị cắt.
- **Công thức toán** (\`$…$\`, \`$$…$$\`) được ghi thành chữ trong Word, PDF, Excel và slide: \`\\forall x\` thành ∀x, \`x^2\` thành x², \`\\dfrac{a+b}{2}\` thành (a+b)/2. Phân số nhiều tầng hay ma trận thì chỉ gần đúng.
- **PowerPoint:** app chọn bố cục cho từng slide theo nội dung: bìa, chuyển chương, thẻ (2 đến 4 ý ngắn), danh sách, các bước, trích dẫn, con số lớn, hai cột, bảng. Có 4 theme (**ocean**, **forest**, **sunset**, **midnight**), icon cho từng slide và ghi chú người nói.

## Quy ước slide

App giữ slide dễ đọc theo các quy ước trình bày quen thuộc:

- Tiêu đề tối thiểu 28pt, nội dung khoảng 24pt (danh sách không dưới 20pt), cả bộ dùng một font.
- Mỗi slide một ý, khoảng 6 dòng là nhiều nhất; danh sách dài tự chia thành "(1/2)", "(2/2)".
- Màu chữ đủ tương phản (chuẩn WCAG AA) ở mọi theme.
- Slide đầu nêu mục tiêu hoặc vấn đề, slide cuối là kết luận; chi tiết để trong ghi chú người nói.

Muốn khác thì nói thẳng với AI: "dùng theme midnight", "thêm một slide so sánh hai cột", "bớt chữ đi".

## Studio xuất file

Trong notebook, kết quả Studio có nút tải: Study guide, Summary, FAQ, Key points ra Markdown, Word hoặc PDF; bảng ra Excel, Word, PDF hoặc CSV; thẻ ghi nhớ ra Excel hoặc CSV; slide ra .pptx. Biểu đồ, thẻ số liệu và các khối tương tác khác trong một phần được ghi thành bảng hoặc danh sách; form và máy tính bị bỏ vì chỉ dùng được trên màn hình. Một thẻ hay ô bắt đầu bằng "=" vẫn là chữ trong Excel, không thành công thức. Xuất file không tốn token. Xem [Notebooks](/help/notebooks).

## Giới hạn

- AI chỉ tạo file mới. Nhờ sửa thì AI viết một bản mới (trong Trev là bản sao nằm cạnh bản gốc).
- Chưa chèn được ảnh hay biểu đồ; công thức toán được ghi thành chữ (xem trên), không phải công thức của Word.
- Ký tự điều khiển lẫn trong nội dung (như ký tự sang trang trong đoạn chép từ PDF) được bỏ hoặc thành xuống dòng, để Word và PowerPoint luôn mở được file.
- Trong PDF, một dòng bảng dài hơn cả trang thì không được chia sang trang sau.
- Tối đa 500.000 ký tự mỗi file, 50.000 ô Excel, 60 slide.
- File AI tạo không bao giờ tự chạy. Với script (.bat, .ps1, .py…), hãy đọc code trước khi chạy.
`,
    en: `The AI can make **Word (.docx)**, **Excel (.xlsx)**, **PowerPoint (.pptx)**, **PDF** and text or code files, in ordinary and Trev chats. Notebook chats make no files: asked there, the AI saves a **note** in the notebook. Just ask: "make a Word report on…", "export this table to Excel", "write 8 slides introducing…".

The AI runs no code to make files. It only writes the content in Markdown and the app builds the file, so accents always come out right and you don't need Office installed.

## Where files go

- **Ordinary chats:** the file appears right under the answer; click it to download. It is deleted with the chat.
- **Trev chats:** the file is saved under the Trev's **Created by AI**. Click it to preview (Word, Excel and PDF show their content; PowerPoint shows each slide), download, or **Use as a source**. See [Trevs](/help/projects).

## What each kind looks like

- **Word:** a formal document: Times New Roman 12pt, black text, justified, bold headings in larger sizes, plain tables with a bold header row, A4.
- **PDF:** the same content as Word, in Noto Sans. Characters Noto Sans lacks (maths symbols like ∀ ∧ →, Chinese, Japanese, Korean) come from a font the computer has (Segoe UI Symbol, Microsoft YaHei…).
- **Excel:** each sheet is one table. Numbers, percentages and dates are stored as such; a cell starting with \`=\` is a formula, while \`\\=\` is text that starts with =. Phone numbers and codes with a leading 0, and dates before 1 March 1900, stay text. A sheet named "History" (a name Excel keeps for itself) becomes "History 2"; a cell longer than 32,767 characters is cut.
- **Maths** (\`$…$\`, \`$$…$$\`) is written as text in Word, PDF, Excel and slides: \`\\forall x\` becomes ∀x, \`x^2\` x², \`\\dfrac{a+b}{2}\` (a+b)/2. Stacked fractions and matrices only come out roughly.
- **PowerPoint:** the app picks each slide's layout from its content: cover, section, cards (2 to 4 short points), list, steps, quote, big numbers, two columns, table. There are 4 themes (**ocean**, **forest**, **sunset**, **midnight**), an icon per slide and speaker notes.

## Slide conventions

The app keeps slides readable by common presentation rules:

- Titles at least 28pt, body around 24pt (lists never below 20pt), one font for the whole deck.
- One idea per slide, about 6 lines at most; long lists split into "(1/2)", "(2/2)".
- Text colours with enough contrast (WCAG AA) in every theme.
- The first slide states the goal or problem, the last one concludes; details go in the speaker notes.

Want something else? Tell the AI: "use the midnight theme", "add a two-column comparison slide", "less text".

## Studio exports

In a notebook, Studio results have download buttons: the Study guide, Summary, FAQ and Key points to Markdown, Word or PDF; tables to Excel, Word, PDF or CSV; flashcards to Excel or CSV; slides to .pptx. Charts, stat cards and the other interactive blocks inside a part are written as tables or lists; forms and calculators are left out, as they only work on screen. A card or cell starting with "=" stays text in Excel rather than becoming a formula. Exports cost no tokens. See [Notebooks](/help/notebooks).

## Limits

- The AI only creates new files. Asked for changes, it writes a new version (in a Trev, a copy next to the original).
- No pictures or charts yet; maths is written as text (see above), not as Word equations.
- Control characters in the content (like the page break in a passage copied from a PDF) are dropped or become line breaks, so Word and PowerPoint always open the file.
- In a PDF, a table row taller than a page is not split across pages.
- Up to 500,000 characters per file, 50,000 Excel cells, 60 slides.
- Files the AI makes never run by themselves. For scripts (.bat, .ps1, .py…), read the code before running it.
`,
  },

  interactive: {
    vi: `Với **giao diện thông minh** (Interactive answers), AI có thể trả lời bằng giao diện bấm được ngay trong chat thay vì chỉ có chữ: biểu đồ, máy tính, checklist, quiz… Có trong cả chat thường, chat Trev và chat notebook. Trong chat notebook và Trev, AI được nhắc vẽ giao diện khi tài liệu có số liệu, các bước, mốc thời gian hay thứ cần so sánh.

Xem minh họa sống của từng loại ở [Thư viện giao diện thông minh](/help/ui-gallery).

AI tự chọn khi thấy giao diện giúp ích hơn; câu hỏi đơn giản vẫn được trả lời bằng chữ. Muốn chắc chắn có thì nói thẳng: "vẽ biểu đồ doanh thu", "làm máy tính ngân sách tháng", "cho mình bộ flashcard theo cấp độ".

## Các loại giao diện

| Loại | Dùng để |
|---|---|
| **Thẻ số liệu** | Vài con số chính, có thanh tiến độ và mũi tên tăng hoặc giảm |
| **Biểu đồ** | Cột, đường hoặc tròn; rê chuột để xem giá trị |
| **Bảng** | Bấm tiêu đề cột để sắp xếp; bảng dài có ô lọc |
| **Máy tính** | Kéo thanh trượt hoặc gõ số, kết quả tính lại ngay (ngân sách, khoản vay…); kết quả có thể kèm thanh tiến độ |
| **Checklist** | Tick việc đã xong, thêm việc mới, xóa việc |
| **Thẻ** | Lưới hoặc danh sách thẻ có icon; bấm thẻ để đưa câu hỏi vào ô chat, lọc theo nhóm và tìm |
| **Mốc thời gian** | Lộ trình, kế hoạch theo tuần, các bước |
| **So sánh** | 2 đến 4 lựa chọn với ưu và nhược điểm |
| **Địa điểm** | Danh sách nơi đến; bấm **Map** để mở OpenStreetMap |
| **Form** | AI hỏi lại nhiều thứ một lúc (ô chữ, ô văn bản dài, số, chọn một, chọn nhiều); bấm nút gửi thì câu trả lời được đưa vào ô chat |
| **Bộ học** | Flashcard và quiz theo cấp độ, đánh dấu thẻ đã thuộc, chấm điểm quiz cuối bài |
| **Sơ đồ tư duy** | Các ý và nhánh con; kéo để di chuyển, Ctrl + cuộn chuột để zoom |
| **Tab** | Gộp nhiều khối trên vào một khung |
| **Khối ghép** | Vài khối khác loại xếp chồng trong một khung (lộ trình ở trên, việc cần làm ở dưới); đặt được trong tab |

## Nút trong giao diện

Các nút như "Tạo bộ flashcard", nút gửi của form hay **Explain** trong quiz **không tự gửi gì**. Chúng chỉ đưa câu hỏi vào ô chat để bạn xem, sửa, rồi tự bấm gửi. Chỉ câu trả lời **mới nhất** mới bấm được các nút này; ở câu cũ chúng bị tắt (tick, lật thẻ, sắp xếp thì vẫn dùng được).

## Trong Studio của notebook

Khi bật, các mục **Summary**, **Study guide** và **FAQ** của Studio có thể kèm giao diện ngay trong từng phần (thẻ số liệu, biểu đồ, mốc thời gian, so sánh…), chỉ dùng số liệu có trong nguồn. Giao diện được kiểm trước khi lưu, sai dạng thì AI làm lại. Xem [Notebooks](/help/notebooks).

## Tắt để tiết kiệm token

Để AI biết cách vẽ, mỗi tin nhắn kèm thêm khoảng 1.000 token hướng dẫn. Không cần thì tắt ở Settings → Personalization → **Interactive answers**. Khi tắt, AI chỉ trả lời bằng chữ, kể cả các mục Studio làm sau đó; giao diện trong các câu trả lời và mục Studio cũ vẫn hiện.

## Cần biết

- App tự vẽ giao diện bằng các thành phần có sẵn và **không chạy code** nào của AI.
- Công thức toán (LaTeX, như $\\frac{1}{2}$ hay $A \\cap B$) hiện đẹp như trong câu trả lời thường, kể cả trong câu hỏi và đáp án quiz.
- Việc đã tick, số đã nhập, tiến độ học… chỉ giữ trong lúc mở trang; tải lại trang là về như lúc đầu.
- AI viết sai dạng thì app hiện đoạn code kèm dòng *This interface could not be drawn* và lý do. Nhờ AI "vẽ lại giao diện" là được.
- Model nhỏ đôi khi viết sai dạng; model mạnh hơn làm ổn định hơn.
- Con số trong giao diện do AI đưa ra và có thể chỉ là ví dụ (thường có ghi chú bên dưới). Kiểm tra trước khi dùng.
`,
    en: `With **Interactive answers**, the AI can answer with an interface you can click right in the chat instead of only text: charts, calculators, checklists, quizzes… It works in ordinary, Trev and notebook chats. In notebook and Trev chats the AI is nudged to draw one when the documents hold numbers, steps, dates or things to compare.

See a live example of every kind in the [Interactive UI gallery](/help/ui-gallery).

The AI picks this when an interface helps more; simple questions still get text. To be sure you get one, ask: "chart the revenue", "make a monthly budget calculator", "give me flashcards in levels".

## Kinds of interface

| Kind | For |
|---|---|
| **Stat cards** | A few key numbers, with progress bars and up or down arrows |
| **Chart** | Bar, line or pie; hover to see the values |
| **Table** | Click a column header to sort; long tables get a filter box |
| **Calculator** | Drag sliders or type numbers and the results update at once (budgets, loans…); a result can have a progress bar |
| **Checklist** | Tick what is done, add new tasks, remove tasks |
| **Cards** | A grid or list of tiles with icons; a tile puts its prompt in the chat box; filter by group and search |
| **Timeline** | Roadmaps, week-by-week plans, steps |
| **Comparison** | 2 to 4 options with pros and cons |
| **Places** | Places to go; **Map** opens OpenStreetMap |
| **Form** | The AI asks several things at once (text, long text, numbers, one choice, several choices); its button puts your answers in the chat box |
| **Study deck** | Flashcards and a quiz in levels, mark cards known, the quiz is graded at the end |
| **Mind map** | Ideas and their branches; drag to move, Ctrl + wheel to zoom |
| **Tabs** | Several of the above in one frame |
| **Section** | Several kinds of block stacked in one frame (a plan on top, things to do under it); fits inside a tab |

## Buttons in an interface

Buttons like "Make flashcards", a form's button or **Explain** in a quiz **send nothing by themselves**. They only put a prompt in the chat box for you to read, edit and send. Only the **latest** answer's buttons do this; in older answers they are off (ticking, flipping and sorting still work).

## In a notebook's Studio

While it is on, Studio's **Summary**, **Study guide** and **FAQ** can hold interfaces right inside their sections (stat cards, a chart, a timeline, a comparison…), using only numbers the sources state. Each one is checked before it is saved; one in the wrong format makes the AI try again. See [Notebooks](/help/notebooks).

## Turn it off to save tokens

So the AI knows how to draw these, each message carries about 1,000 extra tokens of instructions. If you don't need them, turn them off in Settings → Personalization → **Interactive answers**. When off, the AI answers in text only, Studio items made after that too; interfaces in earlier answers and Studio items still show.

## Good to know

- The app draws the interface with its own components and **runs no code** from the AI.
- Maths (LaTeX, like $\\frac{1}{2}$ or $A \\cap B$) shows as in ordinary answers, quiz questions and options included.
- Ticks, numbers you typed and study progress last only while the page is open; reloading starts them over.
- When the AI gets the format wrong, the app shows the code with *This interface could not be drawn* and the reason. Asking the AI to "draw the interface again" usually fixes it.
- Small models get the format wrong more often; stronger models are steadier.
- Numbers in an interface come from the AI and may only be examples (usually noted underneath). Check them before you rely on them.
`,
  },

  models: {
    vi: `Trang **Models** (Manage → Models) là nơi bạn xem, thử và chỉnh từng model của một provider.

![Trang Models](help:models)

Bốn tab ở đầu trang:

- **Text:** các model chat và viết (phần lớn trang này).
- **Embedding:** model giúp notebook tìm đoạn văn theo nghĩa, xem [Embedding](/help/embedding).
- **Image:** model vẽ ảnh khi bạn nhờ AI trong chat, Trev hay Agent, xem [Chat hiệu quả](/help/chat).
- **Voice:** model đọc podcast của notebook, xem [Notebooks](/help/notebooks).

Ở ba tab Embedding, Image và Voice, ô provider có thêm các **sub provider**, mỗi cái là một địa chỉ và key riêng lưu sẵn (loại **OpenAI-compatible** hoặc **Google SDK**).

Ở tab Text, góc trên bên phải chọn **provider**. Mỗi dòng là một model.

## Các nút trên mỗi dòng

- **⭐ (sao):** đánh dấu model bạn tin dùng. Model có sao nằm đầu danh sách và **Auto** chọn chúng trước (xem phần *Giá và cách Auto chọn model* bên dưới).
- **Max context:** giới hạn context của model (xem [Token và context](/help/context)).
- **Mắt:** ẩn model khỏi ô chọn model và khỏi **Auto** (không xóa); bấm lại để hiện. Nút **Hide all** và **Show all hidden** phía trên bảng ẩn hoặc hiện cả loạt (chỉ các model khớp ô tìm, nếu bạn đang tìm). Model ẩn nằm cuối bảng dưới dòng *Hidden*, có nhãn **hidden** màu cam.
- **Test:** gửi thử một tin ngắn, kết quả hiện ở cột Test (chạy được, lỗi key, hết quota, lỗi mạng…). **Test all** thử cả danh sách; với llama.cpp chỉ thử các model đang nạp, vì thử model chưa nạp sẽ nạp nó (vài GB).
- **Settings:** system prompt và tham số **riêng cho model đó** (temperature, top_p, độ dài tối đa…). **Defaults for all models** áp dụng cho mọi model chưa chỉnh riêng.
- **Chat:** mở chat mới với model này.
- **Reload:** tải lại danh sách model từ provider.
- **Thùng rác** (cuối dòng): gỡ model, xem phần dưới.

## Tìm, lọc và gỡ model

Router như 9Router hay OpenRouter liệt kê hàng trăm model. Mấy cách để bảng chỉ còn những model bạn dùng:

- **Ô lọc:** gõ nhiều từ theo thứ tự bất kỳ (\`gemini flash\` ra \`gemini/gemini-3.6-flash\`), thêm \`-từ\` để loại (\`openrouter -free\`).
- **Hàng nút lọc nhanh** dưới ô lọc, mỗi nút kèm số model: **Starred**, **Not hidden**, **Hidden**, **Vision**, **Free**, **Customized** (có Settings riêng), **Failed** (đã lỗi hoặc test hỏng). Nút nào không có model thì ẩn đi.
- Các nút **Hide**, **Show hidden**, **Remove shown** và **Test all** làm cho **mọi model đang lọc**, kể cả ở các trang khác.
- **Ẩn** (mắt) và **gỡ** (thùng rác) khác nhau: model ẩn vẫn nằm trên trang này, chỉ không hiện ở ô chọn model và Auto bỏ qua; model gỡ biến khỏi mọi nơi trong app, trang Models nhẹ hẳn. Provider vẫn giữ model, **Reload** cũng không đem nó lại.
- **Removed models** ở cuối trang (bấm để mở) liệt kê model đã gỡ: bấm một model để đem nó trở lại, hoặc **Bring all back**.
- Bảng hiện **20 model mỗi trang**, nút mũi tên ở cuối bảng. Đổi ô lọc hay nút lọc thì về trang 1.
- Ẩn, gắn sao hay gỡ model thì dòng đó đứng yên tại chỗ và trang không cuộn đi đâu, nên bấm lần lượt cả loạt rất nhanh. Thứ tự (sao lên đầu, ẩn xuống cuối dưới dòng *Hidden*, nhãn **hidden** màu cam) được xếp lại khi mở lại trang.

## Giá và cách Auto chọn model

Dưới bảng là danh sách **Prices (USD per 1M tokens)**: mỗi model một dòng với ba ô **Input**, **Cached**, **Output**, 20 model mỗi trang, theo đúng ô lọc và nút lọc phía trên.

- Gõ giá cho bao nhiêu model tùy ý, qua nhiều trang, rồi bấm **Save** một lần. Dòng đã sửa có nền xanh nhạt; nút ghi số model sẽ lưu, **Discard** bỏ hết chỗ chưa lưu.
- Để trống cả Input lẫn Output là xóa giá. Số mờ trong ô là giá provider tự báo (OpenRouter), dùng khi bạn không gõ giá khác.
- Giá dùng để tính tiền dưới mỗi câu trả lời, trong trang Usage, và để **Auto** chọn model. Model local (llama.cpp) miễn phí nên không có danh sách này.

**Auto** chọn model cho từng tin nhắn theo thứ tự:

1. Model gắn sao ⭐.
2. Việc khó (code, *chứng minh*, *suy luận*, hoặc reasoning **high**): model mạnh hơn trước. Mạnh là model chuyên việc đó (code thì Codestral…), có chỉnh được mức suy nghĩ, hoặc tên kiểu *pro*, *opus*, *sonnet*, *max*; tên kiểu *flash*, *mini*, *lite* bị trừ điểm. Mạnh ngang nhau thì model rẻ hơn.
3. Việc thường: model **rẻ hơn** trước (giá Input + Output); câu hỏi ngắn thì ưu tiên model nhỏ nhanh.
4. Model chưa có giá được coi như giá ở giữa các model đã có giá, nên nhập giá cho vài model không đẩy các model còn lại lên đầu hay xuống cuối. Muốn Auto dùng model miễn phí trước thì gõ giá 0 cho nó.

## Icon cho model và provider

Mỗi model có icon để nhận ra hãng. App tự đoán theo tên (\`gemini…\` → Gemini, \`gpt…\` → OpenAI…), không đoán được thì hiện hình robot. Bạn đổi được:

![Chọn icon cho model](help:icon-picker)

1. Bấm icon ở bên cạnh ngôi sao.
2. Tab **Logos** là logo các hãng (chia Popular, Models, Providers, Apps, có ô tìm); tab **Emoji** để chọn emoji (có bộ chọn sẵn, hoặc gõ/dán emoji bất kỳ).
3. **Auto** quay lại icon tự đoán.

Icon hiện ở trang Models, ô chọn model và avatar câu trả lời. **Provider** cũng có icon, chọn y như vậy: Settings → Providers → bấm icon bên trái ô **Name**.

## Model chạy trên máy với llama.cpp

Chọn provider **llama.cpp** để chạy file \`.gguf\` ngay trên máy. App tự bật \`llama-server\` khi cần và tắt cùng app.

1. Cài llama.cpp (ví dụ \`winget install ggml.llamacpp\`).
2. Ở trang Models với provider llama.cpp, bấm **Add folder…** để chọn **thư mục chứa file .gguf** trong cửa sổ Explorer (file tải bằng app khác cũng dùng được), chọn **GPU**, rồi lưu. Đường dẫn \`llama-server.exe\` cũng chọn được bằng nút **Browse…** cạnh ô của nó.
3. Model được nạp khi bạn chat hoặc bấm **Load** (có hiện % tiến độ).
4. **Load settings** của từng model chỉnh context, GPU offload, batch, Flash Attention, KV cache… Đổi khi model đang nạp thì lần dùng sau model tự nạp lại.
5. Có card NVIDIA thì dùng bản CUDA của llama.cpp sẽ đọc prompt nhanh hơn rõ.

Nhóm tham số **llama.cpp only** (Top K, Min P, Repeat penalty) trong Settings chỉ llama.cpp dùng; các provider khác bỏ qua.

## Embedding: tìm theo nghĩa cho notebook

Tab **Embedding** chọn model giúp notebook tìm đoạn văn theo nghĩa (hỏi tiếng Việt vẫn ra sách tiếng Anh). Cách bật, tạo vector, chọn model và chạy trên máy: xem [Embedding](/help/embedding).

## Mẹo

- Gắn sao 2–3 model bạn hay dùng; chat thường ngày cứ để **Auto**.
- Đổi model giữa chừng được trong cùng provider; model mới sẽ nhận toàn bộ lịch sử.
- Model báo lỗi ở thanh trên? Bấm bình thí nghiệm để xem lý do, xem [Xử lý sự cố](/help/troubleshooting).
`,
    en: `The **Models** page (Manage → Models) is where you view, test and tune each model of a provider.

![The Models page](help:models)

Four tabs at the top:

- **Text:** the models that chat and write (most of this page).
- **Embedding:** the model that lets notebooks find passages by meaning, see [Embedding](/help/embedding).
- **Image:** the model that draws when you ask the AI in a chat, a Trev or the Agent, see [Chatting well](/help/chat).
- **Voice:** the model that reads a notebook's podcasts aloud, see [Notebooks](/help/notebooks).

On the Embedding, Image and Voice tabs the provider box also lists **sub providers**, each an address and key of your own saved once (**OpenAI-compatible** or **Google SDK**).

On the Text tab, the top right picks the **provider**. Each row is a model.

## Buttons on each row

- **⭐ (star):** marks models you trust. Starred models come first and **Auto** picks them first (see *Prices and how Auto picks a model* below).
- **Max context:** the model's context limit (see [Tokens and context](/help/context)).
- **Eye:** hides the model from the model picker and from **Auto** (it is not deleted); click again to show it. **Hide all** and **Show all hidden** above the table do it for many at once (only the models matching the search, when you are searching). Hidden models sit at the end of the table under a *Hidden* line, with an amber **hidden** badge.
- **Test:** sends a short message; the result shows in the Test column (works, bad key, out of quota, network error…). **Test all** tries the whole list; for llama.cpp it only tests loaded models, since testing an unloaded one would load it (several GB).
- **Settings:** system prompt and parameters **for that model only** (temperature, top_p, max length…). **Defaults for all models** applies to every model you haven't tuned.
- **Chat:** starts a new chat with this model.
- **Reload:** reloads the model list from the provider.
- **Bin** (end of the row): removes the model, see below.

## Finding, filtering and removing models

Routers like 9Router or OpenRouter list hundreds of models. Ways to keep the table to the ones you use:

- **Filter box:** several words in any order (\`gemini flash\` finds \`gemini/gemini-3.6-flash\`), \`-word\` to leave some out (\`openrouter -free\`).
- **Quick filters** under the box, each with its count: **Starred**, **Not hidden**, **Hidden**, **Vision**, **Free**, **Customized** (has its own Settings), **Failed** (an error or a failed test). A button with no models is left out.
- **Hide**, **Show hidden**, **Remove shown** and **Test all** act on **every model the filter shows**, on other pages too.
- **Hiding** (eye) and **removing** (bin) differ: a hidden model stays on this page, it is only left out of the model picker and Auto skips it; a removed one leaves every list in the app, so this page gets lighter. The provider keeps it, and **Reload** does not bring it back.
- **Removed models** at the end of the page (click to open) lists the removed ones: click one to bring it back, or **Bring all back**.
- The table shows **20 models a page**, with arrow buttons under it. Changing the filter goes back to page 1.
- Hiding, starring or removing a model leaves its row where it is and the page where it was scrolled, so you can go down a list clicking. The order (starred first, hidden last under a *Hidden* line with an amber **hidden** badge) is set again when the page is opened again.

## Prices and how Auto picks a model

Under the table is the **Prices (USD per 1M tokens)** list: a row per model with three boxes, **Input**, **Cached** and **Output**, 20 models a page, following the filter box and quick filters above.

- Type prices for as many models as you like, across pages, then click **Save** once. Changed rows get a light blue background; the button shows how many models it will save, and **Discard** drops whatever is not saved.
- Leaving both Input and Output empty deletes the price. Dimmed numbers in the boxes are the provider's own prices (OpenRouter), used unless you type others.
- Prices give the cost under each reply and on the Usage page, and let **Auto** pick. Local models (llama.cpp) are free, so they have no such list.

**Auto** picks a model for each message in this order:

1. Starred ⭐ models.
2. Hard work (code, *prove*, *step by step*, or reasoning set to **high**): stronger models first. Stronger means made for that kind of work (Codestral for code…), takes a thinking setting, or named like *pro*, *opus*, *sonnet*, *max*; names like *flash*, *mini*, *lite* count against. Between equals, the cheaper one.
3. Anything else: the **cheaper** model first (Input + Output price); a short question prefers a small fast model.
4. A model without a price counts as the middle of the priced ones, so pricing a few models does not push the rest to the top or the bottom. To have Auto use a free model first, give it a price of 0.

## Icons for models and providers

Every model has an icon so you can tell the company. The app guesses from the name (\`gemini…\` → Gemini, \`gpt…\` → OpenAI…), and shows a robot when it can't. You can change it:

![Picking an icon for a model](help:icon-picker)

1. Click the icon next to the star.
2. The **Logos** tab has company logos (grouped as Popular, Models, Providers, Apps, with a search box); the **Emoji** tab has emoji (a ready set, or type/paste any emoji).
3. **Auto** goes back to the guessed icon.

Icons appear on the Models page, the model box and answer avatars. **Providers** get icons too, picked the same way: Settings → Providers → click the icon left of **Name**.

## Local models with llama.cpp

Choose the **llama.cpp** provider to run \`.gguf\` files on this computer. The app starts \`llama-server\` when needed and stops it with the app.

1. Install llama.cpp (for example \`winget install ggml.llamacpp\`).
2. On the Models page with the llama.cpp provider, click **Add folder…** to pick the **folder with your .gguf files** in an Explorer window (files downloaded with another app work too), pick a **GPU**, then save. The path of \`llama-server.exe\` can be picked the same way with **Browse…** next to its box.
3. A model loads when you chat or press **Load** (a progress % is shown).
4. A model's **Load settings** set context, GPU offload, batch, Flash Attention, KV cache… Changing them while it's loaded makes it reload on next use.
5. With an NVIDIA card, llama.cpp's CUDA build reads prompts much faster.

The **llama.cpp only** group (Top K, Min P, Repeat penalty) in Settings is used by llama.cpp alone; other providers ignore it.

## Embedding: search by meaning for notebooks

The **Embedding** tab picks the model that lets notebooks find passages by meaning (a Vietnamese question still finds an English book). Turning it on, making the vectors, choosing a model and running one locally: see [Embedding](/help/embedding).

## Tips

- Star the 2–3 models you use most; for everyday chat leave it on **Auto**.
- You can switch models mid-chat within the same provider; the new model receives the whole history.
- A model shows an error in the top bar? Press the flask to see why, see [Troubleshooting](/help/troubleshooting).
`,
  },

  privacy: {
    vi: `Trev LLM cho bạn biết **tin nhắn của bạn đi đâu** và cho bạn chặn nó khi cần.

![Tab Privacy trong Settings](help:privacy)

## Local và Cloud

Mỗi provider mang nhãn:

- **Local** (khiên xanh): chạy trên máy này, dữ liệu không ra ngoài.
- **Cloud** (đám mây cam): gửi qua internet tới công ty cung cấp.

Nhãn lấy từ **Where it runs** khi thêm provider (Settings → Providers). Hãng online (OpenAI, Gemini, Claude, OpenRouter) luôn là cloud. **9router tính là cloud** vì nó chuyển tiếp lên các model online, kể cả khi chạy trên máy bạn. Danh sách "Where your providers run" ở tab Privacy cho cái nhìn tổng; sai thì sửa ở tab Providers.

Dưới ô nhập chat luôn có một dòng cho biết tin nhắn đi đâu. Gửi **file đính kèm** hoặc mở chat của Trev có file nguồn bằng model cloud sẽ **hỏi lại trước**.

## Local only

- **Cho cả app:** Settings → Privacy → **Local only mode**. Khi bật, server từ chối mọi yêu cầu tới provider cloud: chỉ model trên máy này trả lời.
- **Cho một Trev:** công tắc **Local only** ở cột phải của trang Trev. Chat của Trev chỉ dùng được model local. Chat đã dùng model cloud thì không chuyển vào Trev Local only được.

## Hồ sơ và hướng dẫn cá nhân

Tên và bio của bạn **chỉ gửi cho model local**. Muốn gửi cho cả model cloud, bật **Share profile with cloud models**. Giọng văn, emoji, các lựa chọn định dạng và system prompt thì luôn được gửi. Xem [Cá nhân hóa](/help/personalization).

## Khóa app

Settings → Privacy → **App lock**: đặt mật khẩu (ít nhất 6 ký tự). Khi đã đặt, app và cả API chỉ mở sau khi nhập mật khẩu, nên người khác dùng chung máy không đọc được chat. Khởi động lại server là khóa lại.

- Khóa app **không mã hóa dữ liệu trên ổ đĩa**. Muốn mã hóa thì bật BitLocker / Device encryption của Windows.
- Quên mật khẩu: chạy lệnh dưới đây trong thư mục dự án.

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Dữ liệu được xóa như thế nào

- Xóa chat, tin nhắn hoặc Trev thì xóa luôn file đính kèm không còn dùng, và SQLite ghi đè vùng dữ liệu đã xóa.
- File tải lên mà chưa gửi sẽ tự xóa sau 1 ngày.
- API key lưu trên máy (không mã hóa) và không bao giờ gửi về trình duyệt.
- Ảnh từ trang web khác trong câu trả lời của AI chỉ tải khi bạn bấm **Load**, để địa chỉ ảnh không mang dữ liệu của bạn ra ngoài.

## Gợi ý dùng

- Tài liệu riêng tư (hợp đồng, hồ sơ cá nhân): Trev **Local only** + model llama.cpp hoặc Ollama.
- Việc bình thường: cloud cho chất lượng cao, nhưng nhớ dòng "đi đâu" dưới ô chat.
`,
    en: `Trev LLM shows you **where your messages go** and lets you block it.

![The Privacy tab in Settings](help:privacy)

## Local and Cloud

Every provider carries a label:

- **Local** (green shield): runs on this computer, data stays here.
- **Cloud** (orange cloud): sent over the internet to the company.

The label comes from **Where it runs** when you add a provider (Settings → Providers). Online companies (OpenAI, Gemini, Claude, OpenRouter) are always cloud. **9router counts as cloud** because it forwards to online models, even when it runs on your computer. The "Where your providers run" list on the Privacy tab gives the overview; if one is wrong, fix it on the Providers tab.

Under the chat box a line always says where the message goes. Sending **attachments**, or opening a Trev chat that has source files, with a cloud model **asks first**.

## Local only

- **For the whole app:** Settings → Privacy → **Local only mode**. When on, the server refuses every request to a cloud provider: only models on this computer answer.
- **For one Trev:** the **Local only** switch in the Trev page's right column. The Trev's chats can only use local models. A chat that already used a cloud model can't join a Local only Trev.

## Your profile and personal instructions

Your name and bio **only go to local models**. To send them to cloud models too, turn on **Share profile with cloud models**. Tone, emoji and format choices and the system prompt are always sent. See [Personalization](/help/personalization).

## App lock

Settings → Privacy → **App lock**: set a password (at least 6 characters). Once set, the app and its API open only after the password, so other people on a shared computer can't read your chats. Restarting the server locks it again.

- App lock does **not encrypt data on disk**. For that turn on Windows BitLocker / Device encryption.
- Forgot the password: run this in the project folder.

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## How data is deleted

- Deleting a chat, message or Trev also deletes attachments nothing else uses, and SQLite overwrites the freed data.
- Uploaded files that were never sent are deleted after 1 day.
- API keys are stored on this computer (not encrypted) and never sent back to the browser.
- Images from other websites in an AI answer only load when you press **Load**, so the image address can't carry your data out.

## Suggested use

- Private documents (contracts, personal records): a **Local only** Trev + a llama.cpp or Ollama model.
- Everyday work: cloud for top quality, but keep an eye on the "where it goes" line under the chat box.
`,
  },

  personalization: {
    vi: `Cá nhân hóa gồm hai nơi trong **Settings**: **Profile** (bạn là ai) và **Personalization** (AI nên viết thế nào).

## Profile

Settings → **Profile**: tên, ảnh đại diện, email và **bio** (vài dòng về bạn: nghề, sở thích, cách bạn muốn được trả lời). AI dùng thông tin này để trả lời đúng người hơn.

- Nút **Profile on/off** dưới ô chat bật hoặc tắt việc gửi hồ sơ cho AI trong từng lúc.
- Với model **cloud**, tên và bio chỉ được gửi khi bạn cho phép ở Settings → Privacy, xem [Riêng tư](/help/privacy).

## Personalization

![Tab Personalization](help:personalization)

Settings → **Personalization** chỉnh cách AI viết, áp dụng cho **mọi chat và mọi model**, có hiệu lực ngay:

- **Text size, theme, font, màu và ảnh nền:** nay ở Settings → **Appearance**: chọn preset màu cho giao diện sáng và tối (hoặc tự chọn màu nền, chữ, nhấn), font, cỡ chữ, và một ảnh nền cho cả app với độ mờ (Blur) và độ phủ (Dimming) để chữ dễ đọc. Chỉ lưu trong trình duyệt này, không ảnh hưởng AI.
- **Base style and tone:** giọng chung của câu trả lời.
- **Warmth:** độ ấm áp, đồng cảm.
- **Enthusiasm:** độ hào hứng.
- **Emoji:** tần suất dùng emoji.
- **Visual answers:** bảng, sơ đồ, ví dụ minh họa.
- **Headers and lists:** tiêu đề và gạch đầu dòng thay cho đoạn văn.
- **Interactive answers:** cho AI trả lời bằng biểu đồ, máy tính, checklist, quiz… ngay trong chat (xem [Giao diện thông minh](/help/interactive)). Tắt đi thì mỗi tin nhắn đỡ khoảng 1.000 token.
- **Reset** đưa mọi thứ về mặc định.

> Muốn dặn AI bằng lời (xưng hô, cách trả lời…), viết vào **system prompt**: Models → **Defaults for all models** cho mọi model, hoặc Settings của một model cho riêng nó. Khi mâu thuẫn với các lựa chọn bên trên thì **system prompt thắng**.

## Giao diện sáng / tối

Nút ở góc trên bên phải trang Settings (**Dark mode** / **Light mode**) đổi giao diện.

## Khác với Instructions của Trev

Personalization áp dụng cho **mọi chat**. **Instructions** của [Trev](/help/projects) chỉ áp dụng cho chat trong Trev đó và nên nói về công việc cụ thể (vai trò, nguồn, cách trích dẫn). Dùng cả hai cùng lúc được.
`,
    en: `Personalisation lives in two places in **Settings**: **Profile** (who you are) and **Personalization** (how the AI should write).

## Profile

Settings → **Profile**: name, avatar, email and **bio** (a few lines about you: your work, interests, how you like to be answered). The AI uses this to answer the right person.

- The **Profile on/off** button under the chat box turns sending your profile on or off at any moment.
- For **cloud** models your name and bio are only sent when you allow it in Settings → Privacy, see [Privacy](/help/privacy).

## Personalization

![The Personalization tab](help:personalization)

Settings → **Personalization** tunes how the AI writes, for **every chat and every model**, applied right away:

- **Text size, theme, font, colors and background picture:** now in Settings → **Appearance**: a color preset for light and dark (or your own background, text and accent colors), the font, the text size, and a picture behind the whole app with Blur and Dimming so text stays readable. Kept in this browser only; it does not change the AI.
- **Base style and tone:** the overall voice of answers.
- **Warmth:** how caring and empathetic it sounds.
- **Enthusiasm:** how energetic it sounds.
- **Emoji:** how often it uses emoji.
- **Visual answers:** tables, diagrams and worked examples.
- **Headers and lists:** headings and bullet points instead of paragraphs.
- **Interactive answers:** lets the AI answer with charts, calculators, checklists, quizzes… in the chat (see [Interactive answers](/help/interactive)). Turning it off saves about 1,000 tokens per message.
- **Reset** returns everything to default.

> To tell the AI things in your own words (how to address you, how to answer…), write them in the **system prompt**: Models → **Defaults for all models** for every model, or one model's Settings for just that one. When it disagrees with the options above, **the system prompt wins**.

## Light / dark theme

The button at the top right of Settings (**Dark mode** / **Light mode**) switches the theme.

## Not the same as a Trev's Instructions

Personalization applies to **every chat**. A [Trev's](/help/projects) **Instructions** only apply to chats in that Trev and should describe the specific job (role, sources, how to cite). You can use both at once.
`,
  },

  mcp: {
    vi: `**MCP** (Model Context Protocol) là cách nối công cụ ngoài cho AI: đọc thư mục trên máy, tra cứu web, gọi một dịch vụ… Mỗi máy chủ MCP cung cấp một bộ công cụ mà model có thể gọi.

Vào **Manage → MCP**. Công cụ chỉ được đưa cho AI khi nút **Tools** ở ô chat đang bật, và model phải hỗ trợ tool calling.

## Thêm một máy chủ MCP

Bấm **Add server**:

![Hộp thoại Add MCP server](help:mcp-add)

- **Name:** tên bạn đặt.
- **Transport:**
  - **stdio (local command):** app chạy một lệnh trên máy. Điền **Command** (ví dụ \`npx\`) và **Arguments** mỗi dòng một tham số (ví dụ \`-y\`, \`@modelcontextprotocol/server-filesystem\`, rồi đường dẫn thư mục cho phép đọc).
  - **HTTP:** kết nối tới một URL (Streamable HTTP), kèm header nếu cần.
- **Environment variables:** mỗi dòng \`KEY=value\`, dùng cho API key của máy chủ đó. Để trống khi sửa nghĩa là giữ giá trị đã lưu.

Đã có sẵn cấu hình kiểu Claude Desktop? Bấm **Import JSON** rồi dán khối \`mcpServers\`. **Recheck** kiểm tra lại kết nối các máy chủ.

> Ví dụ: cho AI đọc một thư mục tài liệu bằng máy chủ \`@modelcontextprotocol/server-filesystem\` với \`npx\` làm Command.

## Quyền: luôn được hỏi trước

Mỗi lần AI gọi một công cụ MCP, một thẻ hỏi hiện ngay trên ô chat (bấm chọn hoặc nhấn phím số, rồi **Confirm**):

- **Allow:** cho lần này.
- **Always allow:** cho công cụ đó từ nay, không hỏi nữa.
- **Deny:** từ chối; AI được báo là bị từ chối.

Các công cụ bạn đã chọn "Always allow" xem và gỡ ở **Settings → Tool permissions**.

## An toàn

- Máy chủ stdio chạy **với quyền của bạn** trên máy này. Chỉ thêm máy chủ bạn tin tưởng và cấp thư mục tối thiểu cần thiết.
- Nội dung công cụ trả về (trang web, file) có thể chứa chỉ dẫn độc hại nhắm vào AI. Đọc kỹ thẻ hỏi trước khi bấm Always allow.
- Công cụ làm danh sách công cụ gửi kèm mỗi tin nên **tốn context** (dòng *MCP tools* trong panel Context). Tắt **Tools** khi không cần, xem [Token và context](/help/context).
`,
    en: `**MCP** (Model Context Protocol) is a way to plug outside tools into the AI: read a folder on your computer, look things up on the web, call a service… Each MCP server provides a set of tools the model can call.

Go to **Manage → MCP**. Tools are only offered to the AI when the **Tools** button in the chat box is on, and the model must support tool calling.

## Add an MCP server

Click **Add server**:

![The Add MCP server dialog](help:mcp-add)

- **Name:** whatever you like.
- **Transport:**
  - **stdio (local command):** the app runs a command on this computer. Fill **Command** (e.g. \`npx\`) and **Arguments**, one per line (e.g. \`-y\`, \`@modelcontextprotocol/server-filesystem\`, then the folder it may read).
  - **HTTP:** connects to a URL (Streamable HTTP), with headers if needed.
- **Environment variables:** one \`KEY=value\` per line, for that server's API key. Leaving it empty when editing keeps the saved value.

Already have a Claude Desktop style config? Click **Import JSON** and paste the \`mcpServers\` block. **Recheck** tests the servers' connections again.

> Example: let the AI read a documents folder with the \`@modelcontextprotocol/server-filesystem\` server and \`npx\` as the Command.

## Permissions: you are always asked first

Every time the AI calls an MCP tool, a card appears right above the chat box (click a choice or press its number, then **Confirm**):

- **Allow:** for this time.
- **Always allow:** for that tool from now on, no more asking.
- **Deny:** refuse; the AI is told it was denied.

Tools you set to "Always allow" are listed, and removable, in **Settings → Tool permissions**.

## Safety

- A stdio server runs **with your rights** on this computer. Only add servers you trust and give them the smallest folder they need.
- What a tool returns (web pages, files) can contain instructions aimed at the AI. Read the card before pressing Always allow.
- The tool list is sent with every message, so it **costs context** (the *MCP tools* row in the Context panel). Turn **Tools** off when you don't need them, see [Tokens and context](/help/context).
`,
  },

  skills: {
    vi: `**Skill** là một "quy trình" bạn dạy cho AI: một thư mục có file \`SKILL.md\` mô tả cách làm một loại việc (ví dụ tóm tắt biên bản họp theo mẫu của bạn), kèm script hoặc tài liệu nếu cần.

Vào **Manage → Skills**:

![Trang Skills](help:skills)

## Thêm skill

- **Upload file .zip:** một hay nhiều skill trong một file zip (tối đa 50 MB).
- **Upload folder:** chọn thư mục skill, hoặc thư mục chứa nhiều skill (tối đa 100 MB).
- Skill trùng tên thư mục sẽ **thay thế** skill cũ. Các thư mục \`node_modules\`, \`.git\`, \`__pycache__\`, \`.venv\` bị bỏ qua.

## Một skill trông như thế nào

\`\`\`text
meeting-notes/
  SKILL.md        <- bắt buộc
  scripts/        <- tùy chọn
  references/     <- tùy chọn
  assets/         <- tùy chọn
\`\`\`

\`SKILL.md\` mở đầu bằng front matter:

\`\`\`text
---
name: meeting-notes
description: Turns a raw meeting transcript into decisions, action items and owners. Use when the user pastes meeting notes or asks for a summary of a meeting.
---
Summarize the transcript as: Decisions, Action items (owner, due date), Open questions.
\`\`\`

**\`description\` là quan trọng nhất:** AI chỉ thấy tên và dòng mô tả này để quyết định có dùng skill hay không. Hãy viết nó nói rõ **skill làm gì** và **khi nào dùng** ("Use when…"). Mô tả thiếu hoặc quá ngắn sẽ bị app cảnh báo ngay trong trang chi tiết của skill (bấm vào skill để xem mô tả, cảnh báo và từng file).

## Dùng skill

- Trong chat, gõ \`/\` rồi chọn skill, hoặc gõ thẳng \`/meeting-notes\` ở đầu tin nhắn hoặc sau một dấu cách. Nút **Tools** cần đang bật.
- AI đọc skill bằng công cụ \`skill_read\` và chạy script (nếu có) bằng \`skill_run\` (python, node, powershell, bash, cmd; thư mục làm việc là thư mục skill).
- **Công tắc** bên phải mỗi skill bật/tắt nó; **thùng rác** xóa skill.

## Quyền

Đọc file trong skill không cần hỏi. **Chạy script thì luôn hỏi trước** (**Allow / Always allow / Deny**), xem [MCP](/help/mcp). Chỉ cài skill bạn tin: script chạy với quyền của bạn trên máy này.

## Mẹo

- Một skill một việc, mô tả ngắn gọn một hai câu.
- Skill thừa nên tắt đi: danh sách skill cũng chiếm context (dòng *Skills* trong panel Context).
- Gặp quy trình lặp lại hằng tuần (báo cáo, review, soạn email theo mẫu)? Đó là ứng viên tốt cho skill.
`,
    en: `A **skill** is a "routine" you teach the AI: a folder with a \`SKILL.md\` file describing how to do one kind of job (for example summarising meeting minutes in your template), with scripts or documents if needed.

Go to **Manage → Skills**:

![The Skills page](help:skills)

## Add a skill

- **Upload file .zip:** one or more skills in a zip file (up to 50 MB).
- **Upload folder:** pick a skill folder, or a folder holding several skills (up to 100 MB).
- A skill with the same folder name **replaces** the old one. \`node_modules\`, \`.git\`, \`__pycache__\` and \`.venv\` are skipped.

## What a skill looks like

\`\`\`text
meeting-notes/
  SKILL.md        <- required
  scripts/        <- optional
  references/     <- optional
  assets/         <- optional
\`\`\`

\`SKILL.md\` starts with front matter:

\`\`\`text
---
name: meeting-notes
description: Turns a raw meeting transcript into decisions, action items and owners. Use when the user pastes meeting notes or asks for a summary of a meeting.
---
Summarize the transcript as: Decisions, Action items (owner, due date), Open questions.
\`\`\`

**The \`description\` matters most:** the AI only sees the name and this line to decide whether to use the skill. Make it say **what the skill does** and **when to use it** ("Use when…"). A missing or very short description gets a warning on the skill's detail page (click a skill to see its description, warnings and every file).

## Using a skill

- In a chat, type \`/\` and pick a skill, or type \`/meeting-notes\` at the start of a message or after a space. The **Tools** button must be on.
- The AI reads the skill with the \`skill_read\` tool and runs scripts (if any) with \`skill_run\` (python, node, powershell, bash, cmd; the working directory is the skill folder).
- The **switch** at the right of each skill turns it on or off; the **bin** deletes it.

## Permissions

Reading files inside a skill needs no asking. **Running a script always asks first** (**Allow / Always allow / Deny**), see [MCP](/help/mcp). Only install skills you trust: scripts run with your rights on this computer.

## Tips

- One skill, one job, with a one or two sentence description.
- Switch off skills you don't use: the skill list also takes context (the *Skills* row in the Context panel).
- A routine you repeat weekly (reports, reviews, email templates)? A good candidate for a skill.
`,
  },

  troubleshooting: {
    vi: `Các tình huống hay gặp và cách xử lý.

## Model không trả lời hoặc báo lỗi

1. Ở thanh trên, bấm nút **bình thí nghiệm** (hoặc **Test** ở trang **Models**) để xem lý do.
2. Thường gặp:
   - **Key sai hoặc hết hạn:** vào Settings → Providers, dán lại API key, **Save**, rồi **Test connection**.
   - **Hết quota hoặc hết tiền:** kiểm tra gói và số dư ở trang của hãng.
   - **Lỗi mạng:** xem chữ **Online** ở thanh trên; khi mất mạng, provider cloud bị khóa.
3. Thử một model khác của cùng provider, hoặc để **Auto** chọn.

## Không thấy model nào trong danh sách

- Bấm **Reload** ở trang Models để tải lại danh sách.
- Kiểm tra **Base URL** của provider (thường kết thúc bằng \`/v1\`) rồi **Test connection**.
- 9router hoặc Ollama phải **đang chạy** trên máy. llama.cpp thì cần thêm thư mục chứa file \`.gguf\` ở trang Models.
- Danh sách của OpenAI và Gemini đã bỏ các model không chat được (embedding, giọng nói, tạo ảnh).

## Không thấy ô Context hoặc giới hạn

Với **OpenAI**, giới hạn context không có trong danh sách model nên chỉ hiện số token đã dùng, xem [Token và context](/help/context).

## Câu trả lời dừng ngang

Khung vàng dưới câu trả lời cho biết lý do:

- **Cut off (output limit):** model chạm giới hạn đầu ra hoặc đầy context. Tăng **Max tokens** trong Settings của model, hoặc gõ **/compact**. Nút **Continue** bảo model viết tiếp.
- **Connection closed:** nhà cung cấp hoặc cổng trung gian (9router…) đóng kết nối giữa chừng mà không báo lỗi. App tự nhờ model viết tiếp tối đa 2 lần; nếu vẫn đứt thì hiện khung này. Bấm **Continue** hoặc **Regenerate**; lỗi này thường là nhất thời ở phía nhà cung cấp.
- **Content filter:** bộ lọc nội dung của nhà cung cấp chặn. Thử diễn đạt lại câu hỏi hoặc đổi model.

## Công cụ hay skill không chạy

- Bật nút **Tools** ở ô chat. Model phải hỗ trợ **tool calling**; model không hỗ trợ sẽ không gọi được công cụ.
- Thẻ hỏi **Allow / Deny** đang chờ bạn trả lời? AI chờ cho tới khi bạn chọn.

## Provider cloud bị từ chối

Có thể **Local only** đang bật (cho cả app ở Settings → Privacy, hoặc cho Trev). Tắt nó hoặc chọn model local, xem [Riêng tư](/help/privacy).

## Quên mật khẩu khóa app

Chạy trong thư mục dự án:

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Đổi cổng chạy

Mặc định giao diện chạy ở cổng 7331 và API ở 7332. Đổi cổng API bằng biến môi trường \`API_PORT\`.

## "This interface could not be drawn"

AI viết giao diện sai dạng nên app hiện đoạn code kèm lý do. Nhờ AI "vẽ lại giao diện", hoặc dùng model mạnh hơn. Không cần giao diện thì tắt **Interactive answers** ở Settings → Personalization. Xem [Giao diện thông minh](/help/interactive).

## Podcast không đọc được

- **"No voice model is picked":** chọn model đọc ở trang **Models**, tab **Voice**, rồi vào menu **⋮** của podcast chọn **Record again**. Kịch bản vẫn được giữ, không phải viết lại.
- **Giọng Gemini báo "should only be used for TTS":** câu quá ngắn (như "Xin chào") làm model tưởng phải trả lời bằng chữ. Thử lại, hoặc đọc bằng **edge-tts**.
- **Lỗi 429** (hết lượt tạm thời): app tự chờ rồi thử lại vài lần. Gói miễn phí của Gemini chỉ cho ít lượt mỗi ngày; edge-tts của 9Router thì miễn phí.

## Tạo ảnh không được

- Gói miễn phí của Gemini không cho tạo ảnh. Dùng key có trả phí, hoặc một model ảnh của 9Router.
- Model báo không nhận kích thước ảnh thì app tự thử lại không kèm kích thước.

## PDF scan đọc lâu hoặc không đọc được

- Chỉ nguồn của [notebook](/help/notebooks) mới được đọc bằng OCR; PDF scan gắn vào chat thường thì báo lỗi.
- Mỗi lúc đọc một file, nhiều trang song song (tối đa 8, bằng một nửa số luồng CPU): khoảng 0,4–0,5 giây một trang trên máy 16 luồng, máy yếu hơn thì lâu hơn. Tắt app giữa chừng thì lần sau đọc tiếp.
- Nhiều sách scan thì rất lâu (300.000 trang mất khoảng hai ngày). Tìm bản PDF có sẵn chữ (bôi đen được) nếu có thể.
- Tam giác vàng cạnh nguồn nghĩa là có trang đọc kém: kiểm lại trước khi trích dẫn.

## Vẫn chưa được?

Thử mở chat mới, tải lại trang (F5), hoặc khởi động lại app (đóng cửa sổ console của \`Trev LLM.bat\` rồi mở lại, hoặc chạy lại \`pnpm dev\`). Dữ liệu chat nằm trong thư mục \`server/data\` nên khởi động lại không làm mất chat.
`,
    en: `Common situations and what to do.

## A model doesn't answer or shows an error

1. In the top bar press the **flask** button (or **Test** on the **Models** page) to see why.
2. Usual causes:
   - **Wrong or expired key:** go to Settings → Providers, paste the API key again, **Save**, then **Test connection**.
   - **Out of quota or credit:** check the plan and balance on the company's site.
   - **Network error:** look at **Online** in the top bar; when offline, cloud providers are locked.
3. Try another model of the same provider, or let **Auto** choose.

## No models in the list

- Press **Reload** on the Models page.
- Check the provider's **Base URL** (usually ends in \`/v1\`) and **Test connection**.
- 9router or Ollama must be **running** on your computer. llama.cpp needs a folder with \`.gguf\` files added on the Models page.
- OpenAI's and Gemini's lists leave out models that can't chat (embeddings, speech, image generation).

## No Context limit shown

For **OpenAI** the context limit isn't in the model list, so only tokens used are shown, see [Tokens and context](/help/context).

## An answer stops halfway

The yellow box under the answer says why:

- **Cut off (output limit):** the model hit its output limit or the context was full. Raise **Max tokens** in the model's Settings, or type **/compact**. **Continue** asks the model to write on.
- **Connection closed:** the provider or a gateway (9router…) closed the connection mid-answer without an error. The app asks the model to carry on up to 2 times itself; if it still breaks you see this box. Press **Continue** or **Regenerate**; it is usually a temporary problem on the provider's side.
- **Content filter:** the provider's content filter stopped it. Try rewording the question or another model.

## Tools or skills don't run

- Turn the **Tools** button on in the chat box. The model must support **tool calling**; otherwise it can't call tools.
- Is an **Allow / Deny** card waiting? The AI waits until you choose.

## A cloud provider is refused

**Local only** may be on (for the whole app in Settings → Privacy, or for the Trev). Turn it off or pick a local model, see [Privacy](/help/privacy).

## Forgot the app lock password

Run in the project folder:

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Changing the ports

By default the interface runs on port 7331 and the API on 7332. Change the API port with the \`API_PORT\` environment variable.

## "This interface could not be drawn"

The AI wrote the interface in the wrong format, so the app shows the code and the reason. Ask the AI to "draw the interface again", or use a stronger model. If you do not need interfaces, turn off **Interactive answers** in Settings → Personalization. See [Interactive answers](/help/interactive).

## A podcast is not read aloud

- **"No voice model is picked":** pick a reading model on the **Models** page, **Voice** tab, then choose **Record again** in the podcast's **⋮** menu. The script is kept, nothing is written again.
- **A Gemini voice says "should only be used for TTS":** a very short line (like "Hello") makes the model think it should answer in text. Try again, or read with **edge-tts**.
- **Error 429** (out of requests for now): the app waits and tries again a few times. Gemini's free tier allows few requests a day; 9Router's edge-tts is free.

## Pictures are not made

- Gemini's free tier makes no pictures. Use a paid key, or one of 9Router's picture models.
- A model that refuses the picture size is asked again without it.

## A scanned PDF reads slowly or not at all

- Only [notebook](/help/notebooks) sources are read with OCR; a scanned PDF attached to an ordinary chat is refused.
- One file at a time, several pages in parallel (up to 8, half the CPU's threads): about 0.4 to 0.5 seconds a page on a 16-thread computer, longer on a slower one. Close the app halfway and it carries on next time.
- Many scanned books take very long (300,000 pages is about two days). Find a PDF with real text (one you can select) when you can.
- A yellow triangle by a source means some pages read poorly: check them before you cite.

## Still stuck?

Try a new chat, reload the page (F5), or restart the app (close the console window of \`Trev LLM.bat\` and open it again, or run \`pnpm dev\` again). Chat data lives in the \`server/data\` folder, so restarting does not lose chats.
`,
  },

  'ui-gallery': { vi: gallery('vi'), en: gallery('en') },
};
