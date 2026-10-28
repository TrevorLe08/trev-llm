import type { HelpLang } from './sections.ts';
import { gallery } from './gallery.ts';

// The Help guides (Markdown), one per section id and language. Button and menu names are written as they appear in the app.
// ![alt](help:name) is a screenshot: HelpPage swaps it for /help-img/<name>-light|dark.png to match the theme.
export const GUIDES: Record<string, Record<HelpLang, string>> = {
  'quick-start': {
    vi: `Trev AI không tự mang theo model. Bạn nối nó với một **provider** (nơi model chạy), rồi chọn model để chat. Có ba cách:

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
3. **API key:** dòng nhỏ dưới ô có link **Get an API key** dẫn thẳng tới trang lấy key của hãng. Key chỉ lưu trên máy này và không bao giờ gửi ngược về trình duyệt.
4. **Where it runs:** *Internet (cloud)* hay *This computer (local)*. Việc này quyết định quyền riêng tư, xem [Riêng tư](/help/privacy). Hãng online luôn là cloud.
5. Bấm **Add**, rồi **Test connection** để chắc key và địa chỉ đúng.

> Dùng Ollama: chọn **Other**, đặt Base URL là \`http://localhost:11434/v1\`. Cổng 11434 được nhận là Local. Dùng model \`.gguf\` trực tiếp thì không cần provider này: chọn provider **llama.cpp** và xem [Models và icon](/help/models).

## Bước 2. Chọn provider và model

Ở thanh trên cùng, ô bên trái là **provider**, ô bên phải là **model**:

![Danh sách model ở thanh trên](help:model-picker)

- **Auto** tự chọn model hợp với từng tin nhắn (ưu tiên model bạn gắn sao ⭐).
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
- **Search** (hoặc **Ctrl + K**) tìm chat, project, notebook và trang. Xem [Chat hiệu quả](/help/chat).
- **Projects:** mỗi project là một thư mục chat có chung hướng dẫn và file nguồn, xem [Projects](/help/projects). Nút thư mục có dấu + tạo project mới.
- **Notebooks:** học và nghiên cứu từ tài liệu, có trích dẫn và Studio, xem [Notebooks](/help/notebooks).
- **Chats:** mỗi dòng có menu **…** để **Rename**, **Move to project** hoặc **Delete**.
- **Manage** mở Models, MCP, Skills và Settings. **Profile** ở dưới cùng mở hồ sơ của bạn.

## Làm gì tiếp theo

- Muốn chat tốt hơn: [Chat hiệu quả](/help/chat).
- Muốn đỡ tốn tiền và token: [Token và context](/help/context).
- Làm việc dài với tài liệu: [Projects](/help/projects).
`,
    en: `Trev AI does not come with models. You connect it to a **provider** (where a model runs) and pick a model to chat with. There are three ways:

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
3. **API key:** the small line under the field has a **Get an API key** link to the company's key page. The key is stored on this computer only and is never sent back to the browser.
4. **Where it runs:** *Internet (cloud)* or *This computer (local)*. This drives your privacy, see [Privacy](/help/privacy). Online companies are always cloud.
5. Press **Add**, then **Test connection** to make sure the key and address work.

> Using Ollama: pick **Other** and set the Base URL to \`http://localhost:11434/v1\`. Port 11434 is recognised as Local. For \`.gguf\` files you don't need this: choose the **llama.cpp** provider and see [Models and icons](/help/models).

## Step 2. Pick a provider and a model

In the top bar, the left box is the **provider** and the right box is the **model**:

![The model list in the top bar](help:model-picker)

- **Auto** picks a model that suits each message (models you starred ⭐ come first).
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
- **Search** (or **Ctrl + K**) finds chats, projects, notebooks and pages. See [Chatting well](/help/chat).
- **Projects:** a project is a folder of chats that share instructions and source files, see [Projects](/help/projects). The folder button with a + makes a new one.
- **Notebooks:** study and research from your documents, with citations and Studio, see [Notebooks](/help/notebooks).
- **Chats:** every row has a **…** menu with **Rename**, **Move to project** and **Delete**.
- **Manage** opens Models, MCP, Skills and Settings. **Profile** at the bottom opens your profile.

## What next

- Better chats: [Chatting well](/help/chat).
- Spend fewer tokens and less money: [Tokens and context](/help/context).
- Long work with documents: [Projects](/help/projects).
`,
  },

  chat: {
    vi: `Phần này gom những thứ bạn dùng mỗi ngày ở ô nhập tin nhắn.

![Ô nhập tin nhắn](help:composer)

## Gửi và đính kèm

- **Enter** gửi, **Shift + Enter** xuống dòng.
- Nút **kẹp giấy** (hoặc kéo thả file vào ô chat) để đính kèm. Nhận ảnh và tài liệu (PDF, Word, Excel, PowerPoint, txt, md, csv), tối đa 20 MB mỗi file.
- Ảnh chỉ model có khả năng nhìn (vision) mới đọc được. Model không có vision thì app báo khi bạn gửi.
- Code hoặc cả thư mục thì đưa vào **project** thay vì đính kèm, xem [Projects](/help/projects).
- Gửi file bằng model **cloud** sẽ hỏi lại trước vì file rời khỏi máy.

## Thinking (mức suy nghĩ)

Nút **Thinking** chọn model nghĩ nhiều hay ít trước khi trả lời: **Off / Low / Medium / High**, hoặc **Default** (theo cài đặt của model). Chỉ hiện với model có hỗ trợ suy nghĩ.

- Câu hỏi đơn giản (dịch, sửa chính tả, tóm tắt ngắn): Off hoặc Low cho nhanh và rẻ.
- Toán, lập trình khó, lập luận nhiều bước: Medium hoặc High.
- Phần suy nghĩ tính vào token, nên High luôn tốn hơn.

## Tools và Profile

- **Tools on/off:** cho phép model dùng MCP và skill. Mỗi lần chạy lệnh hoặc gọi MCP đều hiện thẻ hỏi **Allow / Always allow / Deny**. Xem [MCP](/help/mcp) và [Skills](/help/skills). Model phải hỗ trợ tool calling.
- **Profile on/off:** gửi hay không gửi tên và bio của bạn kèm tin nhắn. Với model cloud, mặc định chỉ gửi khi bạn cho phép ở Settings → Privacy, xem [Riêng tư](/help/privacy).

## Gõ / để gọi lệnh và skill

Gõ \`/\` ở bất kỳ đâu trong tin nhắn (đầu ô hoặc sau dấu cách), danh sách gợi ý hiện ra. **Tab** hoặc **Enter** chọn nhanh.

![Danh sách lệnh và skill khi gõ /](help:slash)

- **/compact** tóm tắt chat để giải phóng context, xem [Token và context](/help/context). Có thể thêm yêu cầu phía sau, ví dụ \`/compact giữ lại các quyết định về code\`.
- **/tên-skill** gọi một skill bạn đã cài, xem [Skills](/help/skills).
- **/helper** (chỉ trong chat của project có helper) tự tay giao việc cho một helper, xem [Helpers](/help/helpers).

## Sửa tin nhắn, nhánh và trả lời lại

- **Sửa tin nhắn** của bạn không ghi đè: nó tạo một **nhánh** mới. Mũi tên **‹ ›** dưới tin nhắn để chuyển giữa các nhánh, nên bạn thử câu hỏi khác mà không mất câu trả lời cũ.
- **Regenerate** bắt model trả lời lại câu hỏi đó, cũng thành nhánh mới.
- **Stop** dừng câu trả lời đang chạy, phần đã viết được giữ lại. Dừng giữa chừng một việc của helper thì helper dừng luôn.

## Tìm kiếm nhanh

Bấm ô **Search** ở thanh bên hoặc nhấn **Ctrl + K** ở bất kỳ đâu:

![Hộp tìm kiếm](help:search)

- Chưa gõ gì: hiện **Recents** (chat gần đây) và **Actions** (New chat, New project, New notebook).
- Khi gõ: tìm trong tiêu đề **và nội dung** các chat, tên project, tên notebook và các trang (Projects, Notebooks, Models, MCP, Skills, Settings, Help). Chat thuộc project hay notebook hiện kèm tên của nó.
- Các tab **All / Chats / Projects / Notebooks / Pages** lọc theo loại. Phím **Tab** đổi tab, **↑ ↓** di chuyển, **Enter** mở, **Esc** đóng.

## Panel bên phải

Nút ở góc trên phải bật tắt panel. Nó cho biết chat đã dùng bao nhiêu token, skill nào, công cụ nào và file nào đã được gửi. Chi tiết ở [Token và context](/help/context).

## Câu trả lời có file và giao diện

- Nhờ AI làm file Word, Excel, PowerPoint hay PDF thì file hiện ngay dưới câu trả lời để tải về, xem [AI tạo file](/help/files).
- AI có thể trả lời bằng biểu đồ, máy tính, checklist hay quiz bấm được ngay trong chat, xem [Giao diện thông minh](/help/interactive).

## Mẹo

- Mỗi chủ đề một chat. Chat dài và lẫn nhiều thứ làm model chậm, tốn token và dễ nhầm.
- Nói rõ vai trò, định dạng và độ dài mong muốn ở ngay tin đầu. Muốn luôn như vậy thì dùng [Cá nhân hóa](/help/personalization) hoặc Instructions của project.
- Không hài lòng với câu trả lời? Sửa câu hỏi cho cụ thể hơn thay vì nhắn thêm nhiều lượt sửa.
`,
    en: `This part covers what you use every day around the message box.

![The message box](help:composer)

## Sending and attaching

- **Enter** sends, **Shift + Enter** starts a new line.
- The **paperclip** button (or dropping files on the chat box) attaches. Images and documents are accepted (PDF, Word, Excel, PowerPoint, txt, md, csv), up to 20 MB each.
- Only models that can see (vision) read images. For a model without vision the app tells you when you send.
- Code or whole folders belong in a **project**, not attachments, see [Projects](/help/projects).
- Sending files to a **cloud** model asks first, since the files leave your computer.

## Thinking

The **Thinking** button sets how much the model thinks before answering: **Off / Low / Medium / High**, or **Default** (the model's own setting). It only shows for models that support thinking.

- Simple questions (translation, spell check, short summaries): Off or Low, faster and cheaper.
- Maths, hard coding, multi-step reasoning: Medium or High.
- Thinking counts as tokens, so High always costs more.

## Tools and Profile

- **Tools on/off:** lets the model use MCP servers and skills. Every command or MCP call shows a card asking **Allow / Always allow / Deny**. See [MCP](/help/mcp) and [Skills](/help/skills). The model must support tool calling.
- **Profile on/off:** whether your name and bio go with the message. For cloud models they are only sent when you allow it in Settings → Privacy, see [Privacy](/help/privacy).

## Type / for commands and skills

Type \`/\` anywhere in a message (at the start or after a space) and suggestions appear. **Tab** or **Enter** picks one.

![The command and skill list after typing /](help:slash)

- **/compact** summarises the chat to free up context, see [Tokens and context](/help/context). You can add a request after it, e.g. \`/compact keep the code decisions\`.
- **/skill-name** runs a skill you installed, see [Skills](/help/skills).
- **/helper** (only in a project chat whose project has helpers) hands a task to a helper yourself, see [Helpers](/help/helpers).

## Editing, branches and regenerating

- **Editing** one of your messages does not overwrite it: it starts a new **branch**. The **‹ ›** arrows under a message switch between branches, so you can try another question without losing the old answer.
- **Regenerate** makes the model answer that question again, also as a new branch.
- **Stop** ends the running answer; what was written is kept. Stopping in the middle of a helper's work stops the helper too.

## Quick search

Click **Search** in the sidebar or press **Ctrl + K** anywhere:

![The search box](help:search)

- Nothing typed yet: **Recents** (latest chats) and **Actions** (New chat, New project, New notebook).
- While typing: searches chat titles **and message text**, project names, notebook names and pages (Projects, Notebooks, Models, MCP, Skills, Settings, Help). A chat in a project or notebook shows its name.
- The **All / Chats / Projects / Notebooks / Pages** tabs filter by kind. **Tab** changes tab, **↑ ↓** moves, **Enter** opens, **Esc** closes.

## The right panel

The button at the top right shows or hides it. It tells you how many tokens the chat used, which skills, tools and files were involved. Details in [Tokens and context](/help/context).

## Answers with files and interfaces

- Ask the AI for a Word, Excel, PowerPoint or PDF file and it appears right under the answer to download, see [AI-made files](/help/files).
- The AI can answer with charts, calculators, checklists or quizzes you can click in the chat, see [Interactive answers](/help/interactive).

## Tips

- One topic per chat. Long chats about many things are slower, cost more and confuse the model.
- State the role, format and length you want in the first message. To make that permanent use [Personalization](/help/personalization) or a project's Instructions.
- Not happy with an answer? Edit the question to be more specific instead of sending many correction turns.
`,
  },

  context: {
    vi: `Mỗi lần bạn gửi tin, model nhận lại **toàn bộ** cuộc trò chuyện (cộng hướng dẫn hệ thống, file, công cụ). Chat càng dài thì mỗi tin càng tốn token, càng chậm, và cuối cùng chạm giới hạn của model. Panel **Context** giúp bạn nhìn thấy điều đó.

![Panel Context](help:context)

## Đọc ô Context

- Dòng đầu: phần trăm đã dùng và **đã dùng / giới hạn** (ví dụ \`2k / 1M\`).
- Thanh màu và danh sách bên dưới chia ra từng phần: **Messages**, **Summary (/compact)**, **System prompt**, **Project files**, **MCP tools**, **Skills**, **Attachments**, **Images**, rồi **Last reply** (câu trả lời gần nhất) và **Free** (còn trống).
- Dòng chú thích nhỏ: *Total from the provider; the breakdown is estimated.* Tổng số do provider báo, còn cách chia ra là ước lượng.

Panel còn có **Skills used**, **Tools used** và một mục cuối: **Files sent** ở chat thường, hoặc **Helper context** ở chat của project (chat project không đính kèm file). **Helper context** cho biết mỗi helper đã làm bao nhiêu việc và tốn bao nhiêu token; số này **không** nằm trong thanh Context ở trên.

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
- Bản tóm tắt hiện thành dải *Conversation compacted*, bấm vào để đọc. Các tin phía trên bị làm mờ nhưng vẫn xem lại được.
- Muốn lấy lại toàn bộ lịch sử: sửa một tin nhắn nằm trước điểm gộp để rẽ nhánh.

## Cách tiết kiệm token

1. **Mỗi chủ đề một chat.** Đây là cách hiệu quả nhất.
2. **Việc dễ dùng model nhỏ hoặc local** (dịch, tóm tắt ngắn); để model mạnh cho việc khó. Gắn sao ⭐ các model bạn tin dùng, Auto sẽ ưu tiên chúng.
3. **Thinking thấp** cho câu hỏi đơn giản, xem [Chat hiệu quả](/help/chat).
4. **Tài liệu dùng nhiều lần** đưa vào [project](/help/projects) thay vì đính kèm lại mỗi chat.
5. **Tắt Tools** khi không cần: danh sách công cụ MCP và skill cũng chiếm context (dòng *MCP tools* và *Skills*).
6. **Đừng dán cả file lớn** khi chỉ cần vài đoạn.
7. Với project nhiều file: để model tự tìm file bằng công cụ thay vì gửi nguyên văn, xem [Projects](/help/projects).
`,
    en: `Every time you send a message, the model receives the **whole** conversation again (plus system instructions, files and tools). The longer a chat gets, the more tokens each message costs, the slower it is, and in the end it hits the model's limit. The **Context** panel makes this visible.

![The Context panel](help:context)

## Reading the Context panel

- Top line: the percentage used and **used / limit** (for example \`2k / 1M\`).
- The coloured bar and the list below split it into parts: **Messages**, **Summary (/compact)**, **System prompt**, **Project files**, **MCP tools**, **Skills**, **Attachments**, **Images**, then **Last reply** and **Free**.
- The small note: *Total from the provider; the breakdown is estimated.* The total comes from the provider, the split is an estimate.

The panel also lists **Skills used**, **Tools used** and a last section: **Files sent** in a normal chat, or **Helper context** in a project chat (project chats take no attachments). **Helper context** shows how many tasks each helper did and how many tokens it spent; those are **not** part of the Context bar above.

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
- The summary appears as a *Conversation compacted* strip you can click to read. Messages above it are dimmed but still viewable.
- To get the full history back: edit a message from before the compaction point to branch off.

## Ways to save tokens

1. **One topic per chat.** The most effective habit.
2. **Easy jobs on small or local models** (translation, short summaries); keep strong models for hard work. Star ⭐ the models you trust and Auto prefers them.
3. **Low Thinking** for simple questions, see [Chatting well](/help/chat).
4. **Documents you reuse** go in a [project](/help/projects) instead of being attached to every chat.
5. **Turn Tools off** when you don't need them: the MCP and skill lists also take context (the *MCP tools* and *Skills* rows).
6. **Don't paste a whole large file** when a few paragraphs will do.
7. For projects with many files: let the model search them with tools instead of sending everything, see [Projects](/help/projects).
`,
  },

  projects: {
    vi: `Dùng **project** khi bạn làm một việc dài với cùng tài liệu và cùng cách làm (luận văn, một codebase, một môn học). Project gom ba thứ: hướng dẫn chung, file nguồn, và các chat liên quan.

![Trang project](help:project)

Tạo project bằng nút thư mục có dấu + ở mục **Projects** trên thanh bên. Danh sách tất cả project ở **Projects** (bấm chữ để mở).

## Instructions

Bấm **Edit** ở khung **Instructions** để dặn AI cách làm việc trong **mọi chat của project**: vai trò, giọng văn, ngôn ngữ trả lời, điều cần tránh, cách trích nguồn.

> Ví dụ: "Bạn là cố vấn luận văn của tôi. Trả lời bằng tiếng Việt học thuật, nêu tên file nguồn khi dùng, và nói rõ nếu nguồn không có thông tin."

## Sources (file nguồn)

![Cột bên phải của trang project](help:project-side)

Bấm **Add** ở **Sources** để thêm file hoặc cả **folder**, hoặc kéo thả vào trang.

- Nhận PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text, Markdown, CSV, code, LaTeX và ảnh. Không đọc chữ trong bản scan (PDF scan đọc được trong [Notebooks](/help/notebooks)); không hỗ trợ .doc/.xls/.ppt đời cũ.
- Tối đa 1000 file, 200 MB mỗi project. Folder giữ nguyên cấu trúc và hiện dạng cây. Tự bỏ qua \`node_modules\`, \`.git\`, \`dist\`, \`build\`, \`.venv\`…
- Rê chuột vào file hoặc folder để đổi tên (gõ đường dẫn có folder để chuyển file vào folder). **New folder** tạo folder, kể cả folder rỗng.
- Dòng chú thích dưới danh sách cho biết tổng số file và số token (ví dụ *3 files · ~85 tokens of text*).

### Model đọc file nguồn như thế nào

- Nếu toàn bộ nguồn vừa trong **một nửa context** của model (tối đa khoảng 100k token), chúng được **gửi nguyên văn** kèm mỗi tin.
- Nếu nhiều hơn, model chỉ thấy danh sách file và **tự tìm, tự mở** bằng công cụ (\`project_search\`, \`project_read\`, \`project_list\`). Cần model hỗ trợ tool calling; công cụ này luôn bật trong chat của project, không cần nút Tools.
- Ảnh: tối đa 10 ảnh và model có vision thì gửi kèm; nhiều hơn thì model tự mở từng ảnh khi cần.

## Created by AI (file do AI tạo)

Trong chat của project, AI có thể **lưu file mới**: script, báo cáo Markdown, CSV, và cả Word, Excel, PowerPoint, PDF (xem [AI tạo file](/help/files)). Word, Excel, PDF xem trước được nội dung; PowerPoint xem được ảnh từng slide.

- AI **chỉ tạo mới**, không bao giờ sửa hay xóa file của bạn. Trùng tên thì file mới thành \`a (2).py\`.
- Nhờ sửa một file thì AI tạo **bản sao đã sửa** cạnh bản gốc và nói đã đổi gì. Thấy ổn thì bạn tự xóa bản cũ.
- Bấm vào file để **xem** (code có tô màu), **tải về**, hoặc **Use as a source** để biến nó thành file nguồn.
- Tải một script do AI viết (.bat, .ps1, .sh, .py, .js, .html…) sẽ hỏi lại. **Hãy đọc code trước khi chạy**: tài liệu nguồn có thể chứa chỉ dẫn độc hại nhắm vào AI.

## Chat trong project

- Ô nhập ở đầu trang project mở chat mới ngay trong project. Chat có địa chỉ riêng dạng \`/projects/…/chat/…\`.
- Chat trong project **không đính kèm file**: kéo file vào ô chat thì file được thêm vào Sources.
- Chat thường có thể chuyển vào project (menu **…** → **Move to project**), nhưng **không chuyển ngược ra** hay sang project khác.
- **Xóa project thì xóa luôn các chat bên trong.**

## Local only cho project

Công tắc **Local only** ở đầu cột phải: khi bật, chat của project chỉ dùng được model local. Dùng khi nguồn là tài liệu riêng tư. Xem [Riêng tư](/help/privacy).

## Mẹo

- Một project cho một đề tài; chat mới cho mỗi câu hỏi lớn.
- Đặt tên file nguồn rõ ràng (\`chuong-2-solar.md\` tốt hơn \`final2.md\`) vì AI chọn file theo tên.
- Việc nặng đọc tài liệu: dùng [Helpers](/help/helpers) để model rẻ đọc thay.
`,
    en: `Use a **project** for long work on the same documents and the same way of working (a thesis, a codebase, a course). A project gathers three things: shared instructions, source files and the related chats.

![A project page](help:project)

Make one with the folder button with a + in the **Projects** section of the sidebar. All projects are listed under **Projects** (click the word).

## Instructions

Click **Edit** on the **Instructions** card to tell the AI how to work in **every chat of the project**: role, tone, answer language, what to avoid, how to cite.

> Example: "You are my thesis advisor. Answer in clear academic English, name the source file when you use one, and say so when the sources do not cover a question."

## Sources

![The right column of a project page](help:project-side)

Click **Add** under **Sources** to add files or whole **folders**, or drag and drop onto the page.

- Accepted: PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text, Markdown, CSV, code, LaTeX and images. Text inside scans is not read (scanned PDFs can be read in [Notebooks](/help/notebooks)); old .doc/.xls/.ppt are not supported.
- Up to 1000 files and 200 MB per project. Folders keep their structure and show as a tree. \`node_modules\`, \`.git\`, \`dist\`, \`build\`, \`.venv\`… are skipped.
- Hover a file or folder to rename it (type a path with a folder to move a file into it). **New folder** makes a folder, even an empty one.
- The note under the list shows the file count and tokens (e.g. *3 files · ~85 tokens of text*).

### How the model reads the sources

- If all sources fit in **half of the model's context** (up to about 100k tokens), they are **sent whole** with each message.
- If there is more, the model only sees the file list and **searches and opens files itself** with tools (\`project_search\`, \`project_read\`, \`project_list\`). This needs a model with tool calling; these tools are always on in project chats, no Tools button needed.
- Images: up to 10 are sent along when the model has vision; with more, the model opens them one by one when needed.

## Created by AI

In a project chat the AI can **save new files**: scripts, Markdown reports, CSV, and Word, Excel, PowerPoint and PDF too (see [AI-made files](/help/files)). Word, Excel and PDF preview their content; PowerPoint previews each slide.

- The AI **only creates new files** and never changes or deletes yours. On a name clash the new one becomes \`a (2).py\`.
- Asked to change a file, it writes an **edited copy** next to the original and says what changed. If you like it, delete the old one yourself.
- Click a file to **view** it (code is highlighted), **download** it, or **Use as a source** to turn it into a source file.
- Downloading a script the AI wrote (.bat, .ps1, .sh, .py, .js, .html…) asks first. **Read the code before running it**: source documents can hide instructions aimed at the AI.

## Chats in a project

- The box at the top of the project page starts a new chat inside it. These chats have their own address like \`/projects/…/chat/…\`.
- Chats in a project **take no attachments**: files dropped on the chat box are added to Sources.
- A normal chat can be moved in (menu **…** → **Move to project**), but it **cannot be moved out** or to another project.
- **Deleting a project deletes its chats too.**

## Local only for a project

The **Local only** switch at the top of the right column: when on, the project's chats can only use local models. Use it when the sources are private. See [Privacy](/help/privacy).

## Tips

- One project per topic; a new chat for each big question.
- Name source files clearly (\`chapter-2-solar.md\` beats \`final2.md\`), since the AI picks files by name.
- Heavy document reading: use [Helpers](/help/helpers) so a cheap model reads for you.
`,
  },

  notebooks: {
    vi: `**Notebook** là nơi học và nghiên cứu từ tài liệu của bạn, giống NotebookLM. Bạn thêm nguồn, hỏi đáp có trích dẫn, và để **Studio** làm thẻ ghi nhớ, quiz, báo cáo, slide… từ chính các nguồn đó. Notebook tách riêng khỏi project.

Tạo notebook ở mục **Notebooks** trên thanh bên (nút có dấu +). Trang **Notebooks** liệt kê mọi notebook dạng thẻ: menu **⋮** trên thẻ để đổi tên hoặc xóa, bấm icon để chọn emoji.

## Màn hình của notebook

Mở một notebook thì thanh bên của app được thay bằng ba cột:

- **Trái, Sources:** nguồn và ghi chú. Khi đang ở trong một chat, bên dưới có thêm Context, Skills used và Tools used của chat đó.
- **Giữa:** chat của notebook.
- **Phải, Studio:** hoặc trình soạn ghi chú khi bạn mở một ghi chú.

Kéo mép cột để đổi độ rộng (bấm đúp để về mặc định). Nút ở thanh trên ẩn hoặc hiện từng cột. Logo Trev AI ở góc trái đưa bạn về chat thường.

## Sources (nguồn)

- **Add sources** thêm PDF, Word, PowerPoint, Excel, text, Markdown…; kéo thả vào cột hoặc vào ô chat cũng được. Tối đa 300 nguồn. Chat notebook không nhận file đính kèm: thả file vào ô chat là thêm nguồn.
- **Tick** nguồn nào thì chat và Studio đọc nguồn đó. **Select all sources** chọn hoặc bỏ tất cả. Con số bên phải là số token của nguồn; rê chuột vào thì hiện nút xóa.
- **PDF scan** (không bôi đen được chữ) được đọc bằng OCR ngay trên máy, không tốn token. Dòng nguồn hiện *Reading scan 12/300* trong lúc đọc, khoảng 5 giây một trang dày. Tắt app giữa chừng thì lần sau đọc tiếp từ trang dở. Tam giác vàng nghĩa là có trang đọc kém: kiểm lại trước khi trích. PDF tối đa 300 MB.
- **Create note** viết ghi chú bằng Markdown, tự lưu khi bạn gõ. Ghi chú cũng là một nguồn: tick thì chat đọc được.
- Xóa nguồn không xóa tệp mà project, chat hay notebook khác còn dùng.

## Hỏi đáp có trích dẫn

- Mỗi câu hỏi chỉ gửi **các đoạn khớp với câu hỏi** từ nguồn đã tick, nên tốn ít token hơn nhiều so với gửi nguyên văn. Khi cần, AI tự tìm thêm bằng \`source_search\` và đọc bằng \`source_read\` (cần model có tool calling).
- AI ghi **[n]** sau mỗi ý lấy từ nguồn. Bấm **[n]** để xem đoạn trích, tên nguồn và số trang; PDF mở đúng trang. Số không khớp đoạn nào bị đánh dấu là chưa kiểm chứng.

## Tóm tắt sẵn và Overview

Câu hỏi bao quát cả cuốn ("tác giả muốn nói gì?") khó trả lời từ vài đoạn trích. Với nguồn lớn:

1. Chọn model ở thanh trên (không dùng được **Auto**), rồi bấm **Prepare summaries** dưới danh sách nguồn. App tóm tắt từng phần của nguồn **một lần** rồi lưu lại; dòng nguồn hiện *Summarizing 3/12*.
2. Bật **Overview on** dưới ô chat: AI trả lời từ các bản tóm tắt thay vì từ đoạn khớp. Tắt đi khi hỏi chi tiết.
3. Nút sách cạnh nguồn mở bản tóm tắt để đọc. Sửa nguồn thì bản tóm tắt bị đánh dấu là cũ.

Studio cũng dùng các bản tóm tắt này cho nguồn lớn.

## Studio

Studio làm tài liệu học từ các nguồn đã tick, bằng model đang chọn ở thanh trên:

| Loại | Kết quả |
|---|---|
| **Key points** | Thẻ ý chính, 3 ý quan trọng nhất được làm nổi; tick ý đã nhớ, **Review one by one** để ôn từng ý, nút hỏi thêm trong chat |
| **Flashcards** | Thẻ lật, đánh dấu biết hoặc chưa, tính điểm; sửa, thêm, xóa, xáo thẻ |
| **Quiz** | Từng câu một, có gợi ý, giải thích vì sao đúng hay sai, nút **Explain** để hỏi tiếp trong chat |
| **Summary** | Đọc từng phần: bên trái là số phút đọc và danh sách các phần, bên phải là phần đang mở với **Previous / Next**; hai bên cuộn riêng |
| **Study guide** | Học từng phần, hai bên cuộn riêng: bên trái là các phần kèm tiến độ, **Got it** đánh dấu đã học và sang phần tiếp, **Quiz me in the chat** nhờ AI ra câu hỏi kiểm tra |
| **FAQ** | Câu hỏi bấm để mở, ô tìm trong câu hỏi và câu trả lời, **Expand all**, **Ask more** để hỏi tiếp |
| **Mind map** | Sơ đồ mở hoặc gập từng nhánh; kéo để di chuyển, **Ctrl + cuộn chuột** hoặc nút − / + để zoom, nút vừa khung; tải SVG/PNG; bấm dấu **?** cạnh một ý để hỏi về nó |
| **Slides** | Bộ slide xem trước từng trang, tải .pptx (xem [AI tạo file](/help/files)) |
| **Infographic** | Poster số liệu và ý chính, tải SVG/PNG |
| **Data table** | Bảng theo các cột bạn mô tả: tìm, bấm tiêu đề để sắp xếp, xem dạng **Table / Cards / Chart** (Chart khi có cột số), bấm một dòng để xem đoạn trích |

Bấm một loại để mở hộp tùy chọn: số lượng (**Fewer / Standard / More**), độ khó (cho thẻ và quiz), ngôn ngữ, nguồn dùng, và ô **Focus** để nói rõ bạn muốn gì (ví dụ "chỉ chương về bộ nhớ"). Kết quả chạy nền, rời trang vẫn chạy tiếp.

Không cần bấm Studio cũng được: cứ nhờ trong chat của notebook, ví dụ "tạo 20 flashcard khó về chương 2" hay "làm slide tóm tắt bằng tiếng Việt". AI gửi yêu cầu sang Studio (công cụ \`studio_create\`) với loại, chủ đề, số lượng, độ khó và ngôn ngữ bạn nói, rồi kết quả hiện ở cột Studio như khi bấm nút. Studio dùng chính model đang trả lời, và token được tính vào chat đó.

- Mỗi thẻ, câu hỏi hay dòng báo cáo kèm **đoạn trích** mà app kiểm lại trong nguồn. Không tìm thấy thì có cảnh báo vàng: AI có thể đã sai.
- Menu **⋮** của mỗi kết quả: **Rename**, **Prompt and sources** (xem lời nhắc và nguồn đã dùng), **Delete**.
- Xuất file không tốn token: báo cáo ra Word hoặc PDF, bảng ra Excel, Word, PDF hoặc CSV, thẻ ghi nhớ ra Excel hoặc CSV.
- Token Studio dùng được tính vào chat đang mở; trang notebook liệt kê token Studio theo từng chat.
- Ý đã nhớ ở Key points và phần đã học ở Study guide được nhớ trong trình duyệt này, mở lại vẫn còn.
- Khi bật **Interactive answers**, Summary, Study guide và FAQ có thể kèm biểu đồ, thẻ số liệu… ngay trong từng phần, xem [Giao diện thông minh](/help/interactive).

## Mẹo

- Một notebook cho một môn hay một đề tài. Đặt tên nguồn rõ ràng vì trích dẫn ghi theo tên.
- Hỏi chi tiết thì để Overview tắt; hỏi tổng quan cả cuốn thì chuẩn bị tóm tắt rồi bật Overview.
- Luôn bấm **[n]** để kiểm câu quan trọng trước khi dùng.
`,
    en: `A **notebook** is where you study and research from your own documents, like NotebookLM. You add sources, ask questions with citations, and let **Studio** make flashcards, quizzes, reports, slides… from those same sources. Notebooks are separate from projects.

Make one in the **Notebooks** section of the sidebar (the button with a +). The **Notebooks** page shows them all as cards: the **⋮** menu on a card renames or deletes it, and clicking the icon picks an emoji.

## The notebook screen

Opening a notebook replaces the app sidebar with three columns:

- **Left, Sources:** sources and notes. Inside a chat, the chat's Context, Skills used and Tools used appear below.
- **Middle:** the notebook's chat.
- **Right, Studio:** or the note editor when you open a note.

Drag a column edge to resize it (double-click to reset). Buttons in the top bar show or hide each column. The Trev AI logo at the top left takes you back to ordinary chats.

## Sources

- **Add sources** adds PDF, Word, PowerPoint, Excel, text, Markdown…; dropping files on the column or the chat box works too. Up to 300 sources. Notebook chats take no attachments: a file dropped on the chat box becomes a source.
- **Tick** the sources the chat and Studio should read. **Select all sources** ticks or clears them all. The number on the right is the source's tokens; hover to show the delete button.
- **Scanned PDFs** (text you cannot select) are read with OCR on this computer, at no token cost. The row shows *Reading scan 12/300* meanwhile, about 5 seconds per dense page. Close the app halfway and it carries on from that page next time. A yellow triangle means some pages read poorly: check them before quoting. PDFs up to 300 MB.
- **Create note** writes a Markdown note, saved as you type. A note is a source too: tick it and the chat reads it.
- Removing a source never deletes a file that a project, chat or other notebook still uses.

## Questions with citations

- Each question sends **only the passages that match it** from the ticked sources, which costs far fewer tokens than sending them whole. When needed the AI searches further with \`source_search\` and reads with \`source_read\` (this needs a model with tool calling).
- The AI writes **[n]** after each point taken from a source. Click **[n]** to see the passage, the source and the page; a PDF opens at that page. A number that matches no passage is flagged as unverified.

## Prepared summaries and Overview

Questions about a whole book ("what is the author's main argument?") are hard to answer from a few passages. For large sources:

1. Pick a model in the top bar (**Auto** cannot be used), then click **Prepare summaries** under the source list. The app summarises each part of the source **once** and keeps it; the row shows *Summarizing 3/12*.
2. Turn **Overview on** under the chat box: the AI answers from the summaries instead of matching passages. Turn it off for detailed questions.
3. The book button next to a source opens its summaries to read. Editing the source marks them out of date.

Studio uses these summaries for large sources too.

## Studio

Studio makes study material from the ticked sources, with the model chosen in the top bar:

| Kind | What you get |
|---|---|
| **Key points** | Cards of the main points, the three most important stand out; tick what you remember, **Review one by one** to go through them, a button to ask more in the chat |
| **Flashcards** | Cards to flip, mark known or not, a score; edit, add, delete, shuffle |
| **Quiz** | One question at a time, hints, why each option is right or wrong, an **Explain** button to ask more in the chat |
| **Summary** | Read it part by part: minutes to read and the parts on the left, the open part on the right with **Previous / Next**; each side scrolls on its own |
| **Study guide** | Learn it part by part, each side scrolling on its own: the parts on the left with your progress, **Got it** marks one learned and moves on, **Quiz me in the chat** has the AI ask you questions |
| **FAQ** | Questions that open on a click, a search over questions and answers, **Expand all**, **Ask more** to follow up |
| **Mind map** | Branches that open and close; drag to move, **Ctrl + wheel** or the − / + buttons to zoom, Fit; SVG/PNG download; click **?** by a point to ask about it |
| **Slides** | A deck previewed slide by slide, .pptx download (see [AI-made files](/help/files)) |
| **Infographic** | A poster of numbers and key ideas, SVG/PNG download |
| **Data table** | A table with the columns you describe: search, click a header to sort, view as **Table / Cards / Chart** (Chart when a column holds numbers), click a row to see its quote |

Clicking a kind opens its options: how many (**Fewer / Standard / More**), difficulty (cards and quizzes), language, which sources, and a **Focus** box to say what you want (e.g. "only the chapter on memory"). It runs in the background, so you can leave the page.

You don't have to click Studio: just ask in the notebook's chat, e.g. "make 20 hard flashcards on chapter 2" or "make summary slides in Vietnamese". The AI sends the request to Studio (the \`studio_create\` tool) with the kind, topic, number, difficulty and language you said, and the result appears in the Studio column as if you had clicked. Studio uses the model that is answering, and the tokens count towards that chat.

- Every card, question or report line carries a **quote** the app checks against the source. When it is not found there is a yellow warning: the AI may be wrong.
- The **⋮** menu of each result: **Rename**, **Prompt and sources** (the prompt and sources used), **Delete**.
- Exports cost no tokens: reports to Word or PDF, tables to Excel, Word, PDF or CSV, flashcards to Excel or CSV.
- Studio's tokens count towards the open chat; the notebook page lists Studio tokens by chat.
- What you tick as remembered in Key points and learned in a Study guide is kept in this browser, so it is still there next time.
- With **Interactive answers** on, Summary, Study guide and FAQ can hold charts, stat cards… inside their parts, see [Interactive answers](/help/interactive).

## Tips

- One notebook per course or topic. Name sources clearly, since citations show the name.
- Keep Overview off for detailed questions; for whole-book questions prepare summaries and turn it on.
- Click **[n]** to check anything important before you use it.
`,
  },

  files: {
    vi: `AI tạo được file **Word (.docx)**, **Excel (.xlsx)**, **PowerPoint (.pptx)**, **PDF** và file chữ hay code, trong cả chat thường, chat project và chat notebook. Cứ nhờ như bình thường: "làm file Word báo cáo về…", "xuất bảng này ra Excel", "soạn 8 slide giới thiệu…".

AI không chạy code để tạo file. Nó chỉ viết nội dung bằng Markdown, app tự dựng file, nên chữ Việt luôn đúng dấu và máy không cần cài Office.

## File nằm ở đâu

- **Chat thường và chat notebook:** file hiện ngay dưới câu trả lời, bấm để tải về. File bị xóa cùng chat. File tạo trong notebook có thêm mục **Sources** cuối file, liệt kê các trích dẫn [n].
- **Chat project:** file được lưu vào mục **Created by AI** của project. Bấm vào để xem trước (Word, Excel, PDF hiện nội dung; PowerPoint hiện ảnh từng slide), tải về, hoặc **Use as a source**. Xem [Projects](/help/projects).

## Mỗi loại trông thế nào

- **Word:** kiểu văn bản trang trọng: Times New Roman 12pt, chữ đen, căn đều hai bên, tiêu đề và đề mục in đậm cỡ lớn hơn, bảng kẻ đơn giản với hàng tiêu đề in đậm, khổ A4.
- **PDF:** cùng nội dung như Word, font Noto Sans có dấu.
- **Excel:** mỗi sheet là một bảng. Số, phần trăm và ngày được lưu đúng kiểu; ô bắt đầu bằng \`=\` là công thức. Số điện thoại hay mã có số 0 ở đầu giữ nguyên dạng chữ.
- **PowerPoint:** app chọn bố cục cho từng slide theo nội dung: bìa, chuyển chương, thẻ (2 đến 4 ý ngắn), danh sách, các bước, trích dẫn, con số lớn, hai cột, bảng. Có 4 theme (**ocean**, **forest**, **sunset**, **midnight**), icon cho từng slide và ghi chú người nói.

## Quy ước slide

App giữ slide dễ đọc theo các quy ước trình bày quen thuộc:

- Tiêu đề tối thiểu 28pt, nội dung khoảng 24pt (danh sách không dưới 20pt), cả bộ dùng một font.
- Mỗi slide một ý, khoảng 6 dòng là nhiều nhất; danh sách dài tự chia thành "(1/2)", "(2/2)".
- Màu chữ đủ tương phản (chuẩn WCAG AA) ở mọi theme.
- Slide đầu nêu mục tiêu hoặc vấn đề, slide cuối là kết luận; chi tiết để trong ghi chú người nói.

Muốn khác thì nói thẳng với AI: "dùng theme midnight", "thêm một slide so sánh hai cột", "bớt chữ đi".

## Studio xuất file

Trong notebook, kết quả Studio có nút tải: báo cáo ra Word hoặc PDF, bảng ra Excel, Word hoặc PDF, thẻ ghi nhớ ra Excel, slide ra .pptx. Xuất file không tốn token. Xem [Notebooks](/help/notebooks).

## Giới hạn

- AI chỉ tạo file mới. Nhờ sửa thì AI viết một bản mới (trong project là bản sao nằm cạnh bản gốc).
- Chưa chèn được ảnh, biểu đồ hay công thức toán; công thức được ghi thành chữ.
- Trong PDF, một dòng bảng dài hơn cả trang thì không được chia sang trang sau.
- Tối đa 500.000 ký tự mỗi file, 50.000 ô Excel, 60 slide.
- File AI tạo không bao giờ tự chạy. Với script (.bat, .ps1, .py…), hãy đọc code trước khi chạy.
`,
    en: `The AI can make **Word (.docx)**, **Excel (.xlsx)**, **PowerPoint (.pptx)**, **PDF** and text or code files, in ordinary, project and notebook chats alike. Just ask: "make a Word report on…", "export this table to Excel", "write 8 slides introducing…".

The AI runs no code to make files. It only writes the content in Markdown and the app builds the file, so accents always come out right and you don't need Office installed.

## Where files go

- **Ordinary and notebook chats:** the file appears right under the answer; click it to download. It is deleted with the chat. A file made in a notebook gets a **Sources** section at the end listing its [n] citations.
- **Project chats:** the file is saved under the project's **Created by AI**. Click it to preview (Word, Excel and PDF show their content; PowerPoint shows each slide), download, or **Use as a source**. See [Projects](/help/projects).

## What each kind looks like

- **Word:** a formal document: Times New Roman 12pt, black text, justified, bold headings in larger sizes, plain tables with a bold header row, A4.
- **PDF:** the same content as Word, in Noto Sans.
- **Excel:** each sheet is one table. Numbers, percentages and dates are stored as such; a cell starting with \`=\` is a formula. Phone numbers and codes with a leading 0 stay text.
- **PowerPoint:** the app picks each slide's layout from its content: cover, section, cards (2 to 4 short points), list, steps, quote, big numbers, two columns, table. There are 4 themes (**ocean**, **forest**, **sunset**, **midnight**), an icon per slide and speaker notes.

## Slide conventions

The app keeps slides readable by common presentation rules:

- Titles at least 28pt, body around 24pt (lists never below 20pt), one font for the whole deck.
- One idea per slide, about 6 lines at most; long lists split into "(1/2)", "(2/2)".
- Text colours with enough contrast (WCAG AA) in every theme.
- The first slide states the goal or problem, the last one concludes; details go in the speaker notes.

Want something else? Tell the AI: "use the midnight theme", "add a two-column comparison slide", "less text".

## Studio exports

In a notebook, Studio results have download buttons: reports to Word or PDF, tables to Excel, Word or PDF, flashcards to Excel, slides to .pptx. Exports cost no tokens. See [Notebooks](/help/notebooks).

## Limits

- The AI only creates new files. Asked for changes, it writes a new version (in a project, a copy next to the original).
- No pictures, charts or maths formulas yet; formulas are written as text.
- In a PDF, a table row taller than a page is not split across pages.
- Up to 500,000 characters per file, 50,000 Excel cells, 60 slides.
- Files the AI makes never run by themselves. For scripts (.bat, .ps1, .py…), read the code before running it.
`,
  },

  interactive: {
    vi: `Với **giao diện thông minh** (Interactive answers), AI có thể trả lời bằng giao diện bấm được ngay trong chat thay vì chỉ có chữ: biểu đồ, máy tính, checklist, quiz… Có trong cả chat thường, chat project và chat notebook. Trong chat notebook và project, AI được nhắc vẽ giao diện khi tài liệu có số liệu, các bước, mốc thời gian hay thứ cần so sánh.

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

## Nút trong giao diện

Các nút như "Tạo bộ flashcard", nút gửi của form hay **Explain** trong quiz **không tự gửi gì**. Chúng chỉ đưa câu hỏi vào ô chat để bạn xem, sửa, rồi tự bấm gửi.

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
    en: `With **Interactive answers**, the AI can answer with an interface you can click right in the chat instead of only text: charts, calculators, checklists, quizzes… It works in ordinary, project and notebook chats. In notebook and project chats the AI is nudged to draw one when the documents hold numbers, steps, dates or things to compare.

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

## Buttons in an interface

Buttons like "Make flashcards", a form's button or **Explain** in a quiz **send nothing by themselves**. They only put a prompt in the chat box for you to read, edit and send.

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

  helpers: {
    vi: `**Helper** là một model cố định mà AI chính của project có thể **giao việc** cho. Ví dụ AI chính là model mạnh (đắt), còn helper là model rẻ hoặc chạy trên máy bạn để đọc và tóm tắt tài liệu dài. Mỗi project có tối đa **5 helper**.

![Cột bên phải của project, mục Helpers](help:project-side)

## Thêm một helper

Ở trang project, mục **Helpers** → **Add**. Bấm vào một helper có sẵn để sửa.

![Hộp thoại helper](help:helper-dialog)

- **Name:** tên ngắn, chỉ gồm chữ thường không dấu, số, \`-\` và \`_\` (ví dụ \`reader\`). Bạn và AI gọi helper bằng tên này.
- **Provider** và **Model:** model sẽ làm việc. Chọn giống ô chọn model ở trang chủ.
- **When to use it:** *quan trọng nhất*. Một câu cho AI chính biết khi nào nên dùng helper này, ví dụ "đọc và tóm tắt tài liệu dài".
- **Instructions for the helper** (tùy chọn): dặn riêng cho helper, ví dụ "tóm tắt trung thực, giữ nguyên số liệu".
- **Thinking** (với model biết suy nghĩ): mức suy nghĩ riêng cho helper. Để Default thì theo cài đặt của model.
- **Test:** gửi thử để chắc model chạy được. **Delete:** xóa helper.

## Dùng helper trong chat

Trong chat của project có hai cách:

- **Để AI tự quyết:** cứ giao việc, AI chính chọn helper theo ô **When to use it**. Hoặc nói thẳng: *"Nhờ reader đọc chương 1–3 rồi tóm tắt"*. AI có thể không gọi helper.
- **Tự tay gọi bằng /helper:** gõ \`/helper\`, chọn tên helper trong danh sách hiện ra, rồi viết việc cần làm: \`/helper reader Tóm tắt chương 2 thành ba ý\`. Helper **chắc chắn chạy** với đúng việc bạn viết, không phụ thuộc AI chính có muốn gọi hay không. Kết quả của helper được đưa cho AI chính, AI chính viết câu trả lời cuối.

Về \`/helper\`:

- Chỉ có trong chat của **project có helper dùng được**. Chat thường không có lệnh này: gõ \`/helper\` ở đó chỉ là chữ thường và AI không biết helper là gì.
- Helper **không thấy cuộc trò chuyện**, nên hãy viết việc cho đầy đủ: tên file, câu hỏi, dạng câu trả lời mong muốn. Muốn AI chính chuyển nguyên văn kết quả thì ghi vào việc, ví dụ "…trả lời đúng nguyên văn của helper".
- Gõ sai tên helper, thiếu việc, hoặc project chưa có helper thì app báo lỗi kèm danh sách tên đúng và **không gửi gì đi**.
- **Nhiều helper, hoặc một helper nhiều lần:** viết ngay sau \`/helper\`: \`reader,writer\` (hai helper), \`reader*3\` (reader nhận 3 việc), \`reader*2,writer\`, hoặc \`all\` (mỗi helper một việc; \`all*2\` là mỗi helper hai việc). Bạn chọn helper và viết yêu cầu chung, ví dụ \`/helper reader,writer reader tóm tắt chương 1, writer làm quiz chương 1\`. **AI chính tự chia yêu cầu và viết việc riêng cho từng helper**, chỉ giao cho đúng các helper bạn chọn. Tối đa 20 việc, chạy tối đa 4 việc cùng lúc, số còn lại xếp hàng. Mỗi việc tốn token riêng, nên chỉ dùng khi bạn thật sự cần.
- **Cho AI chính được dùng nhiều helper:** \`/helpers 6 So sánh ba chương rồi tóm tắt\` cho phép AI chính tự chia việc và giao tối đa 6 việc cho câu trả lời này (tối đa 20). Không có lệnh này, AI chính tự gọi **tối đa 3 việc** mỗi câu trả lời, để không tốn token ngoài ý muốn.
- Helper bị lỗi (model sập, hết hạn mức...): AI chính **không chờ và không gọi lại** helper đó, mà tự làm tiếp phần việc bằng công cụ của project và nói rõ phần helper không làm được.
- Giao việc cho helper cloud từ chat local vẫn hỏi lại trước như thường lệ. **Stop** dừng cả helper.

- AI chính gọi helper bằng công cụ \`delegate\`, tối đa **3 việc** mỗi câu trả lời (nhiều hơn khi bạn cho phép bằng \`/helper\` hoặc \`/helpers\`). Helper tự đọc file nguồn rồi trả chữ về, AI chính viết câu trả lời cuối cho bạn.
- Khi đang chạy, thẻ công cụ hiện mỗi helper đang làm gì (ví dụ *read notes.md…*). Xong thì hiện thời gian và số token. Mục **Helper context** ở panel bên phải cộng việc và token theo từng helper trong chat đó.
- **Stop** dừng cả helper.

## Giới hạn và an toàn

- Helper **chỉ đọc**: không tạo hay sửa file, không gọi helper khác, không dùng MCP hay skill.
- Mỗi việc tối đa 8 vòng công cụ, 5 phút và 20.000 ký tự kết quả; AI chính tự gọi tối đa 3 việc mỗi câu trả lời; bạn cho phép thêm bằng \`/helper\` hoặc \`/helpers\` (tối đa 20 việc, 4 việc chạy cùng lúc).
- Chat dùng model **local** mà giao việc cho helper **cloud** sẽ hiện thẻ hỏi lại, vì file nguồn sẽ ra ngoài qua helper.
- Project bật **Local only** không lưu được helper cloud. Bật Local only sau khi đã có helper cloud thì helper đó hiện **Blocked** và chat bỏ qua nó. Nhãn **Missing** nghĩa là provider của helper đã bị xóa: hãy chọn lại.

## Khi nào nên dùng

- **Nên:** AI chính mạnh/đắt, helper rẻ hoặc local, việc là đọc nhiều tài liệu hoặc kiểm tra chéo.
- **Không nên:** project nhỏ. Mỗi helper đọc lại file riêng nên **tổng token tăng**; chỉ có lợi khi helper rẻ hơn rõ rệt.
- Đặt **Thinking** thấp cho helper đọc hiểu đơn giản.
`,
    en: `A **helper** is a fixed model the project's main AI can **hand tasks to**. For example the main AI is a strong (pricey) model and a helper is a cheap or local one that reads and summarises long documents. A project can have up to **5 helpers**.

![The project's right column, Helpers section](help:project-side)

## Add a helper

On the project page, **Helpers** → **Add**. Click an existing helper to edit it.

![The helper dialog](help:helper-dialog)

- **Name:** a short name of lowercase letters (no accents), digits, \`-\` and \`_\` (for example \`reader\`). You and the AI call the helper by it.
- **Provider** and **Model:** the model that will do the work. Pick it like the model box on the home page.
- **When to use it:** *the most important field*. One sentence telling the main AI when to use this helper, e.g. "read and summarise long documents".
- **Instructions for the helper** (optional): specific orders, e.g. "summarise faithfully, keep numbers exact".
- **Thinking** (for thinking models): the helper's own level. Default follows the model's settings.
- **Test:** sends a test to make sure the model works. **Delete:** removes the helper.

## Using helpers in a chat

In a project chat there are two ways:

- **Let the AI decide:** just give the task and the main AI picks a helper by **When to use it**. Or say it outright: *"Have reader go through chapters 1–3 and summarise"*. The AI may still choose not to call a helper.
- **Call one yourself with /helper:** type \`/helper\`, pick a helper's name from the list, then write the task: \`/helper reader Summarise chapter 2 in three points\`. The helper **definitely runs** with exactly the task you wrote, whether or not the main AI would have called it. The helper's result goes to the main AI, which writes the final answer.

About \`/helper\`:

- It only exists in a **project chat with a usable helper**. A normal chat has no such command: typing \`/helper\` there is just text, and the AI doesn't know what helpers are.
- A helper **does not see the conversation**, so write the task in full: file names, the question, the form of answer. To have the main AI pass the result on unchanged, say so in the task, e.g. "…reply with the helper's answer word for word".
- A wrong helper name, a missing task, or a project without helpers gives an error with the right names and **sends nothing**.
- **Several helpers, or one helper several times:** write it right after \`/helper\`: \`reader,writer\` (two helpers), \`reader*3\` (three tasks for reader), \`reader*2,writer\`, or \`all\` (one task per helper; \`all*2\` is two each). You pick the helpers and write one request, e.g. \`/helper reader,writer reader summarises chapter 1, writer makes a quiz on chapter 1\`. **The main AI splits the request and writes each helper its own task**, and hands work only to the helpers you picked. Up to 20 tasks, at most 4 running at once, the rest wait their turn. Each task costs its own tokens, so use it when you really need it.
- **Let the main AI use more helpers:** \`/helpers 6 Compare the three chapters and summarise\` lets the main AI split the work itself and hand out up to 6 tasks in this answer (up to 20). Without it the main AI starts **at most 3 tasks** per answer on its own, so tokens are not spent behind your back.
- When a helper fails (model down, quota used up...): the main AI **does not wait for it or call it again**, it carries on with the project tools and says which part the helper could not do.
- Handing work to a cloud helper from a local chat still asks first, as usual. **Stop** stops the helper too.

- The main AI calls helpers with the \`delegate\` tool, up to **3 tasks** per answer (more when you allow it with \`/helper\` or \`/helpers\`). A helper reads the sources itself and sends text back; the main AI writes the final answer to you.
- While running, the tool card shows what each helper is doing (e.g. *read notes.md…*). When done it shows time and tokens. The **Helper context** section of the right panel adds tasks and tokens per helper for that chat.
- **Stop** stops the helper too.

## Limits and safety

- Helpers are **read-only**: they never create or change files, call other helpers, or use MCP or skills.
- Each task has at most 8 tool rounds, 5 minutes and 20,000 characters of output; the main AI starts at most 3 tasks per answer on its own; you allow more with \`/helper\` or \`/helpers\` (up to 20 tasks, 4 running at once).
- In a chat on a **local** model, handing work to a **cloud** helper shows a card asking first, since the sources would leave the computer.
- A **Local only** project cannot save a cloud helper. Turning Local only on after a cloud helper exists marks it **Blocked** and chats skip it. **Missing** means the helper's provider was deleted: pick another.

## When to use them

- **Good:** a strong/pricey main AI, cheap or local helpers, jobs that read lots of documents or cross-check facts.
- **Not worth it:** small projects. Each helper re-reads the files itself, so **total tokens go up**; it only pays off when the helper is clearly cheaper.
- Give simple reading helpers a low **Thinking** level.
`,
  },

  models: {
    vi: `Trang **Models** (Manage → Models) là nơi bạn xem, thử và chỉnh từng model của một provider.

![Trang Models](help:models)

Góc trên bên phải chọn **provider**. Mỗi dòng là một model.

## Các nút trên mỗi dòng

- **⭐ (sao):** đánh dấu model bạn tin dùng. Model có sao nằm đầu danh sách và **Auto** ưu tiên chúng.
- **Max context:** giới hạn context của model (xem [Token và context](/help/context)).
- **Mắt:** ẩn model khỏi ô chọn model và khỏi **Auto** (không xóa); bấm lại để hiện. Nút **Hide all** và **Show all hidden** phía trên bảng ẩn hoặc hiện cả loạt (chỉ các model khớp ô tìm, nếu bạn đang tìm).
- **Test:** gửi thử một tin ngắn, kết quả hiện ở cột Test (chạy được, lỗi key, hết quota, lỗi mạng…). **Test all** thử cả danh sách; với llama.cpp chỉ thử các model đang nạp, vì thử model chưa nạp sẽ nạp nó (vài GB).
- **Settings:** system prompt và tham số **riêng cho model đó** (temperature, top_p, độ dài tối đa…). **Defaults for all models** áp dụng cho mọi model chưa chỉnh riêng.
- **Chat:** mở chat mới với model này.
- **Reload:** tải lại danh sách model từ provider.

## Icon cho model và provider

Mỗi model có icon để nhận ra hãng. App tự đoán theo tên (\`gemini…\` → Gemini, \`gpt…\` → OpenAI…), không đoán được thì hiện hình robot. Bạn đổi được:

![Chọn icon cho model](help:icon-picker)

1. Bấm icon ở bên cạnh ngôi sao.
2. Tab **Logos** là logo các hãng (chia Popular, Models, Providers, Apps, có ô tìm); tab **Emoji** để chọn emoji (có bộ chọn sẵn, hoặc gõ/dán emoji bất kỳ).
3. **Auto** quay lại icon tự đoán.

Icon hiện ở trang Models, ô chọn model, avatar câu trả lời và ô chọn model của helper. **Provider** cũng có icon, chọn y như vậy: Settings → Providers → bấm icon bên trái ô **Name**.

## Model chạy trên máy với llama.cpp

Chọn provider **llama.cpp** để chạy file \`.gguf\` ngay trên máy. App tự bật \`llama-server\` khi cần và tắt cùng app.

1. Cài llama.cpp (ví dụ \`winget install ggml.llamacpp\`).
2. Ở trang Models với provider llama.cpp, thêm **thư mục chứa file .gguf** (file tải bằng app khác cũng dùng được) và chọn **GPU**, rồi lưu.
3. Model được nạp khi bạn chat hoặc bấm **Load** (có hiện % tiến độ).
4. **Load settings** của từng model chỉnh context, GPU offload, batch, Flash Attention, KV cache… Đổi khi model đang nạp thì lần dùng sau model tự nạp lại.
5. Có card NVIDIA thì dùng bản CUDA của llama.cpp sẽ đọc prompt nhanh hơn rõ.

Nhóm tham số **llama.cpp only** (Top K, Min P, Repeat penalty) trong Settings chỉ llama.cpp dùng; các provider khác bỏ qua.

## Mẹo

- Gắn sao 2–3 model bạn hay dùng; chat thường ngày cứ để **Auto**.
- Đổi model giữa chừng được trong cùng provider; model mới sẽ nhận toàn bộ lịch sử.
- Model báo lỗi ở thanh trên? Bấm bình thí nghiệm để xem lý do, xem [Xử lý sự cố](/help/troubleshooting).
`,
    en: `The **Models** page (Manage → Models) is where you view, test and tune each model of a provider.

![The Models page](help:models)

The top right picks the **provider**. Each row is a model.

## Buttons on each row

- **⭐ (star):** marks models you trust. Starred models come first and **Auto** prefers them.
- **Max context:** the model's context limit (see [Tokens and context](/help/context)).
- **Eye:** hides the model from the model picker and from **Auto** (it is not deleted); click again to show it. **Hide all** and **Show all hidden** above the table do it for many at once (only the models matching the search, when you are searching).
- **Test:** sends a short message; the result shows in the Test column (works, bad key, out of quota, network error…). **Test all** tries the whole list; for llama.cpp it only tests loaded models, since testing an unloaded one would load it (several GB).
- **Settings:** system prompt and parameters **for that model only** (temperature, top_p, max length…). **Defaults for all models** applies to every model you haven't tuned.
- **Chat:** starts a new chat with this model.
- **Reload:** reloads the model list from the provider.

## Icons for models and providers

Every model has an icon so you can tell the company. The app guesses from the name (\`gemini…\` → Gemini, \`gpt…\` → OpenAI…), and shows a robot when it can't. You can change it:

![Picking an icon for a model](help:icon-picker)

1. Click the icon next to the star.
2. The **Logos** tab has company logos (grouped as Popular, Models, Providers, Apps, with a search box); the **Emoji** tab has emoji (a ready set, or type/paste any emoji).
3. **Auto** goes back to the guessed icon.

Icons appear on the Models page, the model box, answer avatars and the helper's model box. **Providers** get icons too, picked the same way: Settings → Providers → click the icon left of **Name**.

## Local models with llama.cpp

Choose the **llama.cpp** provider to run \`.gguf\` files on this computer. The app starts \`llama-server\` when needed and stops it with the app.

1. Install llama.cpp (for example \`winget install ggml.llamacpp\`).
2. On the Models page with the llama.cpp provider, add the **folder with your .gguf files** (files downloaded with another app work too) and pick a **GPU**, then save.
3. A model loads when you chat or press **Load** (a progress % is shown).
4. A model's **Load settings** set context, GPU offload, batch, Flash Attention, KV cache… Changing them while it's loaded makes it reload on next use.
5. With an NVIDIA card, llama.cpp's CUDA build reads prompts much faster.

The **llama.cpp only** group (Top K, Min P, Repeat penalty) in Settings is used by llama.cpp alone; other providers ignore it.

## Tips

- Star the 2–3 models you use most; for everyday chat leave it on **Auto**.
- You can switch models mid-chat within the same provider; the new model receives the whole history.
- A model shows an error in the top bar? Press the flask to see why, see [Troubleshooting](/help/troubleshooting).
`,
  },

  privacy: {
    vi: `Trev AI cho bạn biết **tin nhắn của bạn đi đâu** và cho bạn chặn nó khi cần.

![Tab Privacy trong Settings](help:privacy)

## Local và Cloud

Mỗi provider mang nhãn:

- **Local** (khiên xanh): chạy trên máy này, dữ liệu không ra ngoài.
- **Cloud** (đám mây cam): gửi qua internet tới công ty cung cấp.

Nhãn lấy từ **Where it runs** khi thêm provider (Settings → Providers). Hãng online (OpenAI, Gemini, Claude, OpenRouter) luôn là cloud. **9router tính là cloud** vì nó chuyển tiếp lên các model online, kể cả khi chạy trên máy bạn. Danh sách "Where your providers run" ở tab Privacy cho cái nhìn tổng; sai thì sửa ở tab Providers.

Dưới ô nhập chat luôn có một dòng cho biết tin nhắn đi đâu. Gửi **file đính kèm** hoặc mở chat của project có file nguồn bằng model cloud sẽ **hỏi lại trước**.

## Local only

- **Cho cả app:** Settings → Privacy → **Local only mode**. Khi bật, server từ chối mọi yêu cầu tới provider cloud: chỉ model trên máy này trả lời.
- **Cho một project:** công tắc **Local only** ở cột phải của trang project. Chat của project chỉ dùng được model local. Chat đã dùng model cloud thì không chuyển vào project Local only được.

## Hồ sơ và hướng dẫn cá nhân

Tên, bio và custom instructions của bạn **chỉ gửi cho model local**. Muốn gửi cho cả model cloud, bật **Share profile & custom instructions with cloud models**. Giọng văn, emoji và các lựa chọn định dạng thì luôn được gửi. Xem [Cá nhân hóa](/help/personalization).

## Khóa app

Settings → Privacy → **App lock**: đặt mật khẩu (ít nhất 6 ký tự). Khi đã đặt, app và cả API chỉ mở sau khi nhập mật khẩu, nên người khác dùng chung máy không đọc được chat. Khởi động lại server là khóa lại.

- Khóa app **không mã hóa dữ liệu trên ổ đĩa**. Muốn mã hóa thì bật BitLocker / Device encryption của Windows.
- Quên mật khẩu: chạy lệnh dưới đây trong thư mục dự án.

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Dữ liệu được xóa như thế nào

- Xóa chat, tin nhắn hoặc project thì xóa luôn file đính kèm không còn dùng, và SQLite ghi đè vùng dữ liệu đã xóa.
- File tải lên mà chưa gửi sẽ tự xóa sau 1 ngày.
- API key lưu trên máy (không mã hóa) và không bao giờ gửi về trình duyệt.
- Ảnh từ trang web khác trong câu trả lời của AI chỉ tải khi bạn bấm **Load**, để địa chỉ ảnh không mang dữ liệu của bạn ra ngoài.

## Gợi ý dùng

- Tài liệu riêng tư (hợp đồng, hồ sơ cá nhân): project **Local only** + model llama.cpp hoặc Ollama.
- Việc bình thường: cloud cho chất lượng cao, nhưng nhớ dòng "đi đâu" dưới ô chat.
`,
    en: `Trev AI shows you **where your messages go** and lets you block it.

![The Privacy tab in Settings](help:privacy)

## Local and Cloud

Every provider carries a label:

- **Local** (green shield): runs on this computer, data stays here.
- **Cloud** (orange cloud): sent over the internet to the company.

The label comes from **Where it runs** when you add a provider (Settings → Providers). Online companies (OpenAI, Gemini, Claude, OpenRouter) are always cloud. **9router counts as cloud** because it forwards to online models, even when it runs on your computer. The "Where your providers run" list on the Privacy tab gives the overview; if one is wrong, fix it on the Providers tab.

Under the chat box a line always says where the message goes. Sending **attachments**, or opening a project chat that has source files, with a cloud model **asks first**.

## Local only

- **For the whole app:** Settings → Privacy → **Local only mode**. When on, the server refuses every request to a cloud provider: only models on this computer answer.
- **For one project:** the **Local only** switch in the project page's right column. The project's chats can only use local models. A chat that already used a cloud model can't join a Local only project.

## Your profile and personal instructions

Your name, bio and custom instructions **only go to local models**. To send them to cloud models too, turn on **Share profile & custom instructions with cloud models**. Tone, emoji and format choices are always sent. See [Personalization](/help/personalization).

## App lock

Settings → Privacy → **App lock**: set a password (at least 6 characters). Once set, the app and its API open only after the password, so other people on a shared computer can't read your chats. Restarting the server locks it again.

- App lock does **not encrypt data on disk**. For that turn on Windows BitLocker / Device encryption.
- Forgot the password: run this in the project folder.

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## How data is deleted

- Deleting a chat, message or project also deletes attachments nothing else uses, and SQLite overwrites the freed data.
- Uploaded files that were never sent are deleted after 1 day.
- API keys are stored on this computer (not encrypted) and never sent back to the browser.
- Images from other websites in an AI answer only load when you press **Load**, so the image address can't carry your data out.

## Suggested use

- Private documents (contracts, personal records): a **Local only** project + a llama.cpp or Ollama model.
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

- **Base style and tone:** giọng chung của câu trả lời.
- **Warmth:** độ ấm áp, đồng cảm.
- **Enthusiasm:** độ hào hứng.
- **Emoji:** tần suất dùng emoji.
- **Visual answers:** bảng, sơ đồ, ví dụ minh họa.
- **Headers and lists:** tiêu đề và gạch đầu dòng thay cho đoạn văn.
- **Interactive answers:** cho AI trả lời bằng biểu đồ, máy tính, checklist, quiz… ngay trong chat (xem [Giao diện thông minh](/help/interactive)). Tắt đi thì mỗi tin nhắn đỡ khoảng 1.000 token.
- **Custom instructions:** khung chữ tự do (tối đa 5000 ký tự). Khi mâu thuẫn với các lựa chọn bên trên thì **custom instructions thắng**.
- **Reset** đưa mọi thứ về mặc định.

> Ví dụ custom instructions: "Nói chuyện thân mật như bạn bè. Với câu hỏi lập trình thì chính xác và có cấu trúc. Nếu tôi sai, cứ nói thẳng."

## Giao diện sáng / tối

Nút ở góc trên bên phải trang Settings (**Dark mode** / **Light mode**) đổi giao diện.

## Khác với Instructions của project

Personalization áp dụng cho **mọi chat**. **Instructions** của [project](/help/projects) chỉ áp dụng cho chat trong project đó và nên nói về công việc cụ thể (vai trò, nguồn, cách trích dẫn). Dùng cả hai cùng lúc được.
`,
    en: `Personalisation lives in two places in **Settings**: **Profile** (who you are) and **Personalization** (how the AI should write).

## Profile

Settings → **Profile**: name, avatar, email and **bio** (a few lines about you: your work, interests, how you like to be answered). The AI uses this to answer the right person.

- The **Profile on/off** button under the chat box turns sending your profile on or off at any moment.
- For **cloud** models your name and bio are only sent when you allow it in Settings → Privacy, see [Privacy](/help/privacy).

## Personalization

![The Personalization tab](help:personalization)

Settings → **Personalization** tunes how the AI writes, for **every chat and every model**, applied right away:

- **Base style and tone:** the overall voice of answers.
- **Warmth:** how caring and empathetic it sounds.
- **Enthusiasm:** how energetic it sounds.
- **Emoji:** how often it uses emoji.
- **Visual answers:** tables, diagrams and worked examples.
- **Headers and lists:** headings and bullet points instead of paragraphs.
- **Interactive answers:** lets the AI answer with charts, calculators, checklists, quizzes… in the chat (see [Interactive answers](/help/interactive)). Turning it off saves about 1,000 tokens per message.
- **Custom instructions:** a free text box (up to 5000 characters). When it disagrees with the options above, **custom instructions win**.
- **Reset** returns everything to default.

> Example custom instructions: "Talk to me casually, like a friend. For coding questions be precise and structured. If I'm wrong, say so directly."

## Light / dark theme

The button at the top right of Settings (**Dark mode** / **Light mode**) switches the theme.

## Not the same as a project's Instructions

Personalization applies to **every chat**. A [project's](/help/projects) **Instructions** only apply to chats in that project and should describe the specific job (role, sources, how to cite). You can use both at once.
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

Mỗi lần AI gọi một công cụ MCP, trong chat hiện thẻ hỏi:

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

Every time the AI calls an MCP tool, a card appears in the chat:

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

## Công cụ, skill hay helper không chạy

- Bật nút **Tools** ở ô chat. Model phải hỗ trợ **tool calling**; model không hỗ trợ sẽ không gọi được công cụ.
- Thẻ hỏi **Allow / Deny** đang chờ bạn trả lời? AI chờ cho tới khi bạn chọn.
- Helper hiện **Blocked** hoặc **Missing**: xem [Helpers](/help/helpers).

## Provider cloud bị từ chối

Có thể **Local only** đang bật (cho cả app ở Settings → Privacy, hoặc cho project). Tắt nó hoặc chọn model local, xem [Riêng tư](/help/privacy).

## Quên mật khẩu khóa app

Chạy trong thư mục dự án:

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Đổi cổng chạy

Mặc định giao diện chạy ở cổng 7331 và API ở 7332. Đổi cổng API bằng biến môi trường \`API_PORT\`.

## "This interface could not be drawn"

AI viết giao diện sai dạng nên app hiện đoạn code kèm lý do. Nhờ AI "vẽ lại giao diện", hoặc dùng model mạnh hơn. Không cần giao diện thì tắt **Interactive answers** ở Settings → Personalization. Xem [Giao diện thông minh](/help/interactive).

## PDF scan đọc lâu hoặc không đọc được

- Chỉ nguồn của [notebook](/help/notebooks) mới được đọc bằng OCR; PDF scan gắn vào chat thường thì báo lỗi.
- Khoảng 5 giây một trang dày, mỗi lúc một file. Tắt app giữa chừng thì lần sau đọc tiếp.
- Tam giác vàng cạnh nguồn nghĩa là có trang đọc kém: kiểm lại trước khi trích dẫn.

## Vẫn chưa được?

Thử mở chat mới, tải lại trang (F5), hoặc khởi động lại \`pnpm dev\`. Dữ liệu chat nằm trong thư mục \`server/data\` nên khởi động lại không làm mất chat.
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

## Tools, skills or helpers don't run

- Turn the **Tools** button on in the chat box. The model must support **tool calling**; otherwise it can't call tools.
- Is an **Allow / Deny** card waiting? The AI waits until you choose.
- A helper shows **Blocked** or **Missing**: see [Helpers](/help/helpers).

## A cloud provider is refused

**Local only** may be on (for the whole app in Settings → Privacy, or for the project). Turn it off or pick a local model, see [Privacy](/help/privacy).

## Forgot the app lock password

Run in the project folder:

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Changing the ports

By default the interface runs on port 7331 and the API on 7332. Change the API port with the \`API_PORT\` environment variable.

## "This interface could not be drawn"

The AI wrote the interface in the wrong format, so the app shows the code and the reason. Ask the AI to "draw the interface again", or use a stronger model. If you do not need interfaces, turn off **Interactive answers** in Settings → Personalization. See [Interactive answers](/help/interactive).

## A scanned PDF reads slowly or not at all

- Only [notebook](/help/notebooks) sources are read with OCR; a scanned PDF attached to an ordinary chat is refused.
- About 5 seconds per dense page, one file at a time. Close the app halfway and it carries on next time.
- A yellow triangle by a source means some pages read poorly: check them before you cite.

## Still stuck?

Try a new chat, reload the page (F5), or restart \`pnpm dev\`. Chat data lives in the \`server/data\` folder, so restarting does not lose chats.
`,
  },

  'ui-gallery': { vi: gallery('vi'), en: gallery('en') },
};
