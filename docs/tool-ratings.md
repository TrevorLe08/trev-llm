# Xếp hạng tool của Trev LLM (giữ hay cắt)

Ghi ngày 2026-11-25, bản 1.2.1.

## Đã làm (sau bản 1.2.1)

| Tool | Đã xử lý |
|---|---|
| `app_set_icon` (★) | **Bỏ** |
| `app_overview`, `app_help` | Chỉ bật khi task nói về app (Trev, notebook, MCP, skill, Help, cài đặt, hướng dẫn…), khi lượt chạy không có folder, hoặc khi chat đã dùng chúng trước đó (`APP_ASKED` trong `chat/generate.ts`) |
| `skill_create` | Chỉ bật khi task nhắc đến skill, hoặc khi chat đã dùng nó (`SKILL_ASKED`) |
| `old_result` | **Bỏ**. Kết quả cũ bị dọn thì ghi "gọi lại tool nếu cần" |
| `browser_resize` | **Gộp vào `browser_open`**: không có `url` mà có `device` (hoặc `width`/`height`) thì đổi cỡ trang đang mở, không tải lại |
| `browser_scroll` | **Bỏ**. Cuộn bằng `browser_batch` với bước `scroll`; batch chỉ có cuộn hoặc chờ thì không hỏi duyệt |
| `browser_drag` | Giữ nguyên (dùng cho game, 3D) |
| `nb_chat`, `nb_outline`, `nb_studio_read` | **Gộp vào `nb_read`**: tham số `chat`, `source` + `outline`, `item` |
| `project_view_image`, `source_view_page` | Không gửi định nghĩa cho model không có vision |
| `nb_tick`, `nb_studio` | Chưa đụng tới |

Chat cũ có gọi các tool đã bỏ vẫn hiện đúng nhãn.

Phần dưới là bảng đánh giá ban đầu, giữ lại để tham khảo.

- ★★★★★: phải giữ
- ★★★★: nên giữ
- ★★★: dùng được, nhưng cân nhắc gộp hoặc chỉ bật khi cần
- ★★: nên bật theo từ khoá, gộp vào tool khác hoặc ẩn
- ★: nên cắt

`ws` là **workspace**, tức thư mục làm việc của agent. `ws_read` là đọc file trong thư mục đó. Tiền tố này phân biệt nó với `project_*` (file của Trev) và `nb_*` (nguồn trong notebook).

## Vì sao cần cắt

Định nghĩa của mọi tool đang bật được gửi lại ở **mỗi bước** của agent. Bớt một tool luôn bật nghĩa là bớt token ở mọi bước, nhân với số bước.

Hiện agent có 17 tool luôn bật. Nhóm browser (9 tool), notebook (13), web (2), skill (2), `sub_agent` và `image_create` thì chỉ bật khi có điều kiện. Ngoài ra còn tool của các server MCP đang bật.

## Danh sách đầy đủ (5 → 1 sao)

### ★★★★★

| Tool | Mode | Làm gì |
|---|---|---|
| `ws_read` | Agent | Đọc file (cả PDF/Office), có số dòng |
| `ws_edit` | Agent | Thay một đoạn (`old_str` → `new_str`) |
| `ws_write` | Agent | Ghi cả file |
| `run_command` | Agent | Chạy lệnh trong thư mục làm việc |
| `source_search` | Notebook chat | Tìm trong nguồn của notebook |

### ★★★★

| Tool | Mode | Ghi chú |
|---|---|---|
| `ws_search` | Agent | Windows không có grep nên cần |
| `ws_list` | Agent | Liệt kê file, lọc theo glob |
| `ask_user` | Agent | Hỏi lại người dùng |
| `web_search`, `web_fetch` | Agent | Khi bật web |
| `skill_read` | Agent, Chat | Khi có skill |
| `browser_open`, `browser_snapshot`, `browser_click`, `browser_type` | Agent | Khi tin nhắn nhắc đến browser |
| `nb_overview`, `nb_read`, `nb_search`, `nb_note` | Agent | Khi bật notebook |
| `create_file` | Chat thường | |
| `image_create` | Chat thường, Trev | Khi có model ảnh |
| `project_read`, `project_search` | Trev chat | |
| `project_create_file` | Trev chat | Phần mô tả dài, rút gọn được |
| `source_read` | Notebook chat | |

