// The Help guides in Vietnamese (guides.ts puts them with the English ones). Button and menu names are written as they
// appear in the app, in English. ![alt](help:name) is a screenshot: HelpSectionPage picks its light or dark copy.
export const VI: Record<string, string> = {
  'quick-start': `**Trev LLM là app học tập dùng AI.** Bạn đưa giáo trình, slide, đề cương vào, rồi:

- **Hỏi đáp có trích dẫn** từ chính tài liệu, kèm số trang để mở ra kiểm lại ([Notebooks](/help/notebooks)).
- **Tạo đồ ôn tập:** study guide, flashcard, quiz, mind map, slide, infographic, podcast và video có giọng đọc.
- **Giao việc nhiều bước cho Agent:** giải bài trong sách, viết và chạy code, lập kế hoạch học ([Agent](/help/agent)).
- **Chạy hoàn toàn trên máy** bằng model local, để tài liệu không ra khỏi máy ([Riêng tư](/help/privacy)).

AI có thể sai. Dùng trích dẫn để kiểm lại, nhất là trước khi thi.

## 1. Thêm provider

App không tự mang model. Bạn nối nó với một **provider** (nơi model chạy):

- **API key của hãng:** OpenAI, Google Gemini, Anthropic Claude, OpenRouter. Nhanh nhất, trả theo lượng dùng.
- **Model trên máy:** llama.cpp để chat, stable-diffusion.cpp để tạo ảnh và video (app tự bật khi cần), hoặc server có sẵn như Ollama. Chạy offline.
- **Cổng trung gian** như 9Router: một địa chỉ gom nhiều model.

Vào **Settings → Providers**. Trang này là một danh mục chia ba nhóm (các tab **All / Cloud / Local / Paid** để lọc):

![Trang Providers](help:providers)

- **Cloud Providers:** cổng trung gian, tunnel và Colab (9Router…).
- **Local Providers:** chạy trên máy này (llama.cpp và stable-diffusion.cpp có sẵn, Ollama, LM Studio).
- **API Key Providers** (*Paid*): key thương mại (OpenAI, Gemini, Claude, OpenRouter, DeepSeek, Groq, xAI, Mistral, NVIDIA NIM).

Bấm thẻ của một hãng (thẻ ghi *No connections*) thì app tự điền tên, loại API và địa chỉ; bạn chỉ dán API key. Server không có trong danh sách: dùng **Add OpenAI Compatible**, **Add Anthropic Compatible** hoặc **Add Google Compatible** ở trên cùng.

![Thêm Anthropic Claude](help:provider-add)

| Ô | Điền gì |
|---|---|
| **Name** | Tên hiển thị. Bấm icon bên trái để đổi icon |
| **Type** | **OpenAI-compatible** (OpenAI, OpenRouter, 9Router, Ollama…), **Anthropic-compatible** (Claude, có prompt caching), **Google SDK (Gemini)** (API riêng của Google) |
| **Base URL** | Địa chỉ API; chọn hãng từ danh mục thì đã điền sẵn |
| **Category** | **Local** (prompt không rời máy), **Cloud** (cổng trung gian, Colab hay server từ xa) hoặc **Paid** (key thương mại: có [giới hạn chi tiêu](/help/context)). Quyết định quyền riêng tư |
| **API key** | Link **Get an API key** dẫn tới trang lấy key. Key chỉ lưu trên máy này |

Bấm **Add**. Thẻ đã kết nối mở trang của provider: **Connection** (sửa, **Test**), **Models** (danh sách, ẩn, thêm model theo id) và với key Paid có thêm **Guardrails**. **Test All** thử cả một nhóm.

> Ollama: thẻ của nó nằm ở Local Providers (địa chỉ \`http://localhost:11434/v1\`). File \`.gguf\` thì không cần provider mới: dùng **llama.cpp** có sẵn, xem [Models và icon](/help/models).

## 2. Chọn model

Trong khung chat: **provider** ở dải phía trên (có nút **reload** bên cạnh), **model** ở dưới ô nhập, **effort** bên phải cạnh nút Gửi.

![Danh sách model trong khung chat](help:model-picker)

- **Auto** tự chọn model cho từng tin nhắn: model gắn sao ⭐ trước; việc khó thì model mạnh trước, việc thường thì model rẻ trước.
- Chấm xanh **Online**: máy đang có internet. Mất mạng thì provider cloud bị khóa.
- Menu model có ô tìm kiếm: gõ một phần tên ("flash").
- Thử model và cài đặt riêng của model (system prompt, tham số) nằm ở tab **Models** của provider (**Settings → Providers**).
- Nút ở góc phải của dải: bật tắt **panel bên phải**.

> Một chat luôn dùng một provider. Ô provider có ổ khóa nghĩa là chat đã gắn với provider đó; muốn đổi thì mở chat mới.

## 3. Chat

![Một cuộc chat](help:chat)

Gõ ở ô dưới cùng, **Enter** để gửi, **Shift + Enter** để xuống dòng. Dòng nhỏ dưới ô cho biết tin nhắn đi đâu (Local hay Cloud, tới provider nào).

## Thanh bên

![Thanh bên](help:sidebar)

- Dòng trên cùng: logo, công tắc chuyển **Chat / Code (Agent)** (**Alt + 1** / **Alt + 2**; hiện chuyển động khi chế độ kia đang chạy và chấm vàng trên **Code** khi một lượt đang chờ bạn), cùng nút **thu gọn** thanh bên (thu thành dải icon; ở chế độ Agent thì ẩn hẳn, mở lại từ dải trên khung chat hoặc **Ctrl + B**).
- **New chat** mở chat mới (hoặc **New task** ở Code). **Search** (hoặc **Ctrl + K**) tìm chat, lượt agent, Trev, notebook, generation, bài Help và trang. **Generation** mở các bảng ảnh và clip của bạn.
- **Trevs**, **Notebooks** và **Chats**: Trevs và Notebooks mỗi mục hiện 5 chat mới nhất; bấm mũi tên hoặc icon để gập/mở, nút bên phải tiêu đề để tạo mới. Mục đang gập (và icon khi thu gọn) vẫn hiện chuyển động khi AI đang trả lời bên trong. Menu **…** của chat thường có **Rename**, **Move to Trev**, **Delete**.
- Dưới cùng: **Help** (trang chủ Help có thêm nút **Changelog** ngay cạnh nút đổi ngôn ngữ \`Tiếng Việt | English\` để xem lịch sử cập nhật từ \`v1.2.3\` theo bộ lọc Mới / Cải thiện / Sửa lỗi), **Manage** (Models, Usage, Tools, Settings, Theme) và hồ sơ của bạn. **Tools** gồm hai tab **Skills** và **MCP**.
- **Cửa sổ hẹp** (từ 1024 px trở xuống): thanh bên trượt đè lên trang. Bấm ra ngoài, nhấn **Esc** hoặc mở một chat để đóng. Panel bên phải cũng vậy.

## Tiếp theo

- Học từ tài liệu: [Notebooks](/help/notebooks).
- Chat tốt hơn: [Chat hiệu quả](/help/chat).
- Đỡ tốn token: [Token và context](/help/context).
- Việc dài với cùng tài liệu: [Trevs](/help/projects).
`,

  chat: `Những gì bạn dùng hằng ngày quanh ô nhập tin nhắn.

![Ô nhập tin nhắn](help:composer)

## Gửi và đính kèm

- **Enter** gửi, **Shift + Enter** xuống dòng. Rê chuột vào ô để xem nhắc phím.
- **Kẹp giấy**, kéo thả hoặc dán (Ctrl + V) để đính kèm ảnh và tài liệu (PDF, Word, Excel, PowerPoint, txt, md, csv), tối đa 20 MB mỗi file.
- Ảnh chỉ đọc được với model có **vision**; model không có vision thì app báo khi gửi.
- Code hay cả thư mục thì đưa vào **Trev** ([Trevs](/help/projects)).
- Gửi file bằng model **cloud** thì app hỏi lại trước.

## Các nút quanh ô nhập

| Nút | Làm gì |
|---|---|
| **Menu `+`** *(góc dưới trái)* | Mở các mục **Attach files**, công tắc **Tools** (dùng MCP và skill; mỗi lệnh hay lần gọi MCP đều hỏi **Allow / Always allow / Deny**, yêu cầu model hỗ trợ tool calling; chat notebook không dùng MCP và chỉ nạp skill khi gọi rõ \`/tên-skill\`), **Profile** (gửi tên và bio; với model cloud, chỉ gửi khi bật ở Settings → Privacy), **Mascot pet** (bật hoặc tắt bé mèo chuối Trev ngồi trên thanh chat), và **Overview** / **Search first** trong notebook |
| **Chọn model** *(cạnh `+`)* | Mở bảng tìm kiếm model của provider, với **Auto** và các model gắn sao ở trên |
| **Approval** *(lượt Agent)* | Đổi nhanh mức duyệt (**Ask / Auto edits / Never ask**) ngay trong khung chat |
| **⚡ Effort + mức** | Mức suy nghĩ (cạnh nút Gửi): bấm vào rồi kéo thanh trượt. Chat, Trev và notebook: **Low / Medium / High**. Lượt chạy agent có thêm **Extra high**, **Max** và **Ultracode** (mức suy nghĩ cao nhất của model, gấp đôi giới hạn bước và token bạn đặt, dùng subagent song song để đọc, và khi agent giao việc sửa thì subagent sửa file/chạy lệnh trong phần riêng không chồng chéo, dưới cùng mức duyệt, và luôn được dặn kiểm tra kỹ mọi thứ); nếu đang bật **Agent · Plan** bằng model riêng, popover còn hiện thêm thanh chọn **Planning effort** độc lập với Execute effort. Chỉ hiện các mức model này nhận; mức đã chọn trước đó mà model không nhận sẽ dùng mức cao nhất của nó, và thanh trượt có ghi rõ (nếu provider từ chối một mức, app tự thử thấp hơn và nhớ mức model nhận cho các lượt sau). Chỉ hiện với model biết suy nghĩ |

Câu đơn giản (dịch, sửa chính tả) để mức suy nghĩ thấp cho nhanh và rẻ; toán, code khó để Medium hoặc High. Phần suy nghĩ cũng tính token: các mức trên High dùng hết hạn mức của gói nhanh hơn.

## Gõ / cho lệnh và skill

Gõ \`/\` ở đầu ô cho lệnh và skill (hoặc sau dấu cách cho skill); **Tab** hoặc **Enter** chọn. Mục đã chọn hiện thành thẻ phía trên chữ; bấm **×** của nó, hoặc **Backspace** ở đầu ô, để bỏ.

![Danh sách lệnh và skill khi gõ /](help:slash)

- **/compact** tóm tắt chat để giải phóng context, có thể thêm yêu cầu: \`/compact giữ lại các quyết định về code\`. Xem [Token và context](/help/context).
- **/tutor** *(trong chat notebook và lượt agent)* dạy một chủ đề từ nguồn của notebook, hoặc từ code của project, theo kiểu vấn đáp từng câu, có đánh giá đầu vào, bản đồ kỹ năng và bài kiểm tra cuối: \`/tutor chương 2 bộ nhớ đệm\`. Xem [Notebooks](/help/notebooks) và [Agent](/help/agent).
- **/guide** *(chỉ trong chat notebook)* dẫn bạn tự giải một bài tập hay một câu hỏi, từng bước một, có gợi ý từ nguồn: \`/guide bài 2.3\`.
- **/init**, **/review**, **/plan**, **/debug**, **/verify**, **/first-test**, **/browser**, **/remember** *(chỉ trong lượt agent)*: viết AGENTS.md, review thay đổi, lên kế hoạch trước khi sửa, tìm lỗi bằng dòng log, chạy thử để chứng minh thay đổi chạy đúng, viết test trước khi viết code, làm việc trên trình duyệt, ghi lại điều chat đã dạy. Xem [Agent](/help/agent).
- **/tên-skill** gọi một skill, xem [Skills](/help/skills).

## Sửa, nhánh, trả lời lại, xoá

- **Sửa tin nhắn** tạo một **nhánh** mới, không ghi đè. Mũi tên **‹ ›** dưới tin để chuyển nhánh.
- **Regenerate** bắt model trả lời lại, cũng thành nhánh mới.
- **Stop** dừng câu trả lời; phần đã viết được giữ.
- **Delete** xoá tin đó và mọi tin sau nó. Trong lượt agent có folder, app hỏi có đưa folder về như trước không, xem [Agent](/help/agent).

## Tìm kiếm

Bấm **Search** trên thanh bên hoặc nhấn **Ctrl + K** ở bất kỳ đâu.

![Hộp tìm kiếm](help:search)

- Chưa gõ: **Recents** và **Actions** (New chat, New agent task, New Trev, New notebook).
- Khi gõ: tìm trong tiêu đề **và nội dung** chat, lượt agent, tên Trev, notebook, nội dung các bài Help (cả hai ngôn ngữ) và các trang.
- Tab **All / Chats / Trevs / Notebooks / Help / Pages** lọc theo loại. **Tab** đổi tab, **↑ ↓** di chuyển, **Enter** mở, **Esc** đóng.

## Đọc một câu trả lời

- **Thinking…** cho biết model đang nghĩ gì; xong thì gập lại thành **Thought for …**, bấm để mở.
- Cuộn lên trong lúc câu trả lời đang chạy sẽ dừng tự cuộn xuống ngay lập tức (kể cả trong khung **Thinking**); một nút nhảy xuống cuối sẽ hiện ra (kèm dấu chấm suy nghĩ khi AI vẫn đang làm việc).
- Các bước dùng công cụ gom dưới một dòng tóm tắt, ví dụ "Read 2 files, changed a file, ran a command **+20 −3**" (xanh: dòng thêm, đỏ: dòng xoá). Bấm để mở từng bước, bấm bước để xem tham số và kết quả. Bước thoát Plan mode thành công (\`exit_plan_mode\`) hiển thị gọn đúng một dòng \`Exited plan mode\` (chỉ bung chi tiết nếu gọi lỗi). Ảnh chụp màn hình thu nhỏ sẽ hiện bản xem lớn nổi trên trang khi rê chuột.
- Tin bạn gửi dài hơn khoảng 12 dòng được thu gọn: **Show more** / **Show less**.
- Rê chuột vào câu trả lời để thấy nút chép, sửa, trả lời lại, xoá và số token, thời gian, tiền.
- File AI làm hiện dưới câu trả lời ([AI tạo file](/help/files)); biểu đồ, quiz, checklist bấm được ngay ([Giao diện thông minh](/help/interactive)).

## Panel bên phải

Nút góc trên phải bật tắt panel: **Context** (token đã dùng), **Skills used**, **Tools used** và **Files sent** (chat Trev thì là **Sources**). Xem [Token và context](/help/context).

## Tạo ảnh và video

1. Chọn model vẽ ở **Roles → Image** (9Router, Google Gemini, hoặc [stable-diffusion.cpp trên máy](/help/models)), bấm **Use** ở dòng của nó. **⋯ → Test** vẽ thử một ảnh, không lưu; với Google bạn chọn luôn độ phân giải ở đó (1K, 2K, 4K, 8K).
2. Nhờ trong chat: "vẽ con cáo trong tuyết". AI gọi \`image_create\`; lần đầu app hỏi vì mỗi ảnh có thể tốn tiền.
3. Sửa ảnh: nói ảnh nào và sửa gì ("đổi nền ảnh fox.png thành màu xanh"). Chỉ model nhận ảnh đầu vào mới sửa đúng ảnh cũ; model chỉ vẽ từ chữ sẽ vẽ ảnh mới.

Ảnh nằm dưới câu trả lời (chat thường), trong **Files** của Trev (Trev), hoặc trong folder (agent, Undo xoá được). **Notebook không vẽ ảnh.** Chi phí xem ở **Usage**, mục **Pictures**. Ảnh Google mặc định 1K, muốn lớn hơn thì nói ("poster 4K về…"); ảnh càng lớn càng đắt, model không nhận độ phân giải thì vẽ theo cỡ của nó.

![Vai trò Image: model đang dùng, giá và ảnh vẽ thử](help:image-tab)

**Video** làm giống vậy ở **Roles → Video**: Gemini Omni với key Google, hoặc model video của 9Router mà bạn gõ tên (ví dụ \`xai/grok-imagine-video\`). Nhờ "làm video 5 giây con cáo chạy trong tuyết": AI gọi \`video_create\`, mặc định 5 giây, 720p, khung ngang (3 đến 15 giây với Gemini Omni, model khác có giới hạn riêng; 360p, 480p, 720p, 1080p hoặc 4K; 16:9, 9:16 hoặc 1:1), hoặc làm từ một ảnh ("biến fox.png thành video"). Một clip mất từ vài giây đến vài phút và phát ở đúng chỗ ảnh hiện. Video tính giá theo giây: có sẵn giá Omni của Google (720p: khoảng $0,07 một giây), model khác thì nhập giá mỗi giây ở **Price** của model; **Usage** liệt kê ở mục **Videos**.

![Vai trò Video: clip thử 360p, 3 giây](help:video-tab)

![Clip AI làm trong chat của Trev, lưu trong file của Trev](help:trev-video)

### Trang Generation

**Generation** ở sidebar tạo ảnh và clip thẳng từ mô tả, hoặc qua một **Agent** để bạn trò chuyện. Trang này dùng chung model **Image** và **Video**, nên server ảnh chạy trên máy cũng được (vẽ từng ảnh một). Mọi thứ được lưu theo từng **generation**; bấm **New generation** và đặt tên để mở cái mới. **Search** (Ctrl+K) cũng tìm được generation.

![Một generation: ảnh và clip trên bảng, cạnh agent đã làm ra chúng](help:generation)

- Một nút cạnh **Make** cho biết sẽ tạo thế nào: model, tỷ lệ, số lượng. Bấm vào để đổi: ảnh hay video, tỷ lệ, model, kích thước hoặc độ phân giải, mức suy nghĩ trước khi vẽ, độ dài clip (gõ số giây) và tối đa 4 cái một lần, dưới cùng là giá ước tính. Bảng chỉ hiện những gì model đang chọn nhận được, nên các model Nano Banana của Google có nhiều tỷ lệ và kích thước hơn. Mức suy nghĩ là một cài đặt chung, agent và chat cũng dùng (trong khung agent, bấm tên model ảnh để đổi); nó tốn thêm một ít so với giá hiển thị.
- Trong lúc tạo, thẻ có ánh sáng trôi kèm thời gian đã chạy, hoặc *Waiting its turn* nếu đang chờ; xong thì ảnh lan ra từ giữa. Trong chat cũng vậy.
- Rê chuột lên thẻ để thấy các nút: dùng lại mô tả, tải về, xoá, **Make video**. Bấm vào để xem lớn: gõ điều muốn sửa, kết quả là phiên bản mới (V2, V3…) ở bên cạnh. **Use as reference** (tối đa 4 ảnh) nằm phía trên.
- **Agent** (công tắc có hình tia sáng trong ô nhập) mở khung chat cạnh bảng ảnh. Cứ nói điều bạn muốn bằng tiếng gì cũng được: nó suy nghĩ kỹ về bức ảnh, viết prompt tiếng Anh chi tiết (đa số model ảnh hiểu tốt hơn nhiều) rồi tạo ngay trên bảng. Nó cũng gợi ý tưởng, sửa ảnh, tạo nhân vật và dựng clip. Agent dùng model chat bạn chọn tại đó và suy nghĩ ở mức **High** (mức riêng, với model có hỗ trợ); model mạnh hơn viết prompt hay hơn. Nó chỉ xem được ảnh đã xong nếu model đó nhìn được ảnh. Như trong chat, nó hỏi trước khi tạo ảnh hoặc clip cho tới khi bạn chọn **Always allow**, và tạo tối đa 12 cái mỗi lượt trả lời. Trong lúc làm, nó nói đang làm gì, và dưới mỗi ảnh trong các bước có ghi những ảnh nào được gửi kèm (**Sent along**), hoặc không gửi ảnh nào. Nó tìm web được khi cần tra địa danh, trang phục hay phong cách; nó hỏi trước, và **Local only mode** sẽ tắt việc này.
- **Info, Chats và Notes** mở đè lên khung chat của agent (nút ⓘ và nút đồng hồ). **Info** cho biết context đang chứa gì, có nút **Compact**. **Chats** liệt kê các chat của generation này để mở, đổi tên hoặc xoá; chúng không hiện ở sidebar. **Notes** là file Markdown cho project lớn: phong cách, nhân vật, danh sách cảnh. Agent đọc nó trước mỗi lượt trả lời và ghi thêm khi bạn chốt điều gì; bạn cũng sửa được.
- **@ và #:** gõ \`@\` để chọn nhân vật. Khi nói chuyện với agent, gõ \`#\` để chọn ảnh hoặc clip trên bảng, hoặc kéo thẻ thả vào khung chat. Ảnh hoặc clip đang mở tự đi kèm mọi tin nhắn, cho tới khi bạn đóng nó hoặc mở cái khác.
- **Kéo thẻ** vào ô nhập để bắt đầu từ nó; video thì lấy khung hình cuối. Với clip, một ảnh là khung hình mở đầu. Đưa **nhiều ảnh** hoặc gọi \`@tên\` thì Gemini Omni, Grok Imagine Video và MiniMax-H3 Ref2VA quay luôn các nhân vật đó trong một clip; model khác (Wan, FastWan…) chỉ bắt đầu từ một ảnh, nên bấm **Draw them together** để vẽ chung trước, rồi **Make video** trên ảnh đó. Nút mũi tên ở trên cùng để sắp xếp thẻ: mới nhất, cũ nhất, mới sửa, theo tên hoặc **By type** (nhân vật, ảnh, video). Bấm tiêu đề một nhóm để thu gọn nhóm đó.
- **Thư mục:** nút thư mục ở trên cùng để tạo. Kéo thẻ thả vào thư mục, hoặc bấm nút thư mục trên thẻ; mọi phiên bản của ảnh đi cùng. Những gì bạn hoặc agent tạo khi đang mở thư mục sẽ nằm trong thư mục đó. Có thể nhờ agent xếp giúp ("cho ảnh cảnh đầu vào một thư mục"). Tìm kiếm hoặc lọc ở ngoài bảng sẽ tìm trong mọi thư mục. Xoá thư mục thì ảnh vẫn còn.
- Ảnh tạo lỗi thì lý do hiện chữ đỏ ngay trong khung ảnh, trong chat cũng vậy. Model chỉ vẽ từ chữ (Lucid Origin, Flux 1 Schnell, Imagen…) không sửa được ảnh: ô nhập sẽ báo và nút **Make** bị tắt.
- **Nhân vật:** **+ → New character** vẽ một nhân vật từ bốn góc. Sau đó viết \`@tên\` trong mô tả, ảnh nhân vật được gửi kèm để giữ đúng ngoại hình. **Keep as a character** biến ảnh bất kỳ thành nhân vật. Model phải nhận được ảnh đầu vào.
- **Esc** đóng ảnh đang mở. Rời trang thì việc tạo vẫn chạy tiếp. Xoá ảnh đang tạo là dừng nó, nhưng nhà cung cấp có thể vẫn tính tiền.

![Một ảnh đang mở: các phiên bản ở bên cạnh và ô để sửa tiếp](help:generation-item)

## Mẹo

- Mỗi chủ đề một chat: chat dài và lẫn lộn làm model chậm, tốn token, dễ nhầm.
- Nói rõ vai trò, định dạng, độ dài ở tin đầu. Muốn luôn như vậy thì dùng [Cá nhân hóa](/help/personalization) hoặc Instructions của Trev.
- Câu trả lời chưa ổn: sửa câu hỏi cho cụ thể hơn thay vì nhắn sửa nhiều lượt.
`,

  context: `Mỗi lần bạn gửi tin, model nhận lại **toàn bộ** cuộc chat, cộng hướng dẫn hệ thống, file và danh sách công cụ. Chat càng dài thì mỗi tin càng tốn, càng chậm, và cuối cùng chạm giới hạn của model. Mục **Context** ở panel bên phải cho bạn thấy điều đó.

![Panel Context](help:context)

## Đọc mục Context

- Dòng đầu: phần trăm đã dùng và **đã dùng / giới hạn** (ví dụ \`2k / 1M\`).
- Thanh màu và danh sách chia thành ba nhóm. Rê chuột lên một dòng để làm sáng phần của nó trên thanh:
  - **System & built-in:** **System instructions** và **Built-in tools**.
  - **Custom & extensions:** **Custom instructions**, **Memory files** (\`AGENTS.md\` / \`CLAUDE.md\` của folder agent), **Skills**, **MCP tools** và **MCP server instructions**.
  - **Conversation:** **Messages**, **Summary (/compact)**, file của Trev hoặc notebook, **Attachments**, **Images**, **Last reply** (hoặc *This reply (live)* khi đang viết) và **Free**.
- Dòng có mũi tên nhỏ mở ra xem bên trong: từng tool, từng skill, từng server MCP, từng file luật, kèm số token. Nhờ vậy biết tool hay skill nào chiếm chỗ nhiều nhất.
- Vạch trên thanh là mốc **tự compact** (mặc định 90%; kéo thanh trượt **Auto-compact** ngay bên dưới để chỉnh từ **10% đến 90%** theo từng model): vượt mốc này, tin nhắn cũ được compact trước tin nhắn kế tiếp. Từ 40% có dòng vàng gợi ý **Compact** (nút ở dưới cùng cho biết còn bao nhiêu token tới lúc tự compact).
- Trong chat notebook, dòng **Studio made in this chat** cho biết Studio đã tốn bao nhiêu khi chat này đang mở. Phần này tách riêng: lần gọi của Studio không bao giờ được gửi vào chat, nên không chiếm cửa sổ context.
- **Prompt cache:** câu trả lời chat, panel **Info** và các tab **Cost**, **Subagents** của agent hiện tỉ lệ input lấy từ cache, số tiền ước tính tiết kiệm được và trạng thái ấm/nguội của cache (đếm ngược chính xác 5:00 trên Anthropic; ước lượng *Warm / Cooling / Likely cold* với các cổng cloud ngầm định như OpenAI, Gemini hay 9Router; ẩn với llama.cpp).
- *Total from the provider; the breakdown is estimated*: tổng do provider báo, cách chia là ước lượng.

| Provider | Giới hạn context lấy từ |
|---|---|
| Google Gemini | Danh sách model của Google |
| Anthropic Claude | \`max_input_tokens\` |
| OpenRouter | Provider báo sẵn |
| llama.cpp | Cấu hình nạp model |
| OpenAI | **Không công bố**, nên chỉ hiện số đã dùng |

## /compact khi chat dài

Gõ **/compact** (có thể thêm yêu cầu). Model đang dùng của chính phiên chat tóm tắt cuộc chat (kể cả khi đang bật \`Auto\`, Agent Plan hay Ultracode — không dùng model **Agent · Plan** riêng cho việc compact); từ tin sau nó chỉ nhận **bản tóm tắt + tin mới**. Cả \`/compact\` thủ công lẫn auto-compact đều giữ nguyên quy tắc này.

- Bản tóm tắt hiện thành dải *Conversation compacted*, bấm để đọc.
- **Các tin trước đó bị xoá hẳn** (cả các nhánh). File AI đã tạo trong đó vẫn tải được dưới dải tóm tắt.
- Lượt agent tự compact theo cách khác (tin cũ chỉ mờ đi, không bị xoá), xem [Agent](/help/agent).

## Trang Usage

**Manage → Usage** liệt kê mọi lần app gọi model (chat, viết lại câu hỏi khi tìm trong notebook, /compact, Studio, tóm tắt nguồn, embedding, đặt tên chat, ảnh, giọng đọc) với số token provider đếm, theo **Today / 24h / 7 days / 30 days / All**.

![Trang Usage trong 7 ngày](help:usage)

- **Các ô tổng** ở trên: số lần gọi, input, input lấy từ cache (kèm thanh tỉ lệ so với input), output và tiền ước tính, mỗi ô có biểu đồ nhỏ của khoảng thời gian. Số lớn được rút gọn (321K, 63.2M); rê chuột để xem số đầy đủ.
- **Biểu đồ theo thời gian:** **Split by** theo loại token, model, provider hoặc việc; **Drawn as** vùng xếp chồng, cột hoặc đường; **Charts show** token, số lần gọi hoặc tiền, áp cho mọi biểu đồ trên trang. Rê chuột để thấy đường dóng và tổng.
- **By provider**, **By use** và **Top models** dạng thanh. Câu trả lời chat được tách theo nơi của chat: **Agent mode**, **Notebook chats**, **Trev chats**, **Ordinary chats** (giữ cả khi chat đã xoá).
- **By model** gom các id của cùng một model ở nhiều provider; mở rộng từng dòng, sắp theo cột bất kỳ. **Latest calls** chia trang.
- Tiền chỉ có khi model có giá (cột **Price** ở tab Models của provider, hoặc provider tự báo như OpenRouter); model tính giá theo ảnh thì tính theo số lần gọi. Đây là ước tính, không phải hoá đơn.
- Xoá chat thì số liệu vẫn còn.
- **Ô tìm** lọc theo model, provider hoặc tên chat. **Show filters** mở các tag *What for*, *Provider*, *Model*: bấm một lần để chỉ lấy (xanh), lần hai để loại (đỏ), lần ba để bỏ. Cùng nhóm là "một trong số đó", khác nhóm là "khớp tất cả".

![Bộ lọc: chỉ lấy Chat replies và Question rewrites](help:usage-filters)

## Tiết kiệm token

1. **Mỗi chủ đề một chat.** Hiệu quả nhất.
2. **Việc dễ dùng model nhỏ hoặc local**; gắn sao ⭐ model tin dùng để Auto ưu tiên.
3. **Thinking thấp** cho câu đơn giản.
4. **Tài liệu dùng nhiều lần** đưa vào [Trev](/help/projects) thay vì đính kèm lại.
5. **Tắt Tools** khi không cần: danh sách MCP và skill cũng chiếm context.
6. **Không dán cả file lớn** khi chỉ cần vài đoạn.
7. **Studio:** chọn model rẻ trước khi tạo, xem [Notebooks](/help/notebooks). Cột Studio ghi model, số token và chi phí của từng mục, và tổng của notebook ở trên danh sách.
8. Xem tiền đi đâu ở **Usage**, lọc theo việc hoặc model.

## Giới hạn chi tiêu cho API key trả phí

Provider thuộc nhóm **Paid** (key thương mại bạn trả tiền) có các giới hạn chi tiêu, được server kiểm trước **mọi** lần gọi model: chat, agent, Studio, tóm tắt, embedding, giọng đọc, ảnh. Mở provider (Settings → Providers) → **Guardrails**:

![Tab Guardrails của một key Paid](help:provider-guard)

| Mục | Tác dụng (mặc định) |
|---|---|
| **Today's remaining tokens** | Thanh cho biết hạn mức hôm nay còn bao nhiêu: vàng khi dùng từ 80%, đỏ khi hết |
| **Manual pick only** | Chặn **Auto** và việc chạy ngầm trên key này (đặt tên chat, tóm tắt nguồn, viết lại câu tìm kiếm, subagent bạn không yêu cầu). Bật |
| **Daily token limit** | Input không cache + output mỗi ngày (500.000). Tới 100% thì yêu cầu kế tiếp hỏi **Allow once** hoặc dừng; 0 hay tắt công tắc = không giới hạn |
| **Default Agent limits** | Số bước (25) và token (300.000) mà lượt agent trên key này bắt đầu với; 0 là bỏ giới hạn đó |
| **Large prompt confirmation** | Hỏi trước khi gửi một prompt lớn hơn mức này (80.000 token) |
| **Loop & burst guard** | Dừng vòng lặp mất kiểm soát khi quá nhiều yêu cầu mỗi phút (12) hoặc lỗi tool liên tiếp (4) |

**Unrestricted mode** (ô đỏ) tắt mọi giới hạn của key đó, sau một lời cảnh báo; khi ấy huy hiệu đỏ hiện ở mọi nơi dùng key. **Reset defaults** đặt lại các giá trị trên. Provider Local và Cloud không có các giới hạn này.
`,

  projects: `**Trev** dành cho việc dài với cùng tài liệu và cùng cách làm: một môn học, luận văn, một codebase. Trev gom **Instructions** (lời dặn chung), **Sources** (file nguồn) và các chat liên quan. Giống GPTs của ChatGPT hay Gem của Gemini.

![Trang Trev](help:project)

Tạo Trev bằng nút cạnh chữ **Trevs** trên thanh bên, hoặc **New Trev** ở trang **Trevs** (bấm chữ Trevs). Trang Trevs có ô tìm và sắp xếp; bấm icon trên thẻ để chọn emoji.

## Trang của một Trev

- **Phía trên:** tên và mô tả Trev (menu **…** để sửa hoặc xoá Trev; bấm icon để chọn emoji), nút **Run as agent** (mở lượt agent đọc Trev này, xem [Agent](/help/agent)), và ba nút tròn: **Cloud allowed / Local only** (công tắc, xem dưới), số **nguồn** kèm số token (bấm để xuống phần file; màu hổ phách khi quá nhiều để gửi nguyên văn) và **Instructions**.
- **Chats** (bên trái): các chat của Trev. Rê chuột vào một chat để đổi tên, xoá, hoặc tick nhiều chat để xoá cùng lúc.
- **Files** (bên phải): một cây gồm file nguồn của bạn và file AI tạo (in đậm). **Add** để thêm **Files**, một **Folder** hoặc **New folder**.
- **Ô chat** ở dưới cùng mở chat mới ngay trong Trev.

Trong chat của Trev, panel bên phải có ba tab:

![Panel bên cạnh của chat trong Trev](help:project-side)

| Tab | Nội dung |
|---|---|
| **Files** | File của Trev; bấm một file để đọc ngay trong panel (panel tự mở rộng để đọc, rồi thu lại). **Add or manage on the Trev page** để quay về trang Trev |
| **Info** | Context, skill và tool đã dùng, như chat thường |
| **Instructions** | Lời dặn của Trev, sửa ngay tại chỗ (**Edit**, **Save**) |

## Instructions

Bấm nút **Instructions** (hoặc **Add instructions**) trên trang Trev, hoặc tab **Instructions** trong chat Trev, để dặn AI cách làm việc trong **mọi chat của Trev**: vai trò, giọng văn, ngôn ngữ, điều cần tránh, cách trích nguồn.

> Ví dụ: "Bạn là cố vấn luận văn của tôi. Trả lời bằng tiếng Việt học thuật, nêu tên file nguồn khi dùng, nói rõ nếu nguồn không có thông tin."

## Sources

Bấm **Add** phía trên **Files** để thêm file hoặc cả **folder**, hoặc kéo thả vào danh sách file.

- Nhận PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text, Markdown, CSV, code, LaTeX và ảnh. Không đọc chữ trong bản scan (scan đọc được trong [Notebooks](/help/notebooks)); không nhận .doc/.xls/.ppt đời cũ.
- Tối đa 1000 file, 200 MB mỗi Trev. Folder giữ nguyên cấu trúc. Tự bỏ qua \`node_modules\`, \`.git\`, \`dist\`, \`build\`, \`.venv\`…
- Rê chuột vào file hay folder để đổi tên (gõ đường dẫn có folder để chuyển file). **Add → New folder** tạo folder.
- Nút nguồn ở phía trên cho biết số file và số token.

**Model đọc nguồn thế nào:** nguồn vừa trong **nửa context** của model (tối đa khoảng 100k token) thì được gửi nguyên văn kèm mỗi tin. Nhiều hơn thì model chỉ thấy danh sách file và tự tìm, tự mở bằng \`project_search\`, \`project_read\`, \`project_list\` (cần tool calling; luôn bật trong chat Trev). Ảnh: tối đa 10 ảnh với model có vision thì gửi kèm, nhiều hơn thì model tự mở khi cần.

## Created by AI

AI trong chat Trev có thể **lưu file mới**: script, Markdown, CSV, Word, Excel, PowerPoint, PDF ([AI tạo file](/help/files)).

- AI không bao giờ sửa hay xoá file **của bạn**: nhờ sửa thì nó tạo bản sao đã sửa cạnh bản gốc. File **do AI viết** thì khi sửa sẽ thành **phiên bản mới** (tối đa 50 bản mỗi file); AI có thể viết lại một phần (một slide, một sheet, một mục của văn bản) hoặc thay đúng một đoạn (HTML, code) mà không phải viết lại cả file.
- File AI tạo hiện **in đậm** trong cây Files. Lúc AI đang viết một văn bản, panel hiện bản nháp lớn dần.
- **Add** còn tạo file từ mẫu: **New document**, **New slides (Markdown)**, **New rich slides (HTML)**, **New spreadsheet** hoặc **New dashboard**. Chúng mở bằng cùng các trình sửa, và AI làm tiếp được.
- Tải script do AI viết (.bat, .ps1, .sh, .py, .js, .html…) thì app hỏi lại. **Đọc code trước khi chạy.**

## Xem và sửa một file

Bấm một file: nó mở cạnh khung chat (**Full screen artifact**: Ctrl + Shift + \\\\). Thanh của nó có:

- **Earlier / Later version** và **Version history**: xem lại các phiên bản, khôi phục một bản thành bản mới nhất. **Undo** đưa về bản trước lần sửa gần nhất.
- **Edit**: văn bản (.md, .docx, .pdf) mở ngay trong trình soạn ghi chú, có bảng (thêm, xoá hàng và cột, **Sort A→Z / Z→A**), checklist và **/Image**; file có công thức toán, HTML hay chú thích cuối trang thì mở dạng Markdown, vì trình soạn sẽ làm đổi chúng. Bảng tính mở thành **ô** (công thức tính như Excel hiện); slide mở thành **từng slide** để kéo đổi thứ tự, nhân bản hay xoá. **Lưu là tạo phiên bản mới** (Ctrl + S), và chỉ những khối bạn sửa mới khác đi.
- **Edit with AI**: bôi đen một phần trong bản xem rồi nói cần đổi gì; chat nhận phần đó cùng mục chứa nó. **Revise slide** làm như vậy cho slide đang xem.
- **Download** thành Word, PDF hoặc Markdown (slide và bảng tính tải dạng Markdown). **Present** (F) chiếu slide toàn màn hình, **N** hiện ghi chú người nói.

**Slide đẹp (.deck.html):** bấm một thành phần để chọn (bấm xuyên qua các khung bố cục flex/grid trong suốt tới đúng khối bên trong; bấm **↑ Parent** ở panel bên cạnh nếu muốn chọn khung bọc ngoài), kéo bằng 8 tay nắm quanh viền để đổi kích thước (\`Shift\` giữ tỉ lệ khi kéo góc, \`Alt\` tạm tắt bắt dính) kèm đường gióng căn lề/tâm giữa slide và các khối lân cận, HUD hiển thị tọa độ/kích thước trực tiếp và cơ chế co an toàn chặn tràn chữ/thẻ ra khỏi hộp. Dùng chuột kéo hoặc phím mũi tên để dời vị trí, **Delete** để xoá, **Esc** để bỏ chọn. Panel bên cạnh chỉnh vị trí, kích thước, cỡ chữ, đậm, nghiêng, căn lề, màu và độ trong, hoặc đưa thành phần về chỗ cũ; mọi lớp overlay chỉnh sửa được dọn sạch tự động trước khi lưu xuống HTML.

**Trang (.html):** chạy trong hộp cát không tải gì từ mạng (Chart.js, D3, Tailwind và React do app cung cấp). Một trang có thể giữ dữ liệu riêng, hỏi AI (hỏi bạn trước; 10 lần mỗi phút) và đọc một tool MCP (dashboard lấy số liệu kiểu này, hỏi bạn lần đầu). File \`.jsx\` và \`.tsx\` được app biên dịch. Khi script của trang lỗi, **Fix with AI** gửi lỗi vào chat.

## Chat trong Trev

- Chat Trev có địa chỉ riêng \`/trevs/…/chat/…\` và nằm dưới Trev của nó trên thanh bên; **Add or manage on the Trev page** ở tab Files để quay về trang Trev.
- Chat Trev **không đính kèm file**: kéo file vào ô chat là thêm vào Sources.
- Chat thường chuyển vào Trev được (menu **…** → **Move to Trev**), nhưng **không chuyển ra** hay sang Trev khác.
- **Xoá Trev là xoá luôn các chat bên trong.**

## Local only

Bật **Local only** thì chat của Trev chỉ dùng model local, và agent đọc Trev này cũng không được ra web. Dùng cho tài liệu riêng tư, xem [Riêng tư](/help/privacy).

## Mẹo

- Một Trev cho một đề tài; mỗi câu hỏi lớn một chat mới.
- Đặt tên file rõ ràng (\`chuong-2-solar.md\` hơn \`final2.md\`): AI chọn file theo tên.
`,

  notebooks: `**Notebook** là nơi học từ tài liệu của bạn, giống NotebookLM: thêm nguồn, hỏi đáp có trích dẫn, và để **Studio** làm flashcard, quiz, slide, podcast… từ chính các nguồn đó. Notebook tách riêng khỏi Trev.

Tạo notebook bằng nút cạnh chữ **Notebooks** trên thanh bên. Trang **Notebooks** liệt kê mọi notebook dạng thẻ (menu **⋮** để đổi tên, xoá; bấm icon để chọn emoji).

## Màn hình notebook

Mở một notebook thì thanh bên của app nhường chỗ cho ba cột:

- **Trái, Sources:** nguồn và ghi chú. Khi đang trong một chat, bên dưới có Context, Skills used, Tools used của chat đó.
- **Giữa:** chat của notebook.
- **Phải, Studio** (hoặc trình soạn ghi chú khi bạn mở một ghi chú).

Kéo mép cột để đổi độ rộng (bấm đúp để về mặc định); nút trên thanh trên ẩn hiện từng cột; logo ở góc trái đưa về chat thường. Cửa sổ hẹp thì Sources và Studio trượt đè lên chat.

## Sources

- **Add sources**, hoặc kéo thả vào cột hay vào ô chat: PDF, Word, PowerPoint, Excel, text, Markdown, ảnh… Tối đa 300 nguồn. Chat notebook không nhận đính kèm: thả file vào ô chat là thêm nguồn.
- **Tick** nguồn nào thì chat và Studio đọc nguồn đó; **Select all sources** chọn hoặc bỏ tất cả. Số bên phải là số token của nguồn.
- **Cỡ tối đa:** PDF 500 MB và 3.000 trang, file khác 50 MB. File được đọc lần lượt (dòng nguồn hiện *Reading*), nên thêm nhiều file lớn một lúc vẫn an toàn.
- **Ảnh** làm nguồn: chữ trong ảnh được OCR; ảnh không có chữ giữ nguyên làm ảnh. Model có vision tự mở được một trang PDF, slide hay ảnh để xem hình và công thức.
- **Ảnh trong tài liệu** được tách sẵn: bấm số trích dẫn sẽ thấy ảnh của đúng trang; AI có thể chèn ảnh vào câu trả lời. Với sơ đồ hoặc flowchart vẽ bằng shape/vector trên slide PDF, AI cũng có thể cắt đúng vùng đó để chèn thẳng vào câu trả lời.
- **PDF scan** và **PDF lỗi font** được OCR ngay trên máy (nhanh hơn khi có Tesseract cài sẵn, xem trong **Settings → Storage**), không tốn token. Dòng nguồn hiện *Reading scan 12/300*; tắt app thì lần sau đọc tiếp. **Tam giác vàng** nghĩa là có trang đọc kém: mở nguồn và bấm **Re-read with vision** để nhờ model vision đọc lại.
- **Create note** mở trình soạn ghi chú ở cột phải. Ghi chú cũng là một nguồn: tick thì chat đọc được.
- Nhờ AI "lưu thành ghi chú" thì nó tạo **ghi chú chưa tick** (để chat không đọc lại lời AI như tài liệu), cuối ghi chú có mục **Sources** liệt kê trích dẫn. Đọc thấy ổn thì tick.

## Tìm nguồn trên web

Ô ở đầu cột **Sources** (*Search the web for new sources*) tìm trang web và bài báo khoa học để thêm vào, bằng các engine trong **Manage → Tools → Web search** (xem [MCP](/help/mcp)):

- Chọn tìm gì: **Web**, **News** hay **Academic** (bài báo từ Semantic Scholar, arXiv, OpenAlex, Crossref và PubMed, kèm PDF mở nếu có; bài không có PDF mở thì chỉ lấy phần tóm tắt). Chọn cách tìm: **Search** tìm khoảng mười nguồn trong chưa tới một phút, dùng được với **Auto**; **Deep research** lên kế hoạch, tìm, đọc các trang rồi viết báo cáo, mất vài phút, dùng model chọn ở thanh trên.
- Việc tìm chạy ở nền. Xong thì hiện thẻ **Search complete!**: **Import** thêm những gì tìm được, hoặc bấm vào thẻ để mở **Discover sources** và tick những nguồn muốn thêm (cả báo cáo của Deep research, thành một ghi chú). Các lượt tìm đã gửi được liệt kê ở đó.
- Trang chỉ có menu hay trang đăng nhập, trang trùng nội dung với trang khác hoặc với nguồn đã có đều bị bỏ qua. PDF được thêm dưới dạng file, trang web dưới dạng văn bản. Trang chặn việc đọc hoặc gần như không có chữ thì lấy phần chữ mà engine (Tavily, Exa) trả về, có ghi rõ ở đầu nguồn; không có phần đó thì trang dựng bằng JavaScript được mở ẩn trong Chromium của app để lấy chữ.
- Hộp **Add sources** cũng có ô này, kèm **Suggest searches** (model đọc tên các nguồn rồi gợi ý tìm phần còn thiếu; hỏi trước khi gửi lên cloud), cùng file, link website và văn bản dán vào.
- Hoặc hỏi trong chat: "tìm thêm nguồn về cache coherence". Các trang hiện dưới câu trả lời để tick và import; chưa tick thì chưa thêm gì.
- **Xuất trích dẫn (BibTeX / APA 7th):** nguồn học thuật và trang web nhập về giữ lại metadata (\`authors\`, \`year\`, \`venue\`, \`doi\`, \`arxiv\`, \`title\`, \`url\`). Bấm biểu tượng dấu ngoặc kép trên đầu cột **Sources** để mở **Export Citations** (chọn định dạng **BibTeX \`.bib\`** hoặc **APA 7th**, lọc theo nguồn học thuật / đã tick / tất cả, sao chép hoặc tải file), hoặc dùng nút copy BibTeX/APA nhanh ngay khi mở nguồn trong **SourceView**.
- Ở chế độ Local only thì không tìm trên web.

## Ghi chú

![Ghi chú mở cạnh chat](help:note)

Trình soạn ghi chú viết như một tài liệu, bên dưới vẫn lưu ghi chú dạng Markdown. Gõ tới đâu lưu tới đó (*Saving… / Saved*; **Not saved · Retry** nếu lưu lỗi).

- **Gõ \`/\`** ở đầu dòng hoặc sau dấu cách để chèn khối: tiêu đề 1–3, danh sách gạch đầu dòng hoặc đánh số, trích dẫn, khối code, đường kẻ. **↑ ↓** để chọn, **Enter** để chèn, **Esc** để đóng.
- **Phím tắt Markdown** tự thành định dạng khi gõ: \`#\` tiêu đề, \`**đậm**\`, \`-\` danh sách, \`>\` trích dẫn.
- **Bôi đen chữ** hiện thanh công cụ nhỏ: tiêu đề, đậm, nghiêng, gạch ngang, code, link, danh sách, trích dẫn, xoá định dạng.
- **Nhãn trích dẫn:** \`[n]\` trong bài thành một nhãn bấm được khi danh sách ở cuối ghi chú có tên nguồn (\`- [1] chuong-2.pdf, p. 14\`). Bấm vào để xem đoạn trích, kèm **Open PDF at page 14**. Ghi chú AI lưu đều viết theo cách này.
- **Source** (góc trên phải) hiện Markdown gốc, có **Ctrl + B / I / K** và danh sách tự nối khi **Enter**; **Draft** để quay lại. Tiêu đề là ô trên cùng; **Enter** ở đó nhảy xuống phần nội dung. Thùng rác xoá ghi chú.

## Hỏi đáp có trích dẫn

- Mỗi câu hỏi chỉ gửi **các đoạn khớp** từ nguồn đã tick, rẻ hơn nhiều so với gửi nguyên văn. Khi cần, AI tự tìm thêm (\`source_search\`) và đọc (\`source_read\`).
- Đoạn được chọn theo **từ khoá**; bật [Embedding](/help/embedding) thì theo cả **nghĩa** (hỏi tiếng Việt vẫn ra sách tiếng Anh).
- AI ghi **[n]** sau mỗi ý lấy từ nguồn. Bấm **[n]** để xem đoạn trích, tên nguồn, số trang; PDF mở đúng trang. Phần AI tự đọc cũng được trích chi tiết: mỗi trang PDF một [n], nguồn khác thì mỗi đoạn (khoảng 2.000 ký tự, kèm tiêu đề) một [n].
- **Kiểm trích dẫn:** số không khớp đoạn nào bị gạch đỏ. **[n]? màu hổ phách** nghĩa là câu đó gần như không khớp đoạn nó trích; hộp đoạn trích ghi rõ và gợi ý đoạn khớp hơn nếu có. Câu trả lời không trích nguồn nào có khung vàng báo.
- **Check citations** dưới câu trả lời: model đang chọn ở thanh trên đọc từng câu có trích [n] cùng các đoạn nó trích, rồi liệt kê những câu mà đoạn nguồn không chứng minh được, kèm lý do. Việc này đi qua model đó (model cloud sẽ hỏi trước, không dùng được Auto), câu trả lời giữ nguyên; **Check again** kiểm lại.
- **Search first on:** app không gửi kèm đoạn nào, AI phải tự tìm trước. Ít token hơn nhưng thêm một bước; hỏi đúng tên ("bài 3.16", "định lý Bayes") là tìm tốt nhất.
- Chat notebook chỉ bám sát tài liệu nguồn: không dùng máy chủ MCP, và chỉ nạp skill khi bạn gọi rõ bằng \`/tên-skill\` (bật **Tools** cho phép skill đó đọc thêm file đi kèm).

![Check citations tìm ra một câu mà đoạn nguồn không chứng minh được](help:cite-check)

## /tutor: gia sư vấn đáp theo tài liệu

Gõ **/tutor** (có thể kèm chủ đề, ví dụ \`/tutor chương 2 bộ nhớ đệm\`) ở đầu tin nhắn trong chat notebook để học từng bước thay vì đọc bài giảng dài:

- AI chia chủ đề thành 4–10 kỹ năng con (mức 0–5), hỏi 3–5 câu chẩn đoán đầu vào mà không tiết lộ đáp án, rồi vẽ **bản đồ kỹ năng** cập nhật theo tiến độ.
- Mỗi lượt chỉ hỏi **một câu** bám chặt các nguồn đã tick, có trích dẫn **[n]**. Trả lời sai thì AI hỏi gợi mở hẹp hơn trước; chỉ giải thích thẳng sau 2–3 lần thử sai, xen kẽ ôn lại kiến thức cũ và chốt bằng bài kiểm tra tổng hợp cuối buổi.
- Lúc nào cũng có thể nhắn: \`show progress\`, \`harder\` / \`easier\`, \`just tell me\`, \`save state\` (lưu ghi chú để buổi sau học tiếp bằng \`resume from: …\`), hoặc \`stop tutoring\`.

## /guide: tự giải từng bước một bài

Khi chỉ cần giải một bài, không cần cả buổi học, gõ **/guide** kèm bài hoặc câu hỏi (ví dụ \`/guide bài 2.3\`):

- Bài có một đáp án: AI đưa định nghĩa hay quy tắc cần dùng (có **[n]**) rồi hỏi bước đầu tiên, không lộ đáp án. Chủ đề rộng: AI tóm tắt ngắn và cho chọn 2–3 hướng. Hỏi một định nghĩa hay công thức: AI trả lời luôn.
- Mỗi lượt chỉ hỏi **một câu** về bước tiếp theo. Sai 2–3 lần ở cùng một bước, hoặc khi bạn nói mình bí, AI đưa đáp án bước đó kèm lý do.
- Giải xong, AI tóm tắt cách làm và cho một bài tương tự để tự làm. Nhắn \`just tell me\` để xem lời giải đầy đủ, \`stop guiding\` để quay lại hỏi đáp thường.

## Tóm tắt sẵn và Overview

Câu hỏi bao quát cả cuốn khó trả lời từ vài đoạn trích. Với nguồn lớn:

1. Chọn model trong khung chat (không dùng **Auto**), bấm **Prepare summaries** dưới danh sách nguồn. App tóm tắt từng phần **một lần** rồi lưu (dòng nguồn hiện *Summarizing 3/12*).
2. Bật **Overview on** dưới ô chat: AI trả lời từ bản tóm tắt. Tắt khi hỏi chi tiết.
3. Nút sách cạnh nguồn mở bản tóm tắt. Sửa nguồn thì bản tóm tắt bị đánh dấu là cũ.

Studio và Agent cũng dùng các bản tóm tắt này.

## Studio

Studio làm tài liệu học từ các nguồn đã tick, bằng model đang chọn trong khung chat.

| Loại | Kết quả |
|---|---|
| **Study guide** | Bài học chia phần: cần nắm gì, ví dụ, dễ nhầm, câu **Test yourself**. **Got it** đánh dấu đã học, **Quiz me in the chat** nhờ AI hỏi thêm. Làm kèm được Summary, Key points, FAQ, Data table |
| **Flashcards** | Thẻ lật, đánh dấu biết hay chưa, tính điểm; sửa, thêm, xoá, xáo |
| **Quiz** | Từng câu (trắc nghiệm, chọn nhiều, điền khuyết, ghép cặp), có gợi ý, giải thích và phím tắt; **Explain** hỏi tiếp trong chat; làm lại câu sai hoặc bỏ qua. Thoát ra vẫn làm tiếp được. **Extend mode**: câu hỏi mới phát triển từ nguồn |
| **Mind map** | Mở gập từng nhánh, kéo, **Ctrl + cuộn** để zoom; tải SVG/PNG; dấu **?** để hỏi về một ý |
| **Slides** | Xem từng trang (\`←\`/\`→\`) kèm ghi chú người nói và LaTeX; chọn **Visual style** (10 kiểu: Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint, Chalk — hoặc Auto), **Format** (Standard; **Presenter**: ít chữ, phần giải thích nằm trong ghi chú, để thuyết trình; **Detailed**: câu đầy đủ, để tự đọc) và **Pictures** (Default tối đa 6 / More tối đa 12): hỗ trợ nhúng hình thật tách từ PDF/Word/PPTX hoặc nguồn là ảnh, chọn theo chú thích và hiện đủ không cắt mép, và dùng vision tự nhận diện tọa độ để crop gọn sơ đồ/flowchart vẽ bằng shape trên trang PDF (fallback qua **Vision OCR** nếu model chính không có vision) ngay cả khi chưa chọn model **Image**; **Revise slide** viết lại riêng slide đang xem theo yêu cầu ("ngắn hơn", "thành bảng so sánh A và B", hỗ trợ gắn/đổi ảnh thật từ nguồn) bằng model đã tạo deck, **Undo** để trả lại như cũ; đổi style sau khi tạo ngay trên thanh công cụ (ảnh giữ kiểu cũ); **Present** (hoặc **F**) trình chiếu toàn màn hình, Space hoặc bấm chuột sang slide tiếp, Esc để thoát; tải PDF, PNG hoặc .zip. **Review the slides first** (trong More options) dừng lại khi chữ vừa viết xong: mục đó ghi *waiting for your review*, **Review** mở slide dạng Markdown (mỗi dòng \`##\` là một slide, \`Note:\` là lời người nói) để sửa, rồi **Make it** mới vẽ ảnh |
| **Infographic** | Một poster dài kết hợp bố cục riêng và thẻ AntV bằng chính font của app (nhúng sẵn trong file SVG/PNG tải về), theo 10 style của slide hoặc Auto (Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint, Chalk), đổi được sau khi tạo trên thanh công cụ; **Detail level** Concise / Standard / Detailed (gọn / vừa / chi tiết) và **Aspect ratio** **Portrait / Landscape (16:9) / Square (1:1)** chọn được cả lúc tạo lẫn trực tiếp trên thanh công cụ; có nút **Revise** ngay trên thanh công cụ để chỉnh nội dung (giữ style và trích dẫn, kèm **Undo** một bước). Rê chuột vào dấu **!** màu vàng để xem đoạn trích chưa đối chiếu được |
| **Podcast** | 6 định dạng: **Deep Dive** (2–4 người), **Brief** (1 người), **Critique** (2–3), **Debate** (2–4), **Talk Show** (2–4), **Lesson** (1–2 giáo viên); chọn **Voices** cho từng người hoặc Automatic; ngắn ~3 phút, vừa ~6, dài ~11. Sóng âm để tua, tốc độ 0,5×–2×, kịch bản tô sáng câu đang đọc |
| **Video** | Slide có thuyết minh thành file **MP4** kết thúc bằng cảnh logo, hỗ trợ nhúng ảnh/sơ đồ thật từ nguồn (tự crop sơ đồ PDF bằng vision) lẫn ảnh vẽ. Chọn **Visual style** (10 kiểu hoặc Auto), **Pictures** (Default / More), giọng **Narrator** và **Length** (Brief ~1 phút, ngắn ~3–4 phút, vừa ~5 phút, dài ~8–9 phút); các slide chuyển cảnh mờ dần sang nhau. Thanh chọn slide ngay dưới trình phát đồng bộ theo thời gian phát và có **Revise slide** (chỉ thu lại voice cho slide vừa sửa rồi dựng lại MP4, kèm **Undo** khôi phục cả slide lẫn audio cũ). **Review the slides first** cho bạn sửa slide và lời thuyết minh trước khi vẽ ảnh và thu giọng. Phím Space/K, ←/→ (±10 giây), F, C (phụ đề) |
| **Compare table** | Mỗi nguồn một hàng (tối đa 20), mỗi câu hỏi một cột (2–8 cột, hoặc **Suggest columns**). Đọc trước 3 nguồn để bạn xem các cột có ổn không, rồi **Run all**. Bấm một ô để xem đoạn nguồn mà câu trả lời dựa vào. Với PDF và model xem được ảnh, tối đa 4 trang có bảng hoặc hình được gửi kèm dưới dạng ảnh (tốn thêm token); số chỉ đọc được từ ảnh thì ô có dấu cảnh báo và số trang để bạn đối chiếu. Nút sắp xếp của mỗi cột chia các câu trả lời thành **Agree**, **May conflict**, **Different conditions** và **Only one source**, các đoạn nguồn đặt cạnh nhau. **Columns** sửa cột, **Add** thêm nguồn; xuất **CSV**, **Markdown** hoặc **Save as note** |
| **Research report** | Một câu hỏi nghiên cứu (**Suggest questions** đọc các nguồn đã chọn), một kiểu (**Briefing**, **Literature review**, **Compare the sources**, **Custom**) và mức **Detail**: **Standard**, **Detailed** hoặc **Interactive** (biểu đồ, bảng ngay trong bài, kèm gợi ý sơ đồ tư duy, quiz hay flashcard ở chỗ cần). **Suggest outline** đưa ra 2–10 mục để sửa, rồi **Write the report**: mỗi mục viết từ các đoạn nguồn gần nhất, trích dẫn được đối chiếu, trình bày như một tài liệu có mục lục, đề mục đánh số và danh sách nguồn. Báo cáo lưu thành ghi chú chưa tick (**Open note**); mục nào lỗi thì viết lại được |

Các ô được chia nhóm **Study**, **Present** và **Analyse**; danh sách những gì đã tạo có bộ lọc theo loại, và thẻ Studio trong chat hay báo cáo thu gọn được.

Bấm một loại để mở hộp tuỳ chọn: số lượng (**Fewer / Standard / More**) hoặc **Length** (podcast và video), **Format / Voices**, **Visual style / Poster style / Pictures / Aspect ratio** (Portrait, Landscape 16:9, Square 1:1 cho Infographic), độ khó, ngôn ngữ, **Thinking** (Off / Low / Medium / High; mặc định Low, bật Extend mode tự chuyển sang Medium), nguồn dùng, ô **Focus** ("chỉ chương về bộ nhớ"), **Also add** (chỉ Study guide). Kết quả chạy nền.

**Review the slides first** (slide và video, trong More options) dừng lại khi chữ vừa viết xong. Bấm **Review** trên mục đó, sửa slide và ghi chú, rồi **Make it**: lúc đó mới vẽ ảnh và thu giọng.

![Duyệt slide trước khi vẽ ảnh](help:outline-review)

**Nhờ trong chat cũng được:** "tạo 20 flashcard khó về chương 2", "quiz extend mode chương 3". AI gửi yêu cầu sang Studio với đủ các tuỳ chọn trên; kết quả hiện **ngay trong chat** (quiz và flashcard làm tại chỗ, podcast nghe tại chỗ) và trong cột Studio.

- Mỗi thẻ, câu hỏi, dòng báo cáo kèm **đoạn trích** được kiểm lại trong nguồn; không tìm thấy thì có cảnh báo vàng.
- Mỗi mục ghi model, số token và chi phí (theo giá của model; có **~** khi là ước tính), và đầu danh sách cộng tổng cho notebook. Mục bị lỗi có nút **Try again**.
- Menu **⋮**: **Rename**, **Prompt and sources**, **Record again** cho podcast, video, và **Delete** (**Stop and delete** khi đang tạo).
- **Xuất file** không tốn token: Markdown, Word, PDF, Excel, CSV, PNG, MP4 tuỳ loại ([AI tạo file](/help/files)).

### Podcast, video và giọng đọc

- Chọn model đọc ở **Roles → Voice**. **edge-tts** của 9Router miễn phí, có Hoài My (nữ) và Nam Minh (nam). Gemini TTS có 30 giọng. **⋯ → Test** để nghe thử.
- Cần key riêng? Ở vai trò Embedding, Image, Voice chọn **Add a sub provider…**: đặt tên, chọn **OpenAI-compatible** hoặc **Google SDK**, nhập địa chỉ và key.
- AI viết kịch bản trước rồi đọc từng câu (*Recording 12/40*). Lỗi giữa chừng hay chưa chọn giọng thì kịch bản vẫn giữ: menu **⋮** → **Record again**.
- Video: đọc xong, app tự làm MP4 (*Making the video…*, khoảng 10–20 giây) bằng trình duyệt riêng của app chạy ngầm (Chromium, khoảng 200 MB, chỉ tải khi bạn đồng ý: app hỏi lần đầu cần tới, hoặc **Settings → Storage**). Khi chưa có nó thì video không có cảnh logo cuối.
- Chỉ notebook có giọng đọc. Model đọc cloud nhận từng câu kịch bản; Local only chặn nó.

### Làm kèm trong Study guide

Dòng **Also add** có 4 ô (mặc định tắt). Phần nào tick thì được làm **trong cùng một lần gọi** và thành một tab:

| Tab | Nội dung |
|---|---|
| **Summary** | 3–5 phần, đọc bằng **Previous / Next** |
| **Key points** | 5–12 ý phải nhớ; tick ý đã nhớ, **Review one by one** |
| **FAQ** | 6–10 câu bấm để mở, có ô tìm, **Ask more** |
| **Data table** | Một bảng hợp nội dung; xem dạng **Table / Cards / Chart** |

Nguồn chỉ gửi một lần nên làm kèm rẻ hơn nhiều so với làm riêng. Xem và bấm thử giao diện thật ở [Thư viện giao diện thông minh](/help/ui-gallery).

### Studio tốn bao nhiêu

Mỗi kết quả gửi tối đa khoảng **12.000 token** nguồn cộng phần model viết; trả sai định dạng thì thử lại tối đa 3 lần. **Study guide** và **Video** gửi tới **30.000 token** với nguồn lớn chưa tóm tắt; có bản tóm tắt thì về 12.000.

- Chọn **model nhỏ, nhanh**: Studio sắp xếp nội dung có sẵn, model nhỏ làm tốt.
- **Chỉ tick nguồn cần** và điền **Focus**; chọn **Fewer** khi không cần nhiều.
- Bấm thẳng nút Studio rẻ hơn nhờ qua chat (chat tốn thêm một lượt).
- Làm liên tiếp nhiều loại từ cùng nguồn được giá **cache** ở OpenAI, Gemini, DeepSeek.
- Lọc *What for = Studio* ở trang **Usage** để thấy model nào tốn bất thường.

## Mẹo

- Một notebook cho một môn; đặt tên nguồn rõ ràng vì trích dẫn ghi theo tên.
- Hỏi chi tiết thì tắt Overview; hỏi tổng quan thì tóm tắt sẵn rồi bật Overview.
- Luôn bấm **[n]** để kiểm câu quan trọng.
`,

  agent: `**Agent** tự làm một việc qua nhiều bước rồi báo đã làm gì. Nó đọc và tìm trong file, sửa hay tạo file trong một folder, chạy lệnh để biên dịch và chạy thử, đọc web, làm việc với notebook, hoặc làm ngay trong app (tra Help, xem MCP và skill).

Ví dụ:

- "Đọc main.cpp, tìm lỗi, sửa rồi biên dịch chạy thử."
- "Chạy dev server, chụp trang chủ và sửa chỗ vỡ bố cục."
- "Xem tôi đang học tới đâu trong các notebook và viết lộ trình học tiếp."
- "Thêm các PDF trong folder này vào notebook Kiến trúc máy tính rồi làm quiz chương 2."

## Giao việc

![Trang Agent](help:agent)

Chuyển sang **Code** (Agent) ở đầu thanh bên (hoặc nhấn **Alt + 2**). Lúc này thanh bên chỉ hiện các lượt chạy gom theo từng project (hoặc *No project*) thay cho Trev, notebook và chat; **+** cạnh một nhóm mở lượt mới trong project đó, **New task** mở trang trống.

Trang bày như một chat mới: lời chào ở giữa, ô nhập ở dưới cùng, giữa là hai thẻ.

1. **Nơi làm việc** (thẻ đầu): 2 project gần nhất (project đang chọn luôn có mặt) và **Conversation (No project)** để làm trong app. Bấm để chọn; cây bút cạnh project để sửa tên và thư mục. Mọi project cũng có trong ô chọn ở dải trên ô nhập. **New project** đặt tên project và chọn **một hoặc nhiều thư mục trên máy**. Agent chỉ đọc và sửa **trong** các thư mục đó (không đụng \`.git\`, không đụng folder dữ liệu của app).
2. **Hàng cuối của thẻ:** **Notebooks** (công tắc): ở lượt chạy có folder, giữ nút này **tắt** khi code để bỏ bớt tool notebook, tiết kiệm token và giữ prompt cache ấm; bật **lên** khi cần agent đọc hoặc sửa notebook (ghi chú, tick nguồn, Studio, notebook mới). Lượt **Conversation (No project)** vẫn dùng được notebook khi bạn có notebook. Ô chọn **Trev** cho agent đọc thêm file và Instructions của một Trev. **Settings** mở **Run settings** (dưới đây); có chấm trên nút nghĩa là có mục khác mặc định.
3. **Thẻ thứ hai:** việc gợi ý để bắt đầu. Đã chọn project thì là việc **Code** (giải thích, dạy code, thêm tính năng viết test trước, tìm lỗi, xem lại thay đổi); chưa chọn thì là ba việc **Study**, xem dưới.
4. Gõ việc vào ô rồi **Enter**. Mỗi việc thành một lượt ở thanh bên, nằm dưới project của nó; mở một lượt để theo dõi, trả lời hoặc Undo.

Trang nhớ project và lựa chọn của lần trước.

## Approval và Run settings

**Approval** chọn ngay trong ô nhập (trước khi chạy): **Ask before each change** hỏi trước mỗi lần sửa và mỗi lệnh; **Ask only for commands** tự sửa file, ghi chú, chỉ hỏi lệnh và mục Studio; **Never ask** không hỏi gì (hiện màu đỏ). Lệnh Git chỉ đọc (\`git status\`, \`diff\`, \`log\`, \`show\`, \`blame\`…) không bao giờ hỏi, trừ khi config của repo có thể chạy chương trình. Lệnh nguy hiểm (xoá cả thư mục, đụng ra ngoài project, bỏ phần chưa commit hay lịch sử Git, đổi hệ thống, gửi dữ liệu ra ngoài) luôn hỏi dù mức duyệt hay nút **Always** cho chạy; app nhận ra bằng luật có sẵn nên không phải chờ model. Trong lúc AI chạy, mức duyệt, mức suy luận và mốc **Auto-compact** bị khoá; bấm **Stop** nếu cần đổi.

**Run settings** (nút **Settings** trên thẻ) giữ phần còn lại, cho các lượt chạy sau từ trang này:

| Mục | Ý nghĩa |
|---|---|
| **Models** | Model **Plan** (lập kế hoạch 2 pha — chỉ kích hoạt trong chế độ Agent — & gỡ lỗi, kèm **Planning effort** độc lập với Execute effort), **Subagents** và model **Browser** tuỳ chọn (cho subagent kiểm tra giao diện) mà lượt chạy dùng, kèm **Configure in Models** (**Manage → Roles → Agent**); chat local tự bỏ qua mặc định cloud |
| **Limits** | **Steps** (tối đa 100), **Tokens** (từ 10.000, không tính cache), **Money** ($). Để trống hoặc 0 là **không giới hạn**. Chạm giới hạn thì agent dừng và tóm tắt |
| **Progress notes** | Trước mỗi nhóm bước, agent nói một dòng nó sắp làm gì. Không dùng với model chạy trên máy (Ollama, llama.cpp): model nhỏ được phép viết thì hay quên gọi tool |
| **Worktree** | Với folder project là kho Git: lượt chạy làm trong một **git worktree** riêng, trên nhánh mới đặt theo tên task (tiền tố mặc định \`trev/\`), tách từ nhánh bạn chọn cho từng folder (nhánh đang checkout, một nhánh local khác, hoặc nhánh mặc định của origin). Bản checkout của bạn giữ nguyên; Undo và tab Files làm việc trong worktree. File \`.worktreeinclude\` liệt kê các file bị ignore cần chép vào (như \`.env\`). Xoá chat thì phần còn lại được commit thành WIP trên nhánh và worktree bị gỡ |

## Trong lúc chạy

- Mỗi bước là một dòng ("Read main.cpp", "Edited main.cpp **+3 −1**", "Deleted …", "Moved …", "Ran g++ …"); bấm để xem tham số và kết quả. Agent có thể sửa nhiều đoạn không chồng chéo cùng lúc trong một file (\`ws_edit\` với \`edits\`), xoá file (\`ws_delete\`) và di chuyển/đổi tên (\`ws_move\`).
- **Cần duyệt:** thẻ hiện trên ô chat với **Allow** (lần này), **Always allow** (nhớ loại việc đó), **Deny**, hoặc gõ vào dòng cuối để bảo làm cách khác. Bấm hoặc nhấn phím số, rồi **Confirm**.
- **Cần hỏi bạn:** thẻ câu hỏi (tối đa 4 câu, có lựa chọn và dòng **Other**). **Skip** bỏ một câu, **Continue** gửi tất cả.
- Đang chờ bạn thì nút **Code** có **chấm vàng**, lượt đó ở thanh bên có vòng xoay tới khi bạn trả lời; lượt đang chạy trong folder gập hoặc ở chế độ kia sẽ hiện biểu tượng đang chạy.
- **Gõ thêm trong lúc chạy:** **Enter** đưa tin vào hàng chờ (tối đa 5), gửi thành tin mới khi lượt chạy xong. **Ctrl + Enter** nói ngay với agent: khoá gọn phần việc đang chạy phía trên thành lượt riêng, hiện ngay tin của bạn thành bong bóng chat bình thường kèm lượt trả lời mới bên dưới để agent đọc trước bước kế tiếp (vẫn giữ nguyên tổng token/USD của run và thẻ duyệt tool). Ở tin đang chờ, → gửi ngay, bút chì lấy lại để sửa, thùng rác bỏ đi.
- **Stop** dừng lượt. **Continue** (trên khung chat) chạy tiếp, cả khi app khởi động lại giữa lượt.
- Agent tự kiểm: sửa code thì phải chạy thử trước khi báo xong; dự án có lệnh kiểm riêng (script \`test\`, \`build\`, \`typecheck\`, \`lint\`, pytest, cargo, go…) thì phải có một lệnh trong đó chạy qua, báo xong mà chưa qua thì câu trả lời có dòng **Not checked: …**. Viết ghi chú notebook thì phải đối chiếu lại với nguồn.
- **Tự compact:** lượt dài thì bỏ bớt kết quả cũ, rồi tóm tắt nếu vẫn quá dài; chat hiện mốc **Agent compacted the conversation**. Tin cũ chỉ mờ đi, không bị xoá.

Dải trên khung chat của lượt chạy ghi tên folder, nút **Browser**, nút **Undo last run** và **Continue** khi cần. Menu **+** của khung chat giữ **mẫu task**: **Save as a task template** lưu chữ đang có trong khung, chọn một mẫu thì chữ của nó được điền lại (dấu × bên cạnh để xoá mẫu). Panel bên phải có bảy tab (tám tab khi có **Git**), hiện thành một hàng icon (tab đang mở hiện tên):

Hàng trên cùng của panel giữ **Plan**, **Files**, **Terminal** và **Browser**; các tab khác nằm trong menu **…**. Khi đang mở trình duyệt, hàng này ẩn đi để trang rộng hơn: mọi tab nằm trong nút ô lưới ở cuối dải tab của trình duyệt.

| Tab | Nội dung |
|---|---|
| **Plan** | Danh sách việc của agent, tick dần |
| **Files** | File đã đổi, diff, Undo, cây folder |
| **Instructions** | File luật agent theo trong từng folder: AGENTS.md, không có thì AGENT.md, rồi CLAUDE.md. Đọc ngay tại đây, mở trong Files, hoặc nhờ **/init** viết |
| **Commands** | Lệnh đang chạy ngầm (dev server, watcher) với output trực tiếp và nút **Stop**, rồi các lệnh đã chạy, mã thoát, output; lệnh đã xong có thể xoá khỏi danh sách |
| **Terminal** | Shell tương tác (PTY) ngay trong thư mục dự án, mở được nhiều tab với **Copy output** và **+ New terminal** để bạn tự gõ lệnh song song với agent |
| **Subagents** | Agent có subagent khi tin nhắn của bạn bảo nó dùng ("dùng subagent", "use subagents"; tin nhắn chỉ lấy subagent làm chủ đề, như "làm tính năng subagent cho harness", không tính khi đã đặt model Decision), khi tin nhắn gọi tên Subagent model ("cho DeepSeek code phần client", trừ khi model của lượt chạy cũng cùng họ đó), khi chạy kiểm tra giao diện/web/game (\`mode: "browser"\` — tự bật nóng \`sub_agent\` kể cả khi nhắn xen bằng **Ctrl + Enter** hay đang bật **Manual pick only**; mặc định giao cho subagent riêng ở context độc lập, dùng model **Browser** nếu đã ghim hoặc fallback thẳng về **model thực thi** đang chạy), và luôn có ở **Ultracode**. Agent giao việc đọc, giao việc kiểm tra giao diện trực tiếp lên tab **Browser**, hoặc giao việc sửa cho subagent: khi đó nó sửa file và chạy lệnh chỉ trong vùng/thư mục được giao, có khoá ghi theo file và đi qua cùng thẻ duyệt (gắn nhãn \`[tên helper]\`), kèm nhãn **Changes files**. Subagent không sửa gì nếu agent không giao việc sửa. Subagent thường dùng **Subagent model** đặt ở Roles → Agent (để model rẻ hoặc miễn phí làm việc, còn model của lượt chạy lên kế hoạch và kiểm tra; đặt nhiều model bằng **Add as another one** thì agent chọn một cho mỗi việc), nếu không đặt thì dùng model của lượt chạy, thấp hơn một mức effort khi đọc, giữ nguyên khi sửa; riêng \`mode: "browser"\` dùng model **Browser** nếu đã ghim, còn không sẽ fallback thẳng về model thực thi của lượt chạy; danh sách model cấu hình dùng ID gắn theo provider để model trùng tên ở các provider khác nhau không bị gọi nhầm, và trang của subagent hiện model của lượt chạy là **Parent**, kèm logo; ghi tên model trong tin nhắn ("dùng gemini flash cho subagent") thì agent chạy chúng bằng model đó, ở bất kỳ provider nào bạn được dùng. Mỗi subagent mở thành một tab ở dải trên khung chat; riêng subagent \`browser\` phát trực tiếp lên tab **Browser** và bung sẵn từng bước, ghi chú + ảnh thu nhỏ ngay trong khung chat. Subagent làm việc ngầm trong lúc agent tiếp tục các việc độc lập khác; khi không còn việc gì (hoặc agent định kết thúc sớm), nó tạm chờ gọn gàng (\`sub_agent_wait\`) tới khi có báo cáo — hoặc tỉnh dậy ngay nếu bạn gửi tin bằng **Ctrl + Enter**. Subagent đã báo cáo có thể được agent **giao thêm việc**: nó vẫn nhớ những gì đã đọc, và các việc hiện thành một cuộc trò chuyện (việc dài được thu gọn, **Show all** để mở). Agent hoặc bạn có thể đóng và xoá các subagent cũ hoặc bị lỗi (subagent đã đóng gom vào **Closed by the agent**); **Stop this subagent** ở trang của nó hiện **Stopping…** và huỷ ngay lập tức (kể cả bước đang chờ duyệt) trong khi lượt chạy vẫn tiếp tục. Mỗi dòng và trang hiện token, tiền theo giá model của chính nó, tỉ lệ cache hit cùng trạng thái ấm của cache, và context đầy bao nhiêu. Phiên subagent được lưu trong SQLite nên vẫn giao thêm việc được sau khi app khởi động lại (dọn bất cứ lúc nào ở **Settings → Storage**) |
| **Git** | Dùng được cả trong **worktree** lẫn bất kỳ folder **kho Git thường** nào: số dòng thêm, bớt và các file đã đổi (hiển thị cả trạng thái detached HEAD nếu có), **Commit all** (app soạn sẵn message), **Push**, **Create PR** (bằng GitHub CLI, hoặc mở trang của GitHub khi không có) và **Squash into** nhánh gốc khi đang ở trong worktree (gộp thành một commit; có xung đột thì không đổi gì). Chỉ bạn bấm được những nút này: push, \`gh pr\`, \`reset --hard\`, \`clean\` và \`branch -D\` do agent chạy luôn hỏi, không có **Always** |
| **Cost** | Token, tỉ lệ prompt-cache hit, tiền tiết kiệm ước tính, trạng thái ấm của cache và tiền tổng của từng lượt (mặc định ở bảng Run và tab Info), thêm mục dropdown **Cost by role** đóng sẵn tách số request, input/cached, output và USD giữa **Planner**, **Execute** và **Subagents**, giới hạn, và **Export report (Markdown)**: các task, bước đã làm, câu trả lời và file đã đổi trong một file |
| **Info** | Như panel của chat thường, kèm trạng thái tin cậy và nút bật tắt khi thư mục có \`.trev/hooks.json\` |

## Xem lại thay đổi: tab Files

- Danh sách file khác với lúc trước một lượt: **U** (mới), **M** (đã sửa), **D** (đã xoá), kèm số dòng thêm, bớt. Dòng đầu ghi tổng, ví dụ "4 files changed +8 −4".
- Ô chọn đổi mốc so sánh: **All runs**, **Since run 2**… Danh sách đang hiện là những gì **Undo all** sẽ hoàn tác, trừ file bạn tự sửa (Undo giữ lại các file đó). **Only run 2** (khi còn lượt sau) chỉ hoàn tác riêng lượt đó: file mà lượt sau hoặc bạn đã sửa lại thì được giữ.
- Lấy từ ảnh chụp Git nên có cả file do **lệnh** tạo, sửa, xoá. Tự làm mới mỗi 5 giây khi lượt đang chạy.
- **Bấm một file** để mở hộp review: đường dẫn theo thư mục, tab **Changes** (diff đỏ/xanh có số dòng), tab **File** (file như hiện giờ; Markdown được trình bày, ảnh hiện đúng ảnh), nút **Undo this file**.
- **Cây folder** bên dưới có ô lọc: lọc theo tên file, và từ 2 chữ trở lên thì tìm cả các dòng trong file (**In files**, tối đa 100 dòng; bấm một dòng để mở file đó). Trong cây, file đã đổi được tô màu kèm U/M/D, file đã xoá bị gạch, folder chứa file đã đổi có chấm. Rê chuột vào file \`.html\` hay \`.svg\` sẽ hiện nút quả cầu để mở thẳng trong trình duyệt của lượt chạy. Folder như \`node_modules\` hiện tên nhưng không mở.

## Undo

- Trước mỗi lượt, app chụp folder bằng Git trong **kho riêng của app**; kho \`.git\` của bạn không bị đụng.
- **Undo last run** hoàn tác lượt cuối. Tab **Files** hoàn tác từ một lượt cũ (và các lượt sau nó), riêng một lượt, hoặc **từng file**.
- **Quay lại một bước:** mở các bước của lượt chạy trong chat; bước có thể đã đổi file có nút **Go back to here**, đưa folder về đúng như sau bước đó (những gì làm sau nó, trong lượt đó và các lượt sau, bị hoàn tác). Các lượt chạy từ trước khi có tính năng này thì không có nút.
- **Xoá tin nhắn cũng đưa folder về:** xoá một tin trong lượt agent thì tin đó và mọi thứ sau nó bị xoá. Hộp xác nhận có ba nút: **Cancel**, **Delete, keep files** (chỉ xoá tin), **Delete and restore files** (folder về như trước tin đó: file bị sửa, xoá được đưa lại; file mới tạo bị xoá). Lượt đang chạy thì phải **Stop** trước.
- **File bạn tự sửa sau lượt chạy được giữ**, và app báo tên các file đó.
- Chat có nhánh khác còn giữ một lượt chạy **sau** tin bị xoá thì app không đụng file và báo lý do; khi đó dùng tab Files.
- **Không hoàn tác được:** việc lệnh làm ngoài folder (cài gói, file ở chỗ khác), thay đổi trong notebook.
- Folder quá 20.000 file hoặc 500 MB thì không chụp được (lượt vẫn chạy, không Undo được). File trên 20 MB và các folder như \`node_modules\`, \`dist\`, \`build\` không được chụp.

## Lệnh nền, web và tài liệu

- **Lệnh chạy nền:** chương trình chạy mãi (\`npm run dev\`, trình theo dõi file) được khởi động ở nền rồi agent làm tiếp: đọc output mới, chụp trang đang chạy để kiểm, tắt khi xong. Lệnh chạy được 1 phút sẽ hiện nút **Run in background** ngay dưới nó, quá 2 phút thì tự chuyển sang nền (giới hạn thời gian agent đặt cho lệnh vẫn còn hiệu lực). Agent làm tiếp, câu trả lời hiện số task đang chạy, và khi lệnh xong agent tự quay lại báo kết quả. Tối đa 5 lệnh nền mỗi folder; mã ID (\`bg1\`, \`bg2\`, …) tiếp tục tăng đều qua các lần khởi động lại app. Lệnh nền tắt khi agent tắt nó, khi bạn bấm **Stop** trong lượt đã khởi động nó, hoặc khi đóng app. Câu trả lời cuối ghi lệnh nào còn chạy.

  ![Lệnh đã chạy hơn một phút, có nút Run in background ngay dưới](help:agent-background)

- **Trình duyệt trực tiếp dùng chung (và subagent \`browser\`):** chỉ mở khi bạn dùng **/browser**; khi đó việc kiểm tra web, UI hay game mặc định được giao cho subagent \`browser\` (\`mode: "browser"\`, có thể ghim model riêng ở **Roles → Agent → Browser**, nếu không ghim sẽ fallback thẳng về **model thực thi** đang chạy) chạy trong context cô lập nhưng vẫn dùng chung trình duyệt live với bạn — mọi thao tác, ghi chú và ảnh thu nhỏ đều hiện trực tiếp cả trong khung **Browser** lẫn ngay dưới câu trả lời chat. Agent mở một trang trên máy này (dev server ở \`localhost\`, hoặc file \`.html\` / \`.svg\` trong folder) hoặc một trang web trong trình duyệt dùng chung với bạn, đọc trang theo đúng thứ tự (tiêu đề, danh sách, bảng) và đánh số từng nút, link, ô nhập ngay tại chỗ của nó (\`browser_find\` tìm một từ cùng các số bên cạnh), rồi bấm và gõ theo số, nhấn phím (phím tắt, Escape, hay giữ W trong game), kéo chuột (xoay cảnh 3D, kéo thanh trượt), bấm một điểm trên canvas, cuộn trang và đổi cỡ cửa sổ để thử thứ nó vừa làm; nhiều bước như vậy (điền rồi gửi một form) gộp được vào một lần gọi, nên lượt chạy tốn ít vòng hơn. Model xem được ảnh còn có thể nhìn trang dưới dạng ảnh (canvas, cảnh 3D); model chỉ có chữ cũng dùng được. Mở và đọc trang trên máy này thì không hỏi; mỗi lần bấm và gõ đều hỏi trước, trừ **Never ask**. **Mỗi trang web đều được hỏi trước**, kể cả ở **Ask only for commands** (chỉ **Never ask** mới không hỏi), dùng chung **Always allow** với \`web_fetch\` cho trang đó; link dẫn sang trang khác bị chặn và trang ở yên chỗ cũ, còn địa chỉ bạn tự gõ vào khung trình duyệt thì được đi. Tab hay cửa sổ do trang mở ra (popup đăng nhập) thành một tab để agent làm tiếp; tab của trang chưa được hỏi thì bị đóng trước khi tải. Chế độ **Local only** giữ trình duyệt trong máy này. Không mở được trang của chính app. Trình duyệt là Chromium riêng của app (khoảng 200 MB, chỉ tải một lần khi bạn đồng ý, hoặc ở **Settings → Storage**). Bấm nút **Browser** trên dải trên khung chat (hoặc nút quả cầu ở file \`.html\` / \`.svg\` trong tab **Files**) để mở khung trình duyệt cạnh chat — khung không tự bật lên; khi agent đang dùng trình duyệt lúc khung đóng, nút **Browser** có chấm đỏ nhấp nháy. Khung có **nhiều tab** (**+** mở tab mới; đóng tab cuối sẽ tắt trình duyệt), **Back / Forward / Reload** và **thanh địa chỉ** (gõ \`localhost:5173\` không cần \`http://\`, hoặc file trong folder như \`index.html\`). Giữa các lượt chạy bạn có thể bấm, gõ, dán, cuộn và đi lại trực tiếp trên trang, và lượt kế tiếp của agent sẽ biết bạn vừa thao tác gì; trong lúc agent đang chạy thì bạn không chạm vào trang được, chỉ theo dõi nhãn **Live**, con trỏ lướt, vòng bấm chuột, bước hiện tại hoặc dòng **Thinking** và nút **Stop**. Ở **app desktop**, mỗi tab là một webview thật của hệ thống; ở bản web và \`pnpm dev\`, trang được phát trực tiếp khớp cỡ khung. Kéo mép để đổi độ rộng; nút ẩn chỉ giấu khung đi còn trình duyệt vẫn mở ngầm. Thu gọn sidebar trái ở chế độ Agent sẽ ẩn hẳn nó để lấy chỗ (mở lại từ góc trên bên trái hoặc Ctrl + B).
- **Lượt chạy dài và lúc kết thúc:** khi lượt chạy dài, kết quả tool cũ bị bỏ khỏi phần model đọc; khi cần, agent gọi lại tool đó (đọc lại file). Trước khi được kết thúc, agent bị trả về một lần nếu plan còn bước chưa tick, nếu code nó sửa chưa từng được chạy, hoặc (sau 3 lần gọi tool lỗi) để ghi điều đã học vào file rules của folder, dưới mục "Lessons". File JSON hay YAML không còn parse được thì được báo ngay khi ghi.
- **Web:** \`web_search\` tìm bằng các engine trong **Manage → Tools → Web search**, theo thứ tự đã xếp (DuckDuckGo nếu bạn chưa thêm engine nào), \`web_fetch\` đọc một trang (HTML, text, JSON, PDF). Trừ **Never ask**, mỗi lần tìm và mỗi trang đều hỏi trước; **Always allow** nhớ việc tìm kiếm, hoặc riêng **tên miền** đó. Chuyển hướng sang tên miền khác thì phải xin lại. Trang \`localhost\` không hỏi. **Local only mode** hoặc Trev local only thì không có web.
- **Tài liệu trong folder:** agent đọc được chữ của **PDF, Word, PowerPoint, Excel** (tối đa 50 MB), từng đoạn; file scan thì thêm vào notebook để OCR.
- **Chạy thử app desktop:** với phần mềm desktop hoặc game GUI, \`app_smoke_run\` mở nhanh file chạy, ghi lại stdout/stderr và ảnh chụp màn hình tuỳ chọn để kiểm tra app lên ổn không bị crash rồi tự đóng lại gọn gàng (được xếp vào lệnh rủi ro nên luôn hỏi trước khi chạy).
- **Tìm kèm ngữ cảnh:** khi tìm trong file, agent lấy được vài dòng trước và sau mỗi kết quả.

## Notebook, kế hoạch học và quiz

Khi bật **Notebooks** (hoặc ở lượt **No project** / chat gắn sẵn notebook): xem tổng quan mọi notebook (nguồn, ghi chú, Studio, câu bạn hỏi gần đây), đọc chat cũ, nguồn, ghi chú, và tìm trong nguồn; khi tắt **Notebooks** ở lượt code theo folder, các tool notebook được bỏ qua để tiết kiệm token và giữ prompt cache ấm. Với sách dài, agent xem **bản đồ** của file (từ **Prepare summaries**), tìm theo nghĩa trong riêng file đó, rồi chỉ đọc trang cần. Câu trả lời trích bằng **[n]** như chat notebook: bấm để mở đoạn đó trong nguồn.

Bật **Notebooks** thì thêm: viết hay sửa ghi chú, thêm trang web (agent tự tìm được) hay file trong folder làm nguồn, tick nguồn, tạo mục Studio, tạo notebook. Ghi chú agent viết ở trạng thái **chưa tick**. Mục Studio tốn token nên "Ask only for commands" vẫn hỏi trước. Undo **không** hoàn tác notebook; nội dung ghi chú trước khi agent sửa vẫn được giữ: lấy lại bằng **History** (biểu tượng đồng hồ) ở đầu ghi chú.

Khi đã chọn project, thẻ bên dưới gợi ý việc code: giải thích project, dạy mình code này, thêm tính năng viết test trước, tìm lỗi, soát thay đổi. Bấm chỉ điền sẵn vào ô chat, bạn viết nốt rồi mới gửi.

Khi chọn **No project**, ba dòng của thẻ **Study** (bấm là bật **Notebooks** và điền sẵn câu giao việc):

- **Plan my study:** agent hỏi mục tiêu, hạn, thời gian mỗi ngày, rồi viết ghi chú **Study plan** dạng checklist theo ngày.
- **Follow up my plan:** tick ngày đã xong, dời phần lỡ sang sau, thêm buổi ôn chỗ hay sai (ghi chú **Mistakes**), rồi tóm tắt bạn đang ở đâu.
- **Quiz me:** tạo một **Quiz** của Studio về phần vừa học, làm ngay trong chat. **Send my results to the chat** đưa kết quả vào ô chat; câu sai được ghi vào **Mistakes**.

## Làm trong app

Lượt nào cũng làm được: xem Trev, notebook, MCP server, skill (bật, tắt, lỗi gì); **tra Help** (đúng các bài này) khi bạn hỏi cách dùng app (hai việc này có khi task nói về app, hoặc lượt chạy không có folder); **tạo hoặc sửa skill** khi task nhắc đến skill (\`skill_create\`, \`skill_write\`, xem [Skills](/help/skills)). Agent không thêm MCP server, không bật tắt MCP hay skill. Muốn agent dùng tool MCP hay skill thì bật **Tools**.

## AGENTS.md: luật và trí nhớ của folder

Đặt **AGENTS.md** (hoặc **AGENT.md**, **CLAUDE.md**) ở gốc folder để dặn cách làm việc ở đó: cách build, file không được sửa, quy ước đặt tên. Agent đọc file này đầu mỗi lượt (tối đa 8.000 ký tự).

Đây cũng là **trí nhớ**: bảo "nhớ là build bằng \`make test\`" thì agent ghi vào file này, các lượt sau đọc lại. Prompt của agent còn có hệ điều hành, shell và nhánh git của folder. Dòng **Memory files** trong ô Context của lượt chạy liệt kê các file nó đã nạp (mỗi folder một file trong project nhiều folder) và mỗi file tốn bao nhiêu.

Chưa có file? Gõ **/init**: agent đọc folder (README, file package và build) rồi viết AGENTS.md gồm lệnh, cấu trúc và quy ước. Muốn nhấn mạnh gì thì ghi sau lệnh: \`/init ghi rõ phần Docker\`.

## Hook dự án (.trev/hooks.json)

Đặt file \`.trev/hooks.json\` trong folder project để chạy shell hook cục bộ tại các thời điểm **PreToolUse**, **PostToolUse** và **PreFinish**. Trước khi một file hook mới hoặc vừa sửa được chạy, app kiểm tra **mã băm SHA-256** của file và hiện thẻ hỏi xác nhận ở đầu panel cho tới khi bạn bấm tin cậy (có thể xem hoặc bật/tắt lại trong tab **Info**).

## /review: soát thay đổi trước khi commit

Gõ **/review** trong chat agent: agent đọc các thay đổi chưa commit (git diff) cùng code xung quanh, rồi liệt kê lỗi tìm được, nặng nhất trước, kèm file và dòng. Nó không sửa gì. Muốn soát thứ khác thì ghi sau lệnh: \`/review commit cuối\`, \`/review nhánh feat-x\`, \`/review PR 12\` (cần gh).

## Các lệnh agent khác

- **/plan** kèm việc cần làm: agent xem trước, hỏi điều chưa rõ (thẻ có lựa chọn), viết plan rồi chờ bạn OK mới sửa. Tới khi bạn OK, mọi thay đổi, lệnh chạy và thao tác trên trang đều hỏi bạn trước, bất kể chế độ duyệt (không có **Always allow**).
- **/browser** kèm việc cần làm: agent mở trang trong trình duyệt (bật dev server trước nếu cần), dùng thử và kể lại những gì thấy: \`/browser kiểm tra form đăng nhập\`. Lệnh đặt ở đâu trong tin nhắn cũng được, gõ giữa lượt chạy cũng được. Không có lệnh này thì agent không mở trình duyệt: nó kiểm bằng test, build và request, rồi nói phần nào chưa nhìn tận mắt.
- **/first-test** kèm việc cần làm: agent viết test trước, chạy cho thấy test trượt, rồi mới viết code. Viết code trước khi có test thì bị chặn; viết code khi chưa thấy test trượt, hoặc sửa test đã chốt, thì phải hỏi bạn, kể cả ở **Never ask**. Lệnh shell có thể sửa file mà không qua chốt này; nếu test bị đổi như vậy, agent phải báo khi kết thúc. Hãy đọc bảng ca test. Test trượt chỉ vì thiếu file hay thiếu hàm thì chưa tính: agent tạo khung hàm rỗng rồi chạy lại. Khi code đã qua test, agent phải cố ý làm hỏng code để thấy test bắt được lỗi, rồi trả code về như cũ: \`/first-test giảm giá theo số lượng\`.
- **/debug** kèm mô tả lỗi: agent làm lỗi xảy ra, viết 3 tới 5 giả thuyết về nguyên nhân, thêm vài dòng log để kiểm, chạy lại và chỉ sửa điều mà dòng log chứng minh. Xong thì gỡ dòng log và chạy kiểm lại: \`/debug tổng tiền sai sau khi hoàn tiền\`.
- **/verify**: agent chạy phần đã đổi (các thay đổi chưa commit, hoặc phần bạn ghi sau lệnh) đúng như cách nó chạy thật, thử thêm với dữ liệu sai hoặc rỗng, rồi kết luận **PASS**, **FAIL** hoặc **BLOCKED** kèm bảng những gì đã kiểm. Agent không sửa gì: \`/verify luồng hoàn tiền\`.
- **/tutor** kèm chủ đề: agent dạy bạn từ chính code của project, mỗi lượt một câu hỏi. Bạn đoán đoạn code cho ra gì, agent chạy thật rồi đưa kết quả ra so, và có bản đồ kỹ năng ghi trình độ của bạn. Agent không sửa file nào của project: \`/tutor cách xử lý va chạm\`. Nói "dừng dạy" để kết thúc.
- **/remember** (trước bản 1.10 tên là /learn): agent xem lại cuộc chat (chỗ bạn sửa nó, lệnh hỏng rồi mới được) và ghi thành bài học ngắn trong AGENTS.md để các lượt sau không lặp lại.

## Chọn model

- Model phải hỗ trợ **tool calling**. Model chạy trên máy hay model cloud hỗ trợ tốt tool calling đều dùng ổn cho lượt agent.
- Model nhỏ làm tốt việc ngắn trong một folder; việc dài, nhiều file hay chạy **Ultracode** nên dùng model lớn hơn.
- Một lượt tốn 5–15 request, nên model free hết lượt rất nhanh.

## An toàn

- Mọi thứ agent đọc (file, nguồn, trang web) đều gửi tới provider; với model **cloud**, chúng rời khỏi máy.
- Chỉ dùng **Never ask** với folder bạn tin, sau khi đã thử ở chế độ hỏi. File hay trang web có thể chứa chữ nhằm lừa AI; thẻ duyệt là chốt chặn chính.
- Lần đầu nên thử trên một folder copy.
`,

  embedding: `**Embedding** giúp notebook tìm đoạn văn **theo nghĩa**, không chỉ theo chữ. Hỏi tiếng Việt vẫn ra đoạn sách tiếng Anh cùng ý ("con trỏ hàm" ↔ "function pointers"), nên AI trả lời trúng ngay, ít phải tìm lại, đỡ token.

## Cách nó làm việc

- Nguồn được cắt thành đoạn khoảng 400–500 token. Model embedding biến mỗi đoạn thành một **vector** (dãy số mô tả ý nghĩa).
- Câu hỏi cũng thành vector; app lấy các đoạn có vector **gần** nhất.
- Tìm theo nghĩa chạy **song song** với tìm theo từ khoá rồi gộp kết quả. Từ khoá vẫn giỏi hơn với tên chính xác (\`std::vector\`, mã lỗi, số trang).
- Đoạn gần giống hệt nhau giữa các sách chỉ giữ một; đoạn "gần nhất" mà không thật sự liên quan bị bỏ.

## Bật lên

1. **Manage → Roles**, thẻ **Embedding**.
2. Chọn **provider** phía trên bảng model (gợi ý bên dưới). Không có trong danh sách thì gõ tên ở ô **Not listed?** dưới bảng.
3. Bấm **Use** ở dòng của model (hoặc **⋯ → Use this model**). App thử model ngay; lỗi thì báo và không lưu. Provider **cloud** hỏi xác nhận trước, vì **toàn bộ chữ của mọi nguồn** sẽ được gửi lên một lần, và mỗi câu hỏi cũng vậy.

![Hỏi xác nhận trước khi gửi nguồn lên cloud](help:embedding-confirm)

Bật xong, thẻ trên cùng hiện model đang dùng kèm **Test** và **Turn off**, còn thẻ **Passages embedded** dưới bảng có nút **Embed all sources now** và thanh tiến độ:

![Tab Embedding khi đang tạo vector](help:embedding-tab)

## Tạo vector

- **Embed this notebook** (cột Sources, dòng *Search by meaning*): chỉ notebook đó.
- **Embed all sources now** (tab Embedding): mọi nguồn của mọi notebook, chạy nền.
- **Không bấm gì:** mỗi lần hỏi, app tự tạo dần vector cho nguồn đang tick.

Thanh tiến độ: **x of y passages embedded (z%)**; **n sources not read yet** là nguồn chưa được cắt đoạn (Embed all sources now sẽ làm). Đoạn chưa có vector vẫn tìm được theo từ khoá.

Dấu cạnh mỗi nguồn: **tick xanh** đã xong; **vàng kèm %** mới một phần; **vòng nét đứt** chưa embed.

Khoảng 24 cuốn sách (15 triệu token): cloud mất vài phút đến vài chục phút (model embedding trả phí nhanh và chi phí thấp; gói miễn phí bị giới hạn mỗi phút nên app tự chờ); local GPU mất 15–30 phút; local CPU vài giờ.

## Dùng trong notebook

Không có công tắc: cứ hỏi. Đoạn gửi kèm câu hỏi và công cụ \`source_search\` đều tìm theo cả nghĩa lẫn từ khoá; trích dẫn \`[1]\`, \`[2]\` như cũ. AI gọi \`source_read\` không có nghĩa là chưa embed: công cụ đó đọc thẳng chữ, không dùng vector.

## Chọn model

| Loại | Ở đâu | Ghi chú |
|---|---|---|
| **Model embedding đa ngôn ngữ trên cloud** | Provider cloud hoặc gateway | Nhanh, chất lượng tốt cho tài liệu hỗn hợp Việt – Anh |
| **File \`.gguf\` embedding đa ngôn ngữ** | Folder model của **llama.cpp** | Chạy hoàn toàn trên máy, giữ tài liệu riêng tư; tìm khác ngôn ngữ tốt |

Model **chỉ biết tiếng Anh** gần như vô dụng khi bạn hỏi tiếng Việt.

## Chạy trên máy (llama.cpp)

![Các file .gguf embedding trong danh sách model](help:embedding-local)

- File .gguf embedding để **chung thư mục** với model chat. App tự nhận ra nên tab Embedding chỉ liệt kê chúng; ở tab **Models** của llama.cpp chúng có nhãn \`embedding\`.
- Model embedding chạy trong **llama-server riêng**, không đẩy model chat ra khỏi bộ nhớ.
- Để GPU cho model chat: **Load settings** của model embedding → **GPU offload** → **Layer count…** = **0** → **Save**. Hoặc để GPU, bấm **Embed all sources now** lúc rảnh, xong thì về 0.

## Đổi model, tắt, xoá vector

- **Đổi model** thì phải tạo lại toàn bộ (vector của hai model không so được). Cùng model qua provider khác cũng tính là model khác.
- **Turn off:** về tìm theo từ khoá; vector vẫn giữ, bật lại đúng model đó thì không phải tạo lại.
- Dòng **Stored** cho biết dung lượng; **Delete unused vectors** hoặc **Delete all vectors** để xoá. Khoảng 4 KB mỗi đoạn, ~200 MB cho 24 cuốn.

## Reranker và câu hỏi nối tiếp

- **Reranker** (tuỳ chọn, cuối tab): xếp lại ~20 đoạn tốt nhất cho chính xác hơn, chậm hơn chút. Dùng model reranker dạng GGUF chạy trên máy hoặc provider có \`/rerank\`.
- **Câu hỏi nối tiếp** ("nó dùng để làm gì?"): model viết lại thành vài truy vấn rõ nghĩa trước khi tìm (tối đa 8 giây). Truy vấn hiện ở dòng **Last reply got … passages** trong Context.

## Khi có lỗi

Model lỗi, mất mạng, hết quota hoặc **Local only** chặn cloud: notebook **tự về tìm theo từ khoá**, câu trả lời không hỏng. Lỗi hiện ở dòng **Last error**. Tiến độ đứng yên thì bấm lại **Embed all sources now**.

Hiện chỉ chat notebook (và agent khi tìm trong notebook) dùng embedding; Trev và Studio tìm theo từ khoá. Câu hỏi về cả cuốn sách vẫn nên dùng **Prepare summaries** và **Overview**.
`,

  files: `AI tạo được file **Word (.docx)**, **Excel (.xlsx)**, **PowerPoint (.pptx)**, **PDF** và file chữ hay code, trong chat thường và chat Trev. Cứ nhờ: "làm file Word báo cáo về…", "xuất bảng này ra Excel", "soạn 8 slide giới thiệu…". Chat notebook không tạo file: AI lưu thành **ghi chú**.

AI không chạy code để tạo file. Nó viết nội dung bằng Markdown, app dựng file, nên chữ Việt luôn đúng dấu và máy không cần Office.

## File nằm ở đâu

- **Chat thường:** dưới câu trả lời, bấm để tải. Xoá chat thì file bị xoá.
- **Chat Trev:** trong **Files** của Trev (in đậm): xem trước, sửa, xem lại các phiên bản, tải, hoặc **Use as a source** ([Trevs](/help/projects)).
- **Agent có folder:** agent ghi thẳng vào folder; Undo xoá được.

## Mỗi loại trông thế nào

| Loại | Kiểu |
|---|---|
| **Word** | Văn bản trang trọng: Times New Roman 12pt, căn đều, đề mục in đậm, bảng kẻ đơn giản, khổ A4 |
| **PDF** | Như Word, font Noto Sans; ký tự thiếu (∀ → , chữ Trung, Nhật, Hàn) lấy từ font của máy |
| **Excel** | Mỗi sheet một bảng; số, phần trăm, ngày đúng kiểu; ô bắt đầu bằng \`=\` là công thức (\`\\=\` là chữ). Số có 0 ở đầu giữ dạng chữ |
| **PowerPoint** | Bố cục theo nội dung (bìa, chuyển chương, thẻ, các bước, trích dẫn, số lớn, các cột, bảng, code kèm ghi chú, và timeline, roadmap, vòng lặp, sơ đồ tỏa tia, cây, ma trận, biểu đồ, Venn, quiz…); 10 style của slide (**whiteboard**, **warm**, **fresh**, **pastel**, **earthy**, **bold**, **swiss**, **neon**, **blueprint**, **chalk**); icon và ghi chú người nói |

**Công thức toán** (\`$…$\`) được ghi thành chữ trong Word, PDF, Excel, slide: \`\\forall x\` → ∀x, \`x^2\` → x², \`\\dfrac{a+b}{2}\` → (a+b)/2. Phân số nhiều tầng hay ma trận chỉ gần đúng.

## Quy ước slide

- Tiêu đề từ 28pt, nội dung khoảng 24pt (danh sách không dưới 20pt), một font cho cả bộ.
- Mỗi slide một ý, tối đa khoảng 6 dòng; danh sách dài tự chia "(1/2)", "(2/2)".
- Màu chữ đủ tương phản (WCAG AA); slide đầu nêu mục tiêu, slide cuối kết luận, chi tiết vào ghi chú người nói.

Muốn khác thì nói: "dùng style neon", "thêm slide so sánh hai cột", "bớt chữ đi".

## Studio xuất file

Kết quả Studio có nút tải, không tốn token: Study guide, Summary, FAQ, Key points ra Markdown, Word, PDF; bảng ra Excel, Word, PDF, CSV; flashcard ra Excel, CSV; infographic và mind map ra SVG, PNG; slide ra PDF, PNG hoặc .zip; video ra MP4. Biểu đồ và thẻ số liệu thành bảng hoặc danh sách; form và máy tính bị bỏ. Xem [Notebooks](/help/notebooks).

## Giới hạn

- Nhờ sửa thì AI viết phiên bản mới của file nó đã tạo (trong Trev thì giữ nguyên tên; ở chỗ khác thì thành file mới).
- Ảnh chỉ vào được Word và PDF khi chèn bằng **/Image** trong trình soạn của Trev; chưa có biểu đồ; công thức là chữ, không phải công thức của Word.
- Tối đa 500.000 ký tự mỗi file, 50.000 ô Excel, 60 slide. Trong PDF, một dòng bảng dài hơn cả trang không được chia trang.
- File AI tạo không tự chạy. Với script (.bat, .ps1, .py…), đọc code trước khi chạy.
`,

  interactive: `Với **Interactive answers**, AI có thể trả lời bằng giao diện bấm được ngay trong chat: biểu đồ, máy tính, checklist, quiz… Có trong chat thường, chat Trev và chat notebook. Trong notebook và Trev, AI được nhắc vẽ khi tài liệu có số liệu, các bước, mốc thời gian hay thứ cần so sánh.

Xem và bấm thử từng loại ở [Thư viện giao diện thông minh](/help/ui-gallery).

Khi bật, AI ưu tiên vẽ giao diện cho mọi câu trả lời có số liệu, các bước, lựa chọn hay thứ để luyện; chỉ bỏ qua câu chào, câu trả lời một dòng và code bạn nhờ viết. Model nhỏ đôi khi vẫn quên; muốn chắc có thì nói: "vẽ biểu đồ doanh thu", "làm máy tính ngân sách tháng".

## Các loại

| Loại | Dùng để |
|---|---|
| **Thẻ số liệu** | Vài con số chính, thanh tiến độ, mũi tên tăng giảm |
| **Biểu đồ** | Cột, đường, tròn; rê chuột để xem giá trị |
| **Bảng** | Bấm tiêu đề để sắp xếp; bảng dài có ô lọc |
| **Máy tính** | Thanh trượt hoặc ô số, kết quả tính lại ngay |
| **Checklist** | Tick, thêm, xoá việc |
| **Thẻ** | Lưới thẻ có icon; bấm thẻ để đưa câu hỏi vào ô chat |
| **Mốc thời gian** | Lộ trình, kế hoạch tuần, các bước |
| **So sánh** | 2–4 lựa chọn với ưu, nhược điểm |
| **Địa điểm** | Danh sách nơi đến; **Map** mở OpenStreetMap |
| **Form** | AI hỏi nhiều thứ một lúc; gửi thì câu trả lời vào ô chat |
| **Bộ học** | Flashcard và quiz theo cấp độ, chấm điểm |
| **Sơ đồ tư duy** | Ý và nhánh con; kéo, Ctrl + cuộn để zoom |
| **Tab**, **Khối ghép** | Gộp nhiều khối vào một khung |

## Nút trong giao diện

Nút như "Tạo bộ flashcard", nút gửi của form hay **Explain** **không tự gửi**: chúng đưa câu hỏi vào ô chat để bạn xem rồi gửi. Chỉ câu trả lời **mới nhất** bấm được các nút này (tick, lật thẻ, sắp xếp thì câu nào cũng dùng được).

## Trong Studio

Khi bật, **Summary**, **Study guide** và **FAQ** có thể kèm giao diện trong từng phần, chỉ dùng số liệu có trong nguồn, và được kiểm trước khi lưu.

## Tắt để đỡ token

Mỗi tin nhắn kèm khoảng 1.000 token hướng dẫn vẽ. Không cần thì tắt ở **Settings → Personalization → Interactive answers**. Giao diện trong câu trả lời cũ vẫn hiện.

## Cần biết

- App vẽ bằng thành phần có sẵn và **không chạy code** của AI.
- Công thức LaTeX hiện đúng, kể cả trong quiz.
- Tick, số đã nhập, tiến độ chỉ giữ trong lúc mở trang.
- AI viết sai dạng thì hiện *This interface could not be drawn* kèm lý do; nhờ AI "vẽ lại giao diện". Model mạnh hơn làm ổn định hơn.
- Số liệu do AI đưa ra có thể chỉ là ví dụ: kiểm trước khi dùng.
`,

  models: `Model được quản lý ở hai chỗ:

- **Tab Models của provider** (**Settings → Providers**, bấm vào provider): xem, thử, đặt giá, gắn sao, ẩn và thêm model của nó. Mở provider ở đây không đổi provider đang chat.
- **Roles** (**Manage → Roles**, kèm số như **5/9** vai trò đã đặt): mỗi việc ngoài chat mà model làm được là một thẻ, ghi model đang dùng, provider và giá, hoặc **Off**. Bấm thẻ để mở vai trò đó; các nút tròn ở trên chuyển vai trò, **All roles** để quay lại.

![Tab Models của provider](help:models)

| Vai trò | Dùng cho |
|---|---|
| **Embedding** và **Reranker** | Notebook tìm theo nghĩa, và xếp lại các đoạn tốt nhất, xem [Embedding](/help/embedding) |
| **Image** | Vẽ ảnh khi bạn nhờ trong chat, Trev, Agent |
| **Video** | Làm clip ngắn khi bạn nhờ trong chat, Trev, Agent; tính giá theo giây |
| **Voice** | Đọc podcast và video của notebook |
| **Vision OCR** | Đọc lại trang PDF scan mờ/khó hoặc đoạn viết tay (**Re-read with vision**), đồng thời làm fallback vision tự crop sơ đồ PDF trong Studio Slide & Video. Mặc định **Same as chat** |
| **Title** | Đặt tên chat sau câu trả lời đầu tiên, bằng ngôn ngữ của chat. Không chọn (hoặc **Turn off**) thì chat lấy dòng đầu tin nhắn làm tên. Chat bạn đã đổi tên thì giữ nguyên |
| **Decision** | Model quyết định (như Jev): trả lời bằng một lựa chọn thay vì viết chữ; Auto, notebook, lệnh của agent và bước kiểm tra secret hỏi nó, xem **Model quyết định** bên dưới. Không chọn thì mọi thứ chạy như trước |
| **Agent · Plan** | Pha lập kế hoạch chỉ-đọc và gỡ lỗi trong chế độ 2 pha **Plan → Execute** (\`exit_plan_mode\` / \`enter_plan_mode\`), chỉ kích hoạt ở chế độ Agent và có tuỳ chọn **Planning effort** riêng (chỉnh ngay tại đây hoặc trong \`EffortPicker\`). Mặc định **Same model** (hoặc khi trùng model với khung chat, chạy một mạch để giữ nguyên prefix cache) |
| **Agent · Subagent** | Các subagent agent giao việc, cả subagent đọc lẫn subagent sửa file, kèm tab **Browser** để ghim riêng model cho subagent kiểm tra giao diện (\`mode: "browser"\`, nếu không ghim thì fallback thẳng về model thực thi đang chạy). Subagent thường mặc định **Same as chat model** (subagent đọc thấp hơn một mức effort); **⋯ → Add as another one** đặt thêm model, agent chọn một cho mỗi việc; model bạn ghi trong việc giao được ưu tiên |

Trang của một vai trò có bảng giống tab Models của provider (icon, tên, context, giá, test, nút **Use**, và menu **⋯** với **Use this model**, **Test**, **Settings** và, ở model đang dùng, **Turn off**). Ô provider có thêm **sub provider**: một địa chỉ và key riêng lưu sẵn (**OpenAI-compatible** hoặc **Google SDK**; Voice có thêm **HeyGen**; Decision chỉ có các API quyết định bên dưới). Model provider không liệt kê thì gõ tên ở dưới bảng.

![Trang Roles](help:models-agent)

## Mỗi dòng trong tab Models của provider

- **⭐** đánh dấu model tin dùng: lên đầu danh sách, **Auto** chọn trước.
- **Context:** toàn bộ giới hạn context của model ([Token và context](/help/context)).
- **Price in / out:** bấm để gõ giá, xem dưới.
- Cột **Test:** kết quả lần thử gần nhất.
- **Menu ⋯:** **Chat with it** (chat mới), **Test** (gửi thử một tin ngắn), **Settings** (system prompt và tham số riêng: temperature, top_p, độ dài tối đa…), **Load settings** (llama.cpp), **Hide from the model list** (giữ lại nhưng không hiện khi chat, Auto cũng bỏ qua; model ẩn nằm cuối bảng, nhãn **hidden**) và **Remove from this app**.
- Phía trên bảng: **Reload** tải lại danh sách, **Test all** thử cả danh sách (llama.cpp: **Test loaded**), **Add model** thêm ID mà provider không liệt kê. Nút **⋯** bên cạnh có **Defaults for all models** (system prompt và tham số khởi đầu cho mọi model của mọi provider) và **Import all** (đem lại model đã gỡ và hiện model đang ẩn).

## Tìm, lọc và gỡ

- **Ô lọc:** nhiều từ theo thứ tự bất kỳ (\`chat mini\`), thêm \`-từ\` để loại (\`cloud -free\`).
- **Thẻ lọc:** **Starred**, **Hidden**, **Vision**, **Free**, **Customized**, **Added by hand**, **Failed**, mỗi thẻ kèm số model. Bấm một lần để lấy, lần nữa để loại, lần nữa để bỏ. Các thẻ kết hợp được: lấy **Vision** và **Free**, loại **Hidden** thì ra các model free đọc được ảnh mà bạn không ẩn. **All** bỏ hết.
- Nút **⋯** phía trên bảng cũng ẩn, hiện hoặc gỡ **mọi model đang lọc**, cả các trang khác. Bảng hiện 20 model mỗi trang.
- **Ẩn** khác **gỡ**: model gỡ biến khỏi mọi nơi, **Reload** không đem lại. Nút **Removed** phía trên bảng liệt kê chúng: **Restore** từng model, hoặc **Bring all back**.

## Giá và Auto

Bấm vào giá của model (hoặc **Add a price**) ở cột **Price**, trên tab Models của provider hay bảng của một vai trò: **Input**, **Cached**, **Output** tính USD cho 1M token, model vẽ ảnh có thêm giá **Each** cho mỗi ảnh. **Save** để lưu; để trống là xoá giá. Số mờ là giá provider tự báo, giá bạn gõ sẽ thay nó. Trang Usage tính tiền theo các giá này.

**Auto** chọn model cho từng tin theo thứ tự:

1. Model gắn sao ⭐.
2. Việc khó (code, chứng minh, suy luận, reasoning **high**): model mạnh trước (tên kiểu *pro*, *opus*, *sonnet*, *max*; *flash*, *mini*, *lite* bị trừ điểm).
3. Việc thường: model **rẻ hơn** trước; câu ngắn thì model nhỏ nhanh.
4. Model chưa có giá coi như giá ở giữa. Muốn Auto dùng model free trước thì gõ giá 0.
5. Có **model quyết định** (tab Decision) thì Auto hỏi nó tin nhắn cần gì thay vì đoán theo từ khoá, và khó cỡ nào để chọn mức suy luận khi bạn chưa chọn.

## Model quyết định

**Model quyết định** (*Jev* của TypeSafe, *gemini-decision-1* / *gemini-decision-2* và các model Decision Google mới tự cập nhật qua \`models.list()\`, hoặc model tải về Ollama) không viết chữ: nó trả lời một câu hỏi bằng một lựa chọn, một xác suất hoặc một mức, trong khoảng một giây và rất rẻ. Chọn ở **Roles → Decision**. Khi lưu, app hỏi thử một câu mẫu, nên model nào không trả lời được sẽ bị từ chối ngay.

| Chạy ở đâu | Chọn gì |
|---|---|
| **9Router** | Chọn luôn provider này: nó trả lời ở \`/v1/systemone\` (*Jev 1.13*) |
| **TypeSafe, OpenRouter, Vercel, DigitalOcean** | **Add a sub provider…** → **System One**, nhập địa chỉ (\`https://api.typesafe.ai/v1\`, \`https://openrouter.ai/api/v1\`…) và key |
| **Ollama trên máy này** | **Ollama (System One)**, \`http://localhost:11434/v1\`, không cần key: không gì rời khỏi máy |
| **Vercel AI Gateway, OpenAI** (\`/decisions\`) | **Decisions, OpenAI style** |
| **Google** | Provider Google Gemini của bạn, hoặc **Google Decisions**, các model \`gemini-decision-1\`, \`gemini-decision-2\` (và tự hiện thêm model Decision mới) |

Địa chỉ đã kết thúc bằng \`/systemone\` hoặc \`/decisions\` thì app dùng đúng như gõ. Các API quyết định chỉ hiện ở tab Decision (HeyGen chỉ ở tab Voice).

Nó làm gì:

- **Auto:** tin nhắn cần gì (code, suy luận, trả lời nhanh, việc khác) quyết định model; tin nhắn khó cỡ nào quyết định mức suy luận khi bạn chưa chọn (*chào bạn* → tắt, chứng minh toán → high). Cả hai trong một lần hỏi.
- **Notebook:** khi nó thấy các đoạn tìm được không trả lời câu hỏi, AI tìm lại bằng từ khác trước khi nói nguồn không đề cập.
- **Agent (mặc định tắt):** luật có sẵn xét lệnh trước, không cần model: lệnh nguy hiểm luôn hỏi; lệnh chỉ xem, test, build và dev server của project tự chạy ở **Ask only for commands** với nhãn *auto-approved* (công tắc **Run low-risk commands without asking** ở **Settings → Tool permissions**). Bật **Ask the Decision model about unclear commands** ở cùng chỗ thì lệnh mà luật không rõ sẽ hỏi thêm model này, chậm thêm tối đa 3 giây mỗi lệnh.
- **Secret:** trước khi gửi tin lên model cloud, tin có API key, private key hay mật khẩu gõ ra sẽ hỏi **Send what looks like a secret?** trước. Key được nhận ra theo dạng; có model quyết định trên máy (Ollama) thì nó kiểm tra thêm phần còn lại. Model quyết định trên cloud không bao giờ được gửi tin để kiểm tra việc này.

Nếu nó lỗi hoặc quá 3 giây, mỗi việc trên làm như khi không có nó. Token của nó hiện ở trang **Usage** là **Decisions (Auto)**. Khi đã chọn, tin nhắn Auto và notebook chậm thêm khoảng một giây. Các cuộc chat chạy bằng **provider local** sẽ tự động bỏ qua gọi Decision (và các tác vụ phụ khác) ra cloud, trừ khi chính model phụ đó cũng chạy ở local.

## Icon

App đoán icon theo tên model (\`gemini…\` → Gemini), không đoán được thì là robot. Đổi được:

![Chọn icon cho model](help:icon-picker)

Bấm icon cạnh ngôi sao → tab **Logos** (logo các hãng, có ô tìm) hoặc **Emoji**; **Auto** quay lại icon tự đoán. Icon của **provider** đổi ở Settings → Providers, bấm icon bên trái ô **Name**.

## llama.cpp: model chạy trên máy

Chọn provider **llama.cpp** để chạy file \`.gguf\`. App tự bật \`llama-server\` khi cần và tắt cùng app.

1. Cài llama.cpp (ví dụ \`winget install ggml.llamacpp\`). Bản cài desktop thì đặt llama.cpp vào thư mục \`bin\` của folder llama chọn lúc cài (xem Settings → **Storage**).
2. Tab Models của llama.cpp: **Add folder…** chọn thư mục chứa \`.gguf\`, chọn **GPU**, lưu. Đường dẫn \`llama-server.exe\` chọn bằng **Browse…**.
3. Model được nạp khi chat hoặc bấm **Load** (có %). Dải trên khung chat có **Load / Unload** và nút **Load settings**.
4. **Load settings:** context, GPU offload, batch, Flash Attention, KV cache…
5. Card NVIDIA thì dùng bản CUDA cho nhanh.

Nhóm tham số **llama.cpp only** (Top K, Min P, Repeat penalty) chỉ llama.cpp dùng.

## stable-diffusion.cpp: ảnh và video trên máy

Vẽ ảnh, sửa ảnh từ chính ảnh gốc và làm clip bằng file model bạn tự tải. Không gì rời khỏi máy, không tốn tiền cho từng ảnh.

1. Settings → Providers → **stable-diffusion.cpp** → **Install**. App tự chọn bản hợp với card (khoảng 1 GB với NVIDIA, 33 MB với card khác) và để trong thư mục dữ liệu của app. Lần đầu mở bản desktop cũng có ô để chọn cài.
2. Muốn dùng bản tự tải: mở **Use a build of my own** rồi chọn \`sd-server.exe\`. Trên macOS và Linux thì chỉ có cách này.
3. **Add a model** rồi chọn các file, thường là ba: model, text encoder và VAE. Trang model trên Hugging Face ghi cần file nào. Với model app nhận ra qua tên file (FLUX.2 và FLUX.3 Klein, Qwen-Image, Z-Image, Wan, FastWan, LTX, MiniMax-H3), số bước, CFG và sampler được điền sẵn; bạn nên đối chiếu với trang model.
4. Chọn nó ở **Roles → Image** hoặc **Video**, rồi bấm **Test**.

- **LoRA:** mỗi model một cái, ví dụ bản turbo; đặt số bước, CFG và **Sigmas** theo trang của nó.
- **Sửa ảnh** cần model biết sửa; Qwen-Image cần thêm file **Vision part of the encoder (mmproj)** (**Add a file…**).
- Mỗi lúc chỉ chạy một model, đổi model thì phải nạp lại file. Bộ nhớ được trả lại sau 5 phút không có việc, hoặc khi bấm **Stop**.
- Ảnh cỡ khoảng 1 megapixel. Làm clip với card 8 GB thì nên bắt đầu ở 480p và vài giây. Wan 2.2 5B và FastWan được làm cho 720p, thấp hơn thì xấu đi thấy rõ: dùng 480p để thử mô tả, 720p cho clip muốn giữ. FastWan nhanh nhưng có thể biến hình vẽ thành người thật: nên ghi rõ phong cách trong mô tả ("2D anime style"), và đừng kỳ vọng bằng model cloud.
- **Bị lỗi?** Mở **sd-server log** ngay trên trang đó. Thường là do thiếu bộ nhớ, hoặc chọn sai text encoder hay VAE.

## Mẹo

- Gắn sao 2–3 model hay dùng, thường ngày cứ để **Auto**.
- Đổi model giữa chừng được trong cùng provider; model mới nhận toàn bộ lịch sử.
- Model lỗi? Bấm **Test** ở tab Models của provider để xem lý do ([Xử lý sự cố](/help/troubleshooting)).
`,

  privacy: `Trev LLM cho bạn biết **tin nhắn đi đâu** và cho bạn chặn khi cần.

![Tab Privacy trong Settings](help:privacy)

## Local và Cloud

- **Local** (khiên xanh): chạy trên máy này, dữ liệu không ra ngoài.
- **Cloud** (đám mây cam): gửi qua internet tới công ty cung cấp.

Nhãn lấy từ **Where it runs** khi thêm provider. Hãng online (OpenAI, Gemini, Claude, OpenRouter) luôn là cloud; **9Router tính là cloud** vì nó chuyển tiếp lên model online. Tab Privacy có danh sách "Where your providers run"; sai thì sửa ở tab Providers.

Dưới ô chat luôn có một dòng cho biết tin nhắn đi đâu. Gửi file đính kèm, hoặc mở chat Trev có nguồn, bằng model cloud thì app **hỏi lại trước** (hộp thoại gửi file có tuỳ chọn **Don't ask again**, bật lại bất cứ lúc nào ở **Settings → Privacy**). Bạn cũng có thể đổi qua lại giữa các provider **cùng nhóm Cloud** ngay trong cuộc chat (ví dụ chuyển từ API trả phí sang cổng cloud rẻ hoặc miễn phí), trong khi vẫn chặn trộn ngầm **Local ↔ Cloud**.

## Local only

- **Cả app:** Settings → Privacy → **Local only mode**. Server từ chối mọi yêu cầu tới provider cloud, kể cả embedding, ảnh, giọng đọc, đặt tên chat và web của agent.
- **Một Trev:** công tắc **Local only** ở đầu trang Trev. Chat đã dùng model cloud thì không chuyển vào Trev local only được.
- **Chat bằng model local:** khi cuộc trò chuyện dùng provider local (llama.cpp, Ollama, hoặc mọi provider gắn nhãn Local), các tác vụ phụ (**Decision**, **Title**, gợi ý message commit Git, rerank tìm kiếm và mặc định cloud của \`Agent · Plan\` / \`Subagents\`) cũng tự động bị chặn gửi lên cloud, trừ khi chính role phụ đó chạy ở local.

## Hồ sơ

Tên và bio **chỉ gửi cho model local**, trừ khi bạn bật **Share profile with cloud models**. Giọng văn, emoji, định dạng và system prompt thì luôn gửi. Xem [Cá nhân hóa](/help/personalization).

## Agent và web

Agent đọc gì thì gửi nấy cho provider. Công cụ web của agent hỏi theo tên miền (trừ **Never ask**); câu tìm kiếm và địa chỉ trang rời khỏi máy. Xem [Agent](/help/agent).

## Khoá app

Settings → Privacy → **App lock**: đặt mật khẩu (từ 6 ký tự). App và cả API chỉ mở khi nhập mật khẩu; khởi động lại server là khoá lại. **Lock app** cũng có trong menu **Manage**.

- Khoá app **không mã hoá** dữ liệu trên ổ đĩa; dùng BitLocker / Device encryption của Windows.
- Quên mật khẩu: chạy trong thư mục dự án:

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Dữ liệu được xoá thế nào

- Xoá chat, tin nhắn, Trev thì xoá luôn file đính kèm không còn dùng; SQLite ghi đè vùng đã xoá.
- File tải lên mà chưa gửi tự xoá sau 1 ngày.
- API key lưu trên máy (không mã hoá) và không bao giờ gửi về trình duyệt (cũng không bao giờ ghi vào bảng phiên SQLite).
- Ảnh từ trang web khác trong câu trả lời chỉ tải khi bạn bấm **Load**.
- Nơi lưu dữ liệu xem, chuyển — và tuỳ chọn dọn phiên subagent hay tác vụ nghiên cứu web đã lưu — ở Settings → **Storage**.

## Gợi ý

- Tài liệu riêng tư: Trev **Local only** + llama.cpp hoặc Ollama.
- Việc thường: cloud cho chất lượng cao, nhưng để ý dòng "đi đâu" dưới ô chat.
`,

  personalization: `Cá nhân hoá nằm ở ba tab của **Settings**: **Profile** (bạn là ai), **Personalization** (AI viết thế nào) và **Appearance** (app trông thế nào).

## Profile

Tên, ảnh đại diện, email và **bio** (nghề, sở thích, cách muốn được trả lời). AI dùng để trả lời đúng người hơn.

- Nút **Profile on/off** dưới ô chat bật tắt việc gửi hồ sơ.
- Với model **cloud**, chỉ gửi khi bật ở Settings → Privacy ([Riêng tư](/help/privacy)).

## Personalization

![Tab Personalization](help:personalization)

Áp cho **mọi chat và mọi model**, có hiệu lực ngay:

| Mục | Chỉnh |
|---|---|
| **Base style and tone** | Giọng chung của câu trả lời |
| **Warmth**, **Enthusiasm** | Độ ấm áp, độ hào hứng |
| **Emoji** | Tần suất emoji |
| **Visual answers** | Bảng, sơ đồ, ví dụ minh hoạ |
| **Headers and lists** | Tiêu đề và gạch đầu dòng thay cho đoạn văn |
| **Interactive answers** | Biểu đồ, máy tính, quiz trong chat ([Giao diện thông minh](/help/interactive)); tắt thì đỡ ~1.000 token mỗi tin |

**Reset** đưa về mặc định.

> Muốn dặn bằng lời (xưng hô, cách trả lời), viết vào **system prompt**: **Defaults for all models** (có link ở cuối tab này), hoặc Settings của một model. Khi mâu thuẫn với các lựa chọn trên thì **system prompt thắng**.

## Appearance

- **Màu:** preset cho giao diện sáng và tối (**Default** là xám lạnh với một màu nhấn xanh dịu), hoặc tự chọn màu nền, chữ, nhấn.
- **Font:** **Default** là Geist (có đủ dấu tiếng Việt); chọn font có trên máy hoặc dán link Google Fonts.
- **Text size:** chỉnh cỡ chữ và khoảng cách toàn app, lưu riêng trong trình duyệt này.
- **Ảnh hoặc video nền** cho cả app, kèm **Blur** và **Dimming** để chữ dễ đọc. Video phát lặp lại, không tiếng; tự dừng khi tab bị ẩn, và đứng yên nếu máy đang bật chế độ giảm chuyển động. Công tắc **Show** đổi qua lại giữa nền đó và nền mặc định mà không xoá; menu **Manage** cũng có mục **Background picture** (hoặc **video**) để đổi nhanh.
- **Các panel bên** (danh sách chat, panel phải, panel của lượt agent, các cột của Trev và notebook) là kính mờ: ảnh hoặc video nền hiện mờ phía sau.
- **Lite mode**, cho máy yếu: không hiệu ứng chuyển động, không kính mờ, video nền đứng yên. Các mặt nền đục hơn để chữ vẫn dễ đọc. App cũng theo cài đặt *giảm chuyển động* của hệ điều hành.
- **Agent notifications** (bật sẵn): khi lượt chạy của agent xong, hỏi bạn hoặc chờ bạn duyệt trong lúc bạn ở tab hay ứng dụng khác, máy hiện thông báo (cả trên trình duyệt và app desktop), kèm tiếng báo ngắn có thể tắt ở **Sound**. Bấm thông báo trên trình duyệt sẽ mở đúng chat đó. **Send a test** hiện thử một cái. Trình duyệt hỏi một lần xem trang có được gửi thông báo không; nếu đã chặn, hãy cho phép lại trong cài đặt trang.
- **Mascot pet** (bật sẵn): bé mèo chuối Trev ngồi động trên mép thanh chat với sáu trạng thái (idle, blink, thinking, working, happy, sleepy), phản ứng khi gõ, khi AI làm việc, khi xong, lúc rảnh và khi bấm vào để cưng; tự dừng ở Lite mode và chế độ giảm chuyển động. Bật tắt tại đây hoặc trong menu **+** của thanh chat.
- Chỉ lưu trong trình duyệt này, không ảnh hưởng AI.

**Sáng / tối:** **Manage → Theme** (Light, Dark, System), hoặc nút **Dark mode / Light mode** ở góc trên trang Settings.

## Khác với Instructions của Trev

Personalization áp cho **mọi chat**. **Instructions** của [Trev](/help/projects) chỉ áp cho chat trong Trev đó và nên nói về công việc cụ thể. Dùng cả hai được.
`,

  mcp: `**MCP** (Model Context Protocol) nối công cụ ngoài cho AI: đọc thư mục, tra cứu, gọi một dịch vụ… Mỗi máy chủ MCP cung cấp một bộ công cụ model có thể gọi.

Vào **Manage → Tools → MCP**. Công cụ chỉ được đưa cho AI khi nút **Tools** ở ô chat đang bật, và model phải hỗ trợ tool calling. Chat notebook không dùng máy chủ MCP (chỉ bám sát tài liệu nguồn).

## Thêm máy chủ

Trang có sẵn hơn chục máy chủ, chia nhóm như trang Providers:

- **Search:** Tavily, Exa, Brave Search, Serper, You.com, Jina AI…
- **Research & study:** arXiv, Semantic Scholar, OpenAlex, PubMed, Crossref, Wikipedia, Consensus, Microsoft Learn…
- **Browser:** Playwright, TinyFish.
- **Apps:** Notion, GitHub, Todoist, Airtable, Dropbox, Make, ghi chú cuộc họp (Fathom, Fireflies, Otter.ai…)…
- **Design & web:** Canva, Miro, Figma, Gamma, draw.io, Excalidraw…
- **Developer:** Supabase, Vercel, Sentry, Netlify, Stripe…
- **Data & analytics:** Amplitude, Mixpanel, PostHog…
- **Sales & marketing:** Mailchimp, Semrush, Ahrefs, Intercom…
- **Finance:** Alpha Vantage, TradingView, Ramp…
- **Video & media:** Runway, Descript, OpusClip…
- **Travel, jobs & more:** Kiwi.com, Indeed, Upwork, Strava…
- **On this computer:** thư mục (Files), Memory, Sequential thinking.

Phần lớn là máy chủ trên web: đăng nhập sau khi thêm; vài cái không cần gì (draw.io, Excalidraw, Microsoft Learn…).

- Bấm một máy chủ chưa thêm (dấu **+**): lệnh hoặc URL đã điền sẵn, bạn chỉ dán API key (có link **Get one** để lấy) hoặc chọn thư mục, rồi **Add**.
- Máy chủ đã thêm hiện số công cụ; bấm vào để bật tắt từng công cụ, sửa hay xoá.
- Máy chủ ngoài danh sách nằm ở nhóm **Custom**.
- Bấm tiêu đề một nhóm để gập nó lại; trang nhớ lần sau. Bộ lọc **Groups** chỉ hiện những nhóm bạn tick.

## Tìm trong MCP Registry

Gõ vào ô tìm kiếm: danh sách trên được lọc, và bên dưới hiện mục **MCP Registry**, danh bạ máy chủ MCP công khai chính thức. Bấm một kết quả để thêm như máy chủ có sẵn: chỉ cần điền khoá nó cần. Registry chỉ tìm theo tên, nên gõ một từ ("notion", "zotero"). Ai cũng đăng máy chủ lên đó được: xem dòng **By …** và trang của nó trước khi thêm. Ở chế độ Local only, registry không được tìm.

Máy chủ khác, bấm **Custom server**:

![Hộp thoại Add MCP server](help:mcp-add)

- **Name and icon:** tên bạn đặt (để trống thì lấy theo tên gói hoặc tên miền). Máy chủ có sẵn trong danh sách giữ logo của nó. Máy chủ ở nhóm **Custom** thì bấm ô icon để chọn logo, emoji hoặc ảnh của bạn (**Image**: tải ảnh lên, hoặc dán link https của ảnh); đã thêm rồi thì bấm icon ở đầu hộp chi tiết.
- **On this computer:** dán nguyên dòng lệnh như trang của máy chủ ghi, ví dụ \`uvx arxiv-mcp-server\`; đường dẫn có dấu cách thì đặt trong ngoặc kép. **On the web (URL):** dán URL (Streamable HTTP), thêm header nếu cần. Dán URL vào ô lệnh thì app tự chuyển sang URL. Server cần đăng nhập (như Notion, \`https://mcp.notion.com/mcp\`) hiện nút **Sign in** trên thẻ: đăng nhập ở trang mở ra rồi quay lại; app giữ phiên đăng nhập.
- **Environment variables / Headers:** bấm **Add a variable** (hoặc **Add a header**), điền tên và giá trị. Khi sửa, giá trị đã lưu không hiện ra; để trống là giữ nguyên.

Có cấu hình kiểu Claude Desktop? **Import JSON** rồi dán khối \`mcpServers\`. **Recheck** kiểm tra lại kết nối.

> Ví dụ: cho AI đọc một thư mục, Command là \`npx -y @modelcontextprotocol/server-filesystem "C:\\Tài liệu\\Học"\`. (Máy chủ **Files** trong nhóm On this computer làm sẵn việc này.)

## Quyền

Mỗi lần AI gọi một công cụ MCP, thẻ hỏi hiện trên ô chat (bấm hoặc nhấn phím số, rồi **Confirm**): **Allow** (lần này), **Always allow** (từ nay), **Deny**, hoặc gõ vào dòng cuối để từ chối kèm lý do: AI đọc và làm lại theo ý bạn. Thẻ này cũng hỏi trước khi tạo ảnh hay video. Các công cụ "Always allow" xem và gỡ ở **Settings → Tool permissions**.

## An toàn

- Máy chủ stdio chạy **với quyền của bạn**. Chỉ thêm máy chủ tin được, cấp thư mục tối thiểu.
- Nội dung công cụ trả về có thể chứa chỉ dẫn nhằm lừa AI. Đọc kỹ thẻ hỏi trước khi bấm Always allow.
- Danh sách công cụ gửi kèm mỗi tin nên **tốn context** (dòng *MCP tools*). Tắt **Tools** khi không cần, hoặc mở danh sách tool trên thẻ server và tắt những tool không dùng (**All on** / **All off** cho cả server): tool đã tắt không còn được gửi.
- **Load tools when needed** (**Settings → Tool permissions**, mặc định bật) chỉ gửi tên và một dòng cho các tool lớn của app (Studio, ghi vào notebook, tạo file, tạo ảnh); AI đọc tham số khi cần dùng (bước **Loaded tools**). Tắt đi nếu model nhỏ chạy trên máy bị rối. Tool MCP có tham số dài thì luôn gửi kiểu này.

## Engine tìm kiếm web

Tab **Web search** chọn các engine mà \`web_search\` của Agent và ô tìm nguồn của notebook dùng, cho từng loại: **Web**, **News** và **Academic**.

![Tab Web search](help:web-search)

- Các engine được thử **theo thứ tự** (mũi tên để đổi chỗ): engine nào hết lượt, bị từ chối key, lỗi hoặc chạm **Daily limit** thì hỏi engine kế tiếp. Câu trả lời ghi rõ engine nào trả lời, và mỗi dòng đếm số lần tìm trong ngày.
- **DuckDuckGo** miễn phí, không cần key, nhưng hay chặn chương trình: nên để cuối.
- Muốn thêm engine có key (Tavily, Exa, Brave…), thêm server của nó ở tab **MCP**, rồi chọn tool tìm kiếm của nó ở ô dưới danh sách. **Hide from direct calls** buộc model chỉ tìm qua \`web_search\`, để thứ tự và giới hạn được giữ.
- **Academic** có Semantic Scholar, arXiv, OpenAlex (cần key miễn phí của nó), Crossref và PubMed; các engine đang bật đều được hỏi rồi gộp bài lại. Email (nếu bạn nhập) chỉ gửi cho Crossref và Unpaywall (để tìm PDF mở). Key nằm trên máy này và không hiện lại.
- **News** chỉ được đưa cho model khi danh sách của nó có ít nhất một engine.
`,

  skills: `**Skill** là một quy trình bạn dạy AI: một thư mục có \`SKILL.md\` mô tả cách làm một loại việc (ví dụ tóm tắt biên bản họp theo mẫu của bạn), kèm script hay tài liệu nếu cần.

Vào **Manage → Tools → Skills** (ô lọc tìm skill theo tên hoặc mô tả):

![Tab Skills](help:skills)

## Thêm skill

Nút **Create** (góc trên bên phải) gom mọi cách thêm:

- **Create with the Agent:** mở Agent với câu "Make a skill that …" sẵn trong ô; viết nốt rồi gửi.
- **Write it yourself:** một form gồm **Name**, **Description** và **Instructions**, không phải tự gõ front matter. **Add file** tạo file reference, script hoặc asset trong đúng thư mục (\`references/\`, \`scripts/\`, \`assets/\`) rồi mở ra để viết, hoặc tải file từ máy vào một thư mục. **Create** mở trang của skill mới.

  ![Form Write it yourself](help:skill-form)

- **Upload a .zip:** một hay nhiều skill (tối đa 50 MB).
- **Upload a folder:** một thư mục skill, hoặc thư mục chứa nhiều skill (tối đa 100 MB).
- **Kéo thả:** thả một file \`.zip\` hay thư mục skill vào bất kỳ chỗ nào trên tab Skills để cài.
- **Nhờ Agent:** "tạo skill biến biên bản họp thành báo cáo". Agent viết \`SKILL.md\` (kèm script nếu cần) vào Manage → Tools → Skills, bật nó, rồi chạy thử script bằng \`skill_run\` tới khi chạy được. Chế độ duyệt **Ask** thì hỏi trước; không ghi đè skill trùng tên trừ khi bạn bảo.
- Trùng tên thư mục thì **thay** skill cũ (thông báo ghi **Updated**). \`node_modules\`, \`.git\`, \`__pycache__\`, \`.venv\` bị bỏ qua.

## Cấu trúc

\`\`\`text
meeting-notes/
  SKILL.md        <- bắt buộc
  scripts/        <- tuỳ chọn
  references/     <- tuỳ chọn
  assets/         <- tuỳ chọn
\`\`\`

\`SKILL.md\` mở đầu bằng front matter:

\`\`\`text
---
name: meeting-notes
description: Turns a raw meeting transcript into decisions, action items and owners. Use when the user pastes meeting notes or asks for a summary of a meeting.
---
Summarize the transcript as: Decisions, Action items (owner, due date), Open questions.
\`\`\`

**\`description\` quan trọng nhất:** AI chỉ thấy tên và dòng này để quyết định có dùng skill không. Viết rõ **làm gì** và **khi nào dùng** ("Use when…"). Mô tả thiếu hay quá ngắn bị cảnh báo trong trang chi tiết của skill.

Hai dòng tuỳ chọn quyết định skill được dùng ở đâu và thế nào (trang của skill cũng đổi được, không sửa file):

- \`scope: chat\`, \`agent\` hoặc \`both\`: nơi skill xuất hiện. Không ghi thì skill có thư mục \`scripts/\` là **Agent only**, còn lại là **Chat & Agent**.
- \`manual: true\`: **Manual only**, skill không nằm trong prompt, chỉ nạp khi bạn gõ \`/tên\`. Hợp với skill lớn thỉnh thoảng mới dùng: chưa dùng thì không tốn context.

## Nơi dùng

Trong trang của skill, hoặc mục **Available in** ở menu **⋯** của nó, **Availability** chọn **Chat & Agent**, **Chat only** hoặc **Agent only**, cùng công tắc **Manual only**. Danh sách ghi phạm vi của từng skill, nhãn **Manual** và nhãn **Scripts**. Gõ \`/\` chỉ hiện skill được phép ở chỗ bạn đang đứng (chat hay lượt agent). Trong chat, AI đọc \`SKILL.md\` và tài liệu tham khảo của skill; script chỉ chạy trong lượt Agent.

## Dùng skill

- Gõ \`/\` rồi chọn, hoặc gõ thẳng \`/meeting-notes\`. Nút **Tools** cần bật (trong chat notebook, chỉ skill bạn gọi rõ bằng \`/tên-skill\` mới được nạp, và bật **Tools** cho phép skill đó đọc thêm file đi kèm).
- AI đọc skill bằng \`skill_read\`. Chỉ **Agent** chạy được script, bằng \`skill_run\` (python, node, powershell, bash, cmd; thư mục làm việc là thư mục skill); chat thường làm phần làm được rồi bảo bạn dùng Agent.
- Skill chia thành hai nhóm **On** và **Off**. Menu **⋯** của skill có: **Use now** (mở chat mới, hoặc Agent với skill chỉ dùng trong Agent, có sẵn \`/tên\` trong ô), **Edit with the Agent** (mở Agent với câu \`Edit the skill \"tên\": \` trong ô: nói cần đổi gì; nó chỉ ghi lại những file nó sửa, bằng \`skill_write\`), **Edit manually** (cùng form với Write it yourself, liệt kê các file để thêm, thay hoặc xoá; file văn bản nào cũng sửa được bằng nút bút chì ở tab **Contents**), **Download** (tải về file .zip để giữ hoặc chia sẻ), **Replace with a .zip** (bản mới vào đúng skill đó, dù thư mục tên gì), **Available in**, **Turn off** / **Turn on** và **Delete**.
- App có sẵn bốn skill. **trev-search-lite** (trả lời nhanh câu hỏi thường ngày, chỉ tìm web khi câu trả lời có thể đã đổi) được thêm một lần ở lần chạy đầu. Các skill còn lại nằm ở mục **Suggested**, bấm **+** để thêm: **trev-brainstorming** (các ý tưởng khác hẳn nhau, mỗi ý có bước đầu tiên), **trev-perspective** (nhiều góc nhìn về một câu hỏi, không phán xử trừ khi bạn hỏi) và **trev-prompt** (viết, chia, rút gọn hoặc chấm một prompt dài cho AI khác). Nếu bạn đã có thư mục trùng tên thì app giữ nguyên của bạn. Skill đã xoá sẽ quay về mục **Suggested**.

## Quyền

Đọc file trong skill không hỏi. **Chạy script luôn hỏi trước** (**Allow / Always allow / Deny**). Chỉ cài skill bạn tin: script chạy với quyền của bạn.

## Mẹo

- Một skill một việc, mô tả một hai câu.
- Tắt skill thừa, hoặc để **Manual only**: danh sách skill cũng chiếm context (xem dòng **Skills** trong [Context](/help/context)).
- Việc lặp lại hằng tuần (báo cáo, review, email theo mẫu) là ứng viên tốt cho skill.
`,

  troubleshooting: `Các tình huống hay gặp và cách xử lý.

## Model không trả lời hoặc báo lỗi

1. Bấm **Test** ở tab Models của provider để xem lý do.
2. Thường gặp: **key sai hoặc hết hạn** (Settings → Providers, dán lại, **Save**, **Test connection**); **hết quota hoặc hết tiền** (xem trang của hãng); **mất mạng** (dải trên khung chat không còn chấm **Online**, provider cloud bị khoá).
3. Thử model khác cùng provider, hoặc để **Auto**.

## Không thấy model nào

- Bấm **Reload** ở tab Models của provider.
- Kiểm tra **Base URL** (thường kết thúc bằng \`/v1\`), rồi **Test connection**.
- 9Router hay Ollama phải **đang chạy**. llama.cpp cần thêm thư mục chứa \`.gguf\`.
- Danh sách của OpenAI và Gemini đã bỏ các model không chat được.
- Model đã bị gỡ? Bấm **Removed** phía trên bảng ở tab Models của provider.

## Câu trả lời dừng ngang

Khung vàng dưới câu trả lời cho biết lý do:

- **Cut off (output limit):** chạm giới hạn đầu ra hoặc đầy context. Tăng **Max tokens** trong Settings của model, hoặc **/compact**. **Continue** bảo model viết tiếp.
- **Connection closed:** nhà cung cấp đóng kết nối giữa chừng. App đã tự thử viết tiếp 2 lần; bấm **Continue** hoặc **Regenerate**.
- **Content filter:** bộ lọc của nhà cung cấp chặn. Diễn đạt lại hoặc đổi model.

## Công cụ, skill hay agent không chạy

- Bật **Tools**. Model phải hỗ trợ **tool calling**.
- Có thẻ **Allow / Deny** đang chờ? AI chờ tới khi bạn chọn.
- Agent dừng sớm: xem tab **Cost** (có thể chạm **Limits**), rồi **Continue**.
- Agent không Undo được: cần **Git** trên máy (trang Agent, mục Undo báo); folder quá 20.000 file hoặc 500 MB thì không chụp được.
- \`web_search\` báo không có kết quả: DuckDuckGo có thể chặn khi gọi dồn dập; thử lại sau ít phút, hoặc thêm một engine có key (Tavily, Exa, Brave…) ở **Manage → Tools → Web search** (xem [MCP](/help/mcp)).
- Gõ \`/\` không thấy skill: skill có thể đặt **Chat only** hay **Agent only** cho chế độ kia, hoặc đang tắt (Manage → Tools → Skills).

## Provider cloud bị từ chối

Có thể **Local only** đang bật (cả app ở Settings → Privacy, hoặc cho Trev). Tắt nó hoặc chọn model local ([Riêng tư](/help/privacy)).

## Key trả phí dừng lại hay hỏi trước khi gửi

Đó là [giới hạn chi tiêu](/help/context) của key:

- **Daily token limit reached:** **Allow once** gửi riêng yêu cầu này; hạn mức tính lại từ ngày mai. Tăng nó ở tab **Guardrails** của provider.
- **Send ~N tokens?:** prompt lớn hơn mức **Large prompt confirmation**. Cứ gửi, hoặc mở chat mới hay /compact.
- **Auto** không bao giờ chọn key này, tiêu đề hay tóm tắt chat cũng không chạy trên nó: **Manual pick only** đang bật. Tự chọn model của nó, hoặc tắt công tắc đó.
- Agent dừng sau vài bước: do **Default Agent limits** của key, hoặc **Loop & burst guard**.

## Quên mật khẩu khoá app

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## Cổng (port) của app

| Cách chạy | Cổng |
|---|---|
| **App desktop** (bản cài) | 7333 |
| **Trev LLM.bat** / \`pnpm app\` | 7331 |
| \`pnpm dev\` | 7331 (giao diện) và 7332 (API) |

- Cổng bận thì app desktop và \`pnpm app\` tự chuyển sang cổng trống và giữ nó cho lần sau (ghi trong \`%APPDATA%\\trev-llm\\config.json\`). Lần đổi đó, các tuỳ chọn lưu trong trình duyệt (giao diện, hồ sơ) về mặc định một lần; chat, notebook, model vẫn còn.
- \`pnpm dev\` giữ cố định 7331; đổi cổng API bằng biến \`API_PORT\`.

## "This interface could not be drawn"

AI viết giao diện sai dạng. Nhờ "vẽ lại giao diện", dùng model mạnh hơn, hoặc tắt **Interactive answers** ([Giao diện thông minh](/help/interactive)).

## Podcast không đọc được

- **"No voice model is picked":** chọn model ở **Roles → Voice**, rồi menu **⋮** → **Record again** (kịch bản vẫn giữ).
- **Gemini báo "should only be used for TTS":** câu quá ngắn; thử lại hoặc dùng **edge-tts**.
- **Lỗi 429:** app tự chờ rồi thử lại. Gói miễn phí của Gemini ít lượt; edge-tts của 9Router miễn phí.

## Tạo ảnh không được

- Gói miễn phí của Gemini không tạo ảnh: dùng key trả phí hoặc model ảnh của 9Router.
- Model không nhận kích thước ảnh thì app tự thử lại không kèm kích thước.

## PDF scan đọc lâu

- PDF scan và PDF lỗi font đính kèm chat thường hoặc thêm vào Trev cũng được tự động OCR (ảnh gửi vào chat vẫn giữ nguyên cho model vision).
- Đọc nhiều trang song song (ưu tiên Tesseract native trên máy nếu có, không thì dùng bản WASM tích hợp). Tắt app thì lần sau đọc tiếp.
- Có bản PDF bôi đen được chữ thì dùng bản đó; trang đọc kém có thể mở lên bấm **Re-read with vision**.

## Vẫn chưa được?

Mở chat mới, tải lại trang (F5), hoặc khởi động lại app. Dữ liệu nằm trong folder dữ liệu (Settings → **Storage**), nên khởi động lại không mất chat.
`,
};