### ★★★

| Tool | Mode | Đề xuất |
|---|---|---|
| `finish` | Agent | Bỏ đi được: cho agent tự kết thúc khi model trả lời mà không gọi tool, như opencode |
| `todo_write` | Agent | Chỉ bật khi Plan first hoặc Ultracode |
| `command_output` | Agent | Gộp với `command_stop` thành một tool |
| `command_stop` | Agent | Như trên |
| `screenshot` | Agent | Ẩn khi model không có vision |
| `image_create` | Agent | Giữ, chỉ bật khi có model ảnh |
| `skill_run` | Agent | Giữ khi có skill chạy được script |
| `sub_agent` | Agent | Chỉ hợp với model lớn |
| `browser_press` | Agent (browser) | Giữ |
| `browser_batch` | Agent (browser) | Giữ: gộp nhiều thao tác vào một lượt nên bớt được nhiều lượt. Rủi ro: số thứ tự phần tử đổi giữa chừng. |
| `nb_ask` | Agent (notebook) | Trùng với `nb_search` + `nb_read`, và tốn thêm một lượt gọi model |
| `nb_note_edit`, `nb_add_source`, `nb_create` | Agent (notebook) | Giữ |
| `project_list` | Trev chat | Trùng với danh sách file đã gửi kèm |
| `notebook_create_note`, `studio_create` | Notebook chat | Giữ |

### ★★

| Tool | Mode | Đề xuất |
|---|---|---|
| `old_result` | Agent | Model nhỏ hầu như không dùng; đọc lại file thay thế được |
| `app_help`, `app_overview` | Agent | Chỉ bật khi người dùng hỏi về app |
| `skill_create` | Agent | Chỉ bật khi tin nhắn nhắc đến "skill" |
| `browser_scroll` | Agent (browser) | Chữ đã có sẵn cả trang; chỉ cần cho lazy-load hoặc đưa phần tử vào màn hình |
| `browser_resize` | Agent (browser) | Gần trùng với `browser_open` có `width`/`height` |
| `browser_drag` | Agent (browser) | Chỉ cho 3D, game hoặc thanh trượt |
| `nb_outline`, `nb_chat`, `nb_studio_read` | Agent (notebook) | Gộp vào `nb_read` |
| `nb_tick`, `nb_studio` | Agent (notebook) | Hiếm dùng |
| `project_view_image` | Trev chat | Chỉ khi model có vision |
| `source_view_page` | Notebook chat | Chỉ khi model có vision |

### ★

| Tool | Mode | Lý do |
|---|---|---|
| `app_set_icon` | Agent | Chỉ để đổi icon, nhưng luôn bật nên tốn token ở mọi bước |

Tool MCP được đánh giá theo từng server. Chúng thường là phần tốn nhất mà người dùng không để ý.

## Các tool từ 3 sao trở xuống (danh sách cần xử lý)

| Sao | Tool | Mode | Đề xuất |
|---|---|---|---|
| ★ | `app_set_icon` | Agent | Cắt, hoặc chỉ bật theo từ khoá |
| ★★ | `app_help` | Agent | Chỉ bật theo từ khoá |
| ★★ | `app_overview` | Agent | Chỉ bật theo từ khoá |
| ★★ | `skill_create` | Agent | Chỉ bật theo từ khoá |
| ★★ | `old_result` | Agent | Cân nhắc bỏ |
| ★★ | `browser_scroll` | Agent | Cân nhắc bỏ (`browser_batch` cũng scroll được) |
| ★★ | `browser_resize` | Agent | Cân nhắc bỏ, dùng `browser_open` có `width` |
| ★★ | `browser_drag` | Agent | Giữ cho 3D/game, hoặc chỉ bật theo từ khoá |
| ★★ | `nb_outline` | Agent | Gộp vào `nb_read` |
| ★★ | `nb_chat` | Agent | Gộp vào `nb_read` |
| ★★ | `nb_studio_read` | Agent | Gộp vào `nb_read` |
| ★★ | `nb_tick` | Agent | Hiếm dùng |
| ★★ | `nb_studio` | Agent | Hiếm dùng |
| ★★ | `project_view_image` | Trev chat | Ẩn khi model không có vision |
| ★★ | `source_view_page` | Notebook chat | Ẩn khi model không có vision |
| ★★★ | `finish` | Agent | Tự kết thúc khi model không gọi tool |
| ★★★ | `todo_write` | Agent | Chỉ bật khi Plan first hoặc Ultracode |
| ★★★ | `command_output` | Agent | Gộp với `command_stop` |
| ★★★ | `command_stop` | Agent | Gộp với `command_output` |
| ★★★ | `screenshot` | Agent | Ẩn khi model không có vision |
| ★★★ | `image_create` | Agent | Chỉ bật khi có model ảnh |
| ★★★ | `skill_run` | Agent | Giữ khi có skill có script |
| ★★★ | `sub_agent` | Agent | Chỉ cho model lớn |
| ★★★ | `browser_press` | Agent | Giữ |
| ★★★ | `browser_batch` | Agent | Giữ: ít lượt hơn |
| ★★★ | `nb_ask` | Agent | Trùng với search + read |
| ★★★ | `nb_note_edit` | Agent | Giữ |
| ★★★ | `nb_add_source` | Agent | Giữ |
| ★★★ | `nb_create` | Agent | Giữ |
| ★★★ | `project_list` | Trev chat | Trùng với danh sách file gửi kèm |
| ★★★ | `notebook_create_note` | Notebook chat | Giữ |
| ★★★ | `studio_create` | Notebook chat | Giữ |

## Browser: snapshot, scroll và token

Kết quả của các tool browser có hai dạng (`look()` trong `server/src/agent/browser.ts`):

| Dạng | Tool | Gồm gì | Khoảng token |
|---|---|---|---|
| Toàn bộ trang | `browser_open`, `browser_snapshot`, `browser_resize` | Chữ của trang (tối đa 4.000 ký tự) + tối đa 150 phần tử có đánh số | 1.000–2.500 |
| Chỉ phần thay đổi | `browser_click`, `browser_type`, `browser_press`, `browser_scroll`, `browser_drag`, `browser_batch` | Các dòng `- cũ / + mới` nếu dưới 40 dòng; ghi "as before" nếu danh sách phần tử không đổi | Vài chục đến vài trăm |

- Tính từng lần gọi thì **scroll rẻ hơn snapshot nhiều**, nhưng hai tool không làm cùng việc. Chữ lấy bằng `innerText` của **cả trang, tính từ đầu**, không phải phần đang hiện. Cuộn xuống không làm model đọc thêm được chữ nào.
- Scroll chỉ có ích khi trang tải thêm nội dung lúc cuộn, khi cần đưa phần tử vào màn hình trước `browser_drag` hoặc click theo toạ độ, hoặc khi chụp phần dưới bằng `snapshot look`.
- Snapshot cũng hiếm khi cần: `browser_open` đã trả cả trang, còn click/type đã trả phần thay đổi. Chỉ gọi lại khi trang tải chậm hoặc số thứ tự phần tử đã cũ.
- **Lượt mới là thứ tốn nhất**, vì mỗi lượt đọc lại cả context và nghĩ thêm. Vì vậy `browser_batch` (một lượt cho cả form) đáng giữ hơn `browser_scroll`.

**Giới hạn đã thấy (chưa sửa):** trang dài hơn 4.000 ký tự (`MAX_TEXT`) bị cắt từ đầu, nên model không bao giờ đọc được phần sau. Scroll cũng không giúp được. Cách sửa có thể là cho `browser_snapshot` thêm tham số `from` (đọc tiếp từ một vị trí), hoặc lấy chữ quanh phần đang hiện trên màn hình.

## Nếu chỉ sửa 3 chỗ

1. **Đưa `app_help`, `app_overview`, `app_set_icon` và `skill_create` ra khỏi danh sách luôn bật**, chỉ bật theo từ khoá như browser. Mỗi bước agent bớt 4 tool.
2. **Gộp nhóm notebook từ 13 tool xuống còn khoảng 8.**
3. **Ẩn hẳn `screenshot`, `project_view_image` và `source_view_page` khi model không có vision.**

Chưa đo mỗi tool tốn bao nhiêu token. Dòng **Tools** trong Info panel cho biết tổng phần tool của từng chat.
