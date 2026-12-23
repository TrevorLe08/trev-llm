import type { HelpLang } from './sections.ts';

export type ChangelogTag = 'new' | 'improved' | 'fixed';

export interface ChangelogItem {
  tag: ChangelogTag;
  title?: Record<HelpLang, string>;
  text: Record<HelpLang, string>;
  details?: Record<HelpLang, string[]>;
  shot?: string; // a Help screenshot (public/help-img/<shot>-light.png and -dark.png)
}

export interface ChangelogRelease {
  version: string;
  date: string;
  summary: Record<HelpLang, string>;
  items: ChangelogItem[];
}

export const APP_VERSION = '1.11.0';

export const CHANGELOG: ChangelogRelease[] = [
  {
    "version": "1.11.0",
    "date": "2026-12-23",
    "summary": {
      "vi": "Tạo ảnh và video ngay trên máy bằng **stable-diffusion.cpp**, và quay clip có nhiều nhân vật cùng lúc.",
      "en": "Make pictures and videos on your own computer with **stable-diffusion.cpp**, and clips with several characters at once."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "stable-diffusion.cpp",
          "en": "stable-diffusion.cpp"
        },
        "text": {
          "vi": "bấm **Install** ở **Settings → Providers** (hoặc chọn lúc mở app lần đầu), chọn các file model bạn đã tải, app tự bật tắt server khi cần. Vẽ ảnh, sửa từ ảnh gốc, làm clip, dùng LoRA; chọn model ở **Roles → Image** hoặc **Video**.",
          "en": "press **Install** under **Settings → Providers** (or tick it on the first start), pick the model files you downloaded, and the app starts and stops the server itself. Draw, edit from the original, make clips, use a LoRA; choose the model under **Roles → Image** or **Video**."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Clip có nhiều nhân vật",
          "en": "Clips with several characters"
        },
        "text": {
          "vi": "trong **Generation**, kéo nhiều ảnh vào ô nhập hoặc gọi `@tên`: Gemini Omni, Grok Imagine Video và MiniMax-H3 Ref2VA quay các nhân vật đó trong một clip. Model chỉ bắt đầu từ một ảnh thì ô nhập báo rõ và có nút **Draw them together** để vẽ chung trước.",
          "en": "in **Generation**, drag several pictures into the box or name them with `@name`: Gemini Omni, Grok Imagine Video and MiniMax-H3 Ref2VA film those characters in one clip. When the model starts from one picture only, the box says so and offers **Draw them together** first."
        }
      },
      {
        "tag": "fixed",
        "text": {
          "vi": "Tấm vẽ nhân vật bốn góc không còn thành khung hình mở đầu của clip, với những model nhận ảnh mẫu.",
          "en": "A character's four-view sheet is no longer the first frame of a clip, with models that take reference pictures."
        }
      }
    ]
  },
  {
    "version": "1.10.0",
    "date": "2026-12-23",
    "summary": {
      "vi": "Trang **Generation** tạo ảnh và clip cùng một agent, lệnh chạy lâu tự sang nền, `/first-test` viết test trước khi viết code, trình duyệt của agent chỉ mở bằng `/browser`, notebook đọc được trang dựng bằng JavaScript và số liệu trong bảng, hình của PDF.",
      "en": "The **Generation** page makes pictures and clips with an agent, long commands move to the background, `/first-test` writes the tests before the code, the agent's browser opens only with `/browser`, and notebooks read pages built by JavaScript and figures in PDF tables and pictures."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Generation",
          "en": "Generation"
        },
        "text": {
          "vi": "tạo ảnh và clip thẳng từ mô tả; sửa ảnh thành phiên bản mới, làm video từ ảnh, giữ nhân vật để gọi lại bằng `@tên`, xếp vào thư mục. Bật **Agent** để nói bằng lời của bạn: AI suy nghĩ, viết prompt tiếng Anh rồi vẽ, sửa và dựng clip ngay cạnh bảng ảnh; nó tra web được và giữ ghi chú Markdown cho cả project.",
          "en": "make pictures and clips straight from a description; edit a picture into a new version, turn it into a video, keep characters to call back with `@name`, sort things into folders. Turn on **Agent** to say it in your own words: an AI thinks it through, writes the English prompt, then draws, edits and films right beside the board; it can look things up on the web and keeps Markdown notes for the project."
        },
        "shot": "generation"
      },
      {
        "tag": "new",
        "title": {
          "vi": "Nạp tool khi cần",
          "en": "Tools loaded when needed"
        },
        "text": {
          "vi": "các tool lớn của app chỉ gửi tên và một dòng, AI đọc tham số khi cần dùng nên tốn ít token hơn. Tắt ở **Settings → Tool permissions** nếu model nhỏ chạy trên máy bị rối.",
          "en": "the app's large tools are sent as a name and one line, and the AI reads their arguments when it needs one, which takes fewer tokens. Turn it off in **Settings → Tool permissions** if a small local model gets confused."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Lệnh chạy lâu",
          "en": "Long commands"
        },
        "text": {
          "vi": "lệnh của agent chạy quá 1 phút có nút **Run in background**, quá 2 phút thì tự sang nền. Agent làm tiếp và tự báo lại khi lệnh xong.",
          "en": "an agent's command gets a **Run in background** button after 1 minute, and moves there by itself after 2. The agent goes on and tells you when it ends."
        },
        "shot": "agent-background"
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Từ chối kèm lý do",
          "en": "Deny with a reason"
        },
        "text": {
          "vi": "khi AI xin phép tạo ảnh hay chạy tool, bạn từ chối và nói luôn vì sao, nó sửa theo ý đó.",
          "en": "when the AI asks to make a picture or run a tool, you can deny it and say why, and it changes course."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "App desktop mở nhanh hơn",
          "en": "The desktop app opens faster"
        },
        "text": {
          "vi": "lần mở đầu tiên sau khi cài hoặc cập nhật không còn chờ hơn một phút.",
          "en": "the first start after an install or update no longer takes over a minute."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "New tab còn hiện trang cũ",
          "en": "New tab still showed the old page"
        },
        "text": {
          "vi": "trong app desktop, mở tab mới giờ ẩn trang của tab trước.",
          "en": "in the desktop app, opening a new tab now hides the page of the tab before it."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Panel agent gọn hơn",
          "en": "A tidier agent panel"
        },
        "text": {
          "vi": "trình duyệt có thêm chỗ vì hàng nút của panel gộp vào dải tab, trang New tab mới, và tab **Instructions** cho xem AGENTS.md hoặc CLAUDE.md mà agent đang theo.",
          "en": "the browser gets more room as the panel's buttons join its tab strip, the New tab page is new, and the **Instructions** tab shows the AGENTS.md or CLAUDE.md the agent follows."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "`/tutor` trong Agent",
          "en": "`/tutor` in Agent"
        },
        "text": {
          "vi": "học từ chính code của project: bạn đoán, agent chạy thật để so. Trang Agent gợi ý việc code khi đã chọn project, và `/learn` đổi tên thành `/remember`.",
          "en": "learn from the project's own code: you predict, the agent runs it to compare. The Agent page offers code jobs once a project is picked, and `/learn` is now `/remember`."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Chat dài tốn ít context hơn",
          "en": "Long chats take less context"
        },
        "text": {
          "vi": "khi chat đầy nửa context, phần suy nghĩ rất dài của các lượt trước chỉ gửi lại đoạn cuối. Kết quả của tool hiện thành chữ ngay bên dưới, subagent trình duyệt không còn viết lời dẫn giữa chừng, và cache chỉ hiện 100% khi đúng là 100%.",
          "en": "once a chat fills half the context, very long thinking from earlier replies is sent again only as its end. A tool's output shows as text right under it, browser subagents no longer write notes as they work, and the cache shows 100% only when it is."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "`/first-test`: test trước, code sau",
          "en": "`/first-test`: tests before code"
        },
        "text": {
          "vi": "agent viết test, thấy test trượt đúng chỗ kiểm rồi mới viết code. Test đã chốt thì muốn sửa phải hỏi bạn, và agent phải cố ý làm hỏng code để chứng minh test bắt được lỗi.",
          "en": "the agent writes the tests, sees them fail at their checks, and only then writes the code. Changing a locked test asks you, and the agent has to break the code on purpose to show the tests catch it."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Trình duyệt chỉ mở bằng `/browser`",
          "en": "The browser opens only with `/browser`"
        },
        "text": {
          "vi": "không có lệnh này thì agent kiểm bằng test, build và request, rồi nói phần nào chưa nhìn tận mắt.",
          "en": "without it the agent checks with tests, builds and requests, and says what it has not looked at."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Model nằm ngay trong provider",
          "en": "Models live inside their provider"
        },
        "text": {
          "vi": "bấm một provider ở **Settings → Providers** là quản lý được hết model của nó: sao, giá, test, cài đặt, ẩn, thêm. Trang **Models** cũ chỉ còn các vai trò và đổi tên thành **Roles**.",
          "en": "click a provider under **Settings → Providers** to manage all its models: star, price, test, settings, hide, add. The old **Models** page keeps only the roles and is now called **Roles**."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Số liệu từ bảng và hình trong PDF",
          "en": "Figures from PDF tables and pictures"
        },
        "text": {
          "vi": "**Compare table** gửi kèm tối đa 4 trang có bảng hoặc hình cho model xem được ảnh; số chỉ đọc được từ ảnh được đánh dấu để bạn đối chiếu.",
          "en": "**Compare table** sends up to 4 pages with tables or figures as pictures to a model that sees them; a number read only from a picture is marked for you to check."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Nguồn web đọc được nhiều hơn",
          "en": "More web sources can be read"
        },
        "text": {
          "vi": "dùng phần chữ Tavily và Exa trả về khi trang chặn đọc, và mở ẩn trang dựng bằng JavaScript để lấy chữ.",
          "en": "the text Tavily and Exa return is used when a page refuses to be read, and a page built by JavaScript is opened unseen to read it."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Hình của tài liệu trong slide",
          "en": "Document pictures in slides"
        },
        "text": {
          "vi": "slide lấy được hình từ chính nguồn của notebook.",
          "en": "slides can use pictures from the notebook's own sources."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Chạy lệnh ít rủi ro không cần hỏi, giữ đăng nhập trình duyệt",
          "en": "Low-risk commands without asking, kept browser sign-ins"
        },
        "text": {
          "vi": "hai công tắc mới: ở **Settings → Tool permissions** (chế độ Auto edits; lệnh nguy hiểm được nhận ra ngay bằng luật có sẵn và luôn hỏi) và ở **Settings → Storage** (mặc định tắt).",
          "en": "two new switches: in **Settings → Tool permissions** (Auto edits; dangerous commands are spotted at once by built-in rules and always ask) and in **Settings → Storage** (off by default)."
        }
      }
    ]
  },
  {
    "version": "1.9.3",
    "date": "2026-12-18",
    "summary": {
      "vi": "Giao diện chờ lệnh nền lâu (`wait_s >= 120`) kèm bộ đếm số task đang chạy, ẩn nút Stop trên mọi screenshot & ẩn con trỏ khi tự chụp, cổng `finish` thông minh hơn, xử lý `2>&1` trên PowerShell 5.1, đo context chuẩn hơn, GPU/WebGL cho Chromium chạy nền và căn giữa `ZoomImage`.",
      "en": "Long background-wait UI (`wait_s >= 120`) with live running-task counter, Stop/cursor hiding on screenshots, smarter `finish` gate, Windows PowerShell 5.1 `2>&1` handling, accurate context accounting, hardware GPU/WebGL for headless Chromium, and full-viewport `ZoomImage` centering."
    },
    "items": [
      {
        "tag": "fixed",
        "title": {
          "vi": "Cổng `finish` thông minh hơn, nhận diện dọn file tạm & chặn lặp bounce",
          "en": "Smarter agent `finish` gate, temp-file cleanup & bounce cap"
        },
        "text": {
          "vi": "xoá file code tạm vừa tạo trong lượt (qua `ws_write` hoặc `run_command`) hay thư mục không chứa code bằng `ws_delete` không còn bắt chạy lại kiểm tra (vẫn giữ bắt buộc khi xoá file code có sẵn, đồng thời giữ nguyên theo dõi qua `ws_move`), sửa code sẽ xoá trạng thái `failedCheck` cũ, lệnh nền kết thúc sớm cập nhật trạng thái check, giới hạn tối đa 2 lần nhắc lại (`maxRejects: 2`) để tránh vòng lặp sửa-lỗi vô hạn, và hướng dẫn dùng `sub_agent` (`mode: \"browser\"`) / `browser_*` thay cho script Playwright/Puppeteer viết tay.",
          "en": "deleting newly created temp code files (from `ws_write` or `run_command`) or non-code folders via `ws_delete` no longer re-dirties checks while pre-existing code deletions still require verification (`ws_move` preserves tracking), edits clear stale `failedCheck`, early-exiting background commands update check state, `maxRejects: 2` caps repeated edit-check-fail bounce loops, and `agentParts` steers agents away from ad-hoc Playwright/Puppeteer scripts when `sub_agent` (`mode: \"browser\"`) or `browser_*` is available."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Xử lý cảnh báo stderr `2>&1` trên PowerShell 5.1 & dọn `RUN_ENV`",
          "en": "Windows PowerShell 5.1 `2>&1` stderr warning handling & `RUN_ENV` cleanup"
        },
        "text": {
          "vi": "coi `NativeCommandError*` kèm `$LASTEXITCODE -eq 0` là thành công trên cả lệnh đơn lẫn chuỗi `&&` / `||` để cảnh báo vô hại khi dùng `2>&1` không gây báo lỗi nhầm (vẫn bắt lỗi cmdlet PowerShell và mã thoát khác 0), đồng thời xoá `FORCE_COLOR` trong `RUN_ENV()` khi đã đặt `NO_COLOR=1` để tránh cảnh báo stderr của Node.js.",
          "en": "treats `NativeCommandError*` with `$LASTEXITCODE -eq 0` as success across single commands, `&&`, and `||` chains so harmless `2>&1` stderr warnings do not fail runs while preserving real non-zero exit codes and PowerShell cmdlet errors, and removes `FORCE_COLOR` from `RUN_ENV()` when `NO_COLOR=1` is set to avoid Node.js stderr warnings."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Đo context chuẩn hơn, tỉa ảnh/reasoning & nén screenshot JPEG",
          "en": "Accurate context usage, image/reasoning pruning & JPEG screenshot compression"
        },
        "text": {
          "vi": "tách `lastCompletionTokens` cho mục `Last reply` và phép tính auto-compact thay vì cộng dồn nhiều bước, tính thêm `reasoning_content` trong `estMessages()` cùng số ảnh inline qua `countMessageImages()`, giới hạn hệ số scale `splitContext()` ở mức `2.5×`, đếm tổng số ảnh trong `pruneOldImages()` và tỉa sớm hơn trên cloud (`trigger = 4`), dọn `reasoning_content` cũ trong `dropOldResults()`, và tự nén ảnh cục bộ `> 128 KB` (trừ `.gif`) sang JPEG trong tool `screenshot` khi nhẹ hơn.",
          "en": "tracks `lastCompletionTokens` for `Last reply` in `ContextUsage` and auto-compact math instead of cumulative multi-step tokens, counts `reasoning_content` in `estMessages()` and inline images via `countMessageImages()`, clamps `splitContext()` static scaling to `2.5×`, counts total images in `pruneOldImages()` with earlier cloud pruning (`trigger = 4`), strips older `reasoning_content` in `dropOldResults()`, and automatically re-encodes non-GIF local images `> 128 KB` to JPEG in `screenshot` when smaller."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Bật GPU/WebGL cho headless Chromium & căn giữa `ZoomImage` toàn màn hình",
          "en": "Hardware GPU/WebGL for headless Chromium & full-viewport `ZoomImage` lightbox"
        },
        "text": {
          "vi": "thêm `headlessArgs(gpu, platform)` bật cờ tăng tốc phần cứng/WebGL theo hệ điều hành (`d3d11` trên Windows, `metal` trên macOS, `--enable-webgl` trên Linux) cho trang WebGL/Three.js kèm tự fallback về render phần mềm nếu khởi chạy GPU lỗi, và chỉnh `ZoomImage` dùng căn giữa toàn viewport thay cho giới hạn `50vw`.",
          "en": "added `headlessArgs(gpu, platform)` enabling OS-specific ANGLE/WebGL GPU flags (`d3d11` on Windows, `metal` on macOS, `--enable-webgl` on Linux) for WebGL/Three.js pages with automatic software-rendering fallback on failure, and updated `ZoomImage` `DialogContent` to center within full viewport bounds instead of the `50vw` clamp."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Giao diện chờ lệnh nền lâu (`wait_s >= 120`) & bộ đếm số task đang chạy",
          "en": "Long background-wait UI (`wait_s >= 120`) & live running-task counter"
        },
        "text": {
          "vi": "`command_output` với `wait_s >= 120` tự chuyển sang giao diện chờ gọn giống subagent (ẩn thẻ tool đang quay lúc live, mở khoá ô chat và đánh thức agent ngay khi bạn nhắn tin), đếm tổng cả subagent lẫn background command (`N task(s) running` kèm đồng hồ thời gian, bấm vào mở tab **Commands**/**Subagents**), và thêm nhãn đếm số task đang chạy ngay trên dòng `WaitLine` của `command_wait`.",
          "en": "`command_output` with `wait_s >= 120` enters a quiet waiting UI matching subagent waits (hiding its spinning tool card while live, unlocking the composer, and waking immediately on user messages), counts both running subagents and background commands (`N task(s) running` with elapsed timer, clicking opens **Commands**/**Subagents**), and adds a clickable running-task count badge to parked `command_wait` (`WaitLine`) banners."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Ẩn nút Stop trên mọi screenshot & ẩn con trỏ agent khi tự chụp",
          "en": "Hide Stop button on all browser screenshots & agent cursor on Save screenshot"
        },
        "text": {
          "vi": "dùng lớp CSS đếm tham chiếu (`withHiddenOverlays`) để mọi ảnh chụp của AI tự ẩn nút **Stop** (`agent-shield`) mà vẫn giữ con trỏ agent, nút **Save screenshot** của bạn (`?clean=1`) ẩn cả nút **Stop** lẫn `agent-cursor`/bong bóng Thinking rồi khôi phục lại ngay sau khi chụp, đồng thời chặn `hold` vẽ lại `agent-shield` giữa lúc tool đang thao tác.",
          "en": "added ref-counted CSS overlay hiding (`withHiddenOverlays`) so AI browser screenshots hide `agent-shield` (the Stop button) while keeping the agent cursor visible, user **Save screenshot** (`?clean=1`) hides both the Stop button and `agent-cursor`/Thinking bubble and restores overlays afterwards, and `hold` no longer re-injects `agent-shield` mid-action."
        }
      }
    ]
  },
  {
    "version": "1.9.2",
    "date": "2026-12-17",
    "summary": {
      "vi": "Tăng tốc chuột & click trong Browser, sửa Save screenshot không lưu được trên desktop, hộp thoại chọn đường dẫn lưu cho mọi nút tải file, giữ trọn câu trả lời khi agent chạy kiểm tra tiếp, và nhận diện lệnh kiểm tra monorepo.",
      "en": "Faster browser cursor glide & click settle, fixed desktop Save screenshot, native Save As path picker for all app downloads, preserved draft answers across check continuations, and monorepo project-check detection."
    },
    "items": [
      {
        "tag": "improved",
        "title": {
          "vi": "Chuột Browser di chuyển & click nhanh hơn",
          "en": "Snappier browser cursor glide & click settle"
        },
        "text": {
          "vi": "chuyển `glide()` sang hiệu ứng WAAPI giới hạn thời gian (`100–320 ms`, tối đa 4–8 bước `mouse.move`), rút gọn thời gian chờ ổn định mạng (`SETTLE_MS` xuống `1500 ms`, `idleTime` xuống `200 ms`) cùng nhịp gõ/cuộn để thao tác click hoàn tất quanh ~1 giây thay vì lê thê.",
          "en": "replaced step-by-step sleeps in `glide()` with a time-bounded WAAPI transition (`100–320 ms`, 4–8 `mouse.move` steps) and tightened `SETTLE_MS` (`1500 ms`), `idleTime` (`200 ms`), typing, and scroll timings so browser clicks complete in ~1s."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Sửa lỗi Save screenshot & lỗi chặn tải `blob:` trên desktop",
          "en": "Fixed browser Save screenshot & `blob:` downloads in desktop app"
        },
        "text": {
          "vi": "cho phép `own(url)` trong Tauri nhận cả URL `blob:` nội bộ (trước đó `on_navigation` chặn nhầm khiến nút **Save screenshot** và các lượt tải từ Blob không lưu được), thêm chống trùng & fallback frame cho `still()`, và hiển thị thông báo kết quả khi lưu ảnh chụp.",
          "en": "unwrapped `blob:` URLs inside `own(url)` in Tauri so WebView2 no longer cancels internal Blob downloads (fixing **Save screenshot** and client exports), added request coalescing, timeout, and frame fallback to `still()`, and added save feedback in `BrowserView`."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Hỏi đường dẫn lưu file cho mọi nút tải trong app",
          "en": "Save As path prompt for all app file downloads"
        },
        "text": {
          "vi": "thêm command `pick_save_path` và hook `.on_download` trên mọi webview Tauri (ghi nhớ thư mục lưu gần nhất), kết hợp `downloadBlob` / `downloadUrl` / bộ chặn `<a download>` và `showSaveFilePicker` trên trình duyệt cùng tên file gợi ý rõ ràng ở FileViewer, CreatedFiles, Podcast, Video và Skill.",
          "en": "added `pick_save_path` and `.on_download` hooks across all Tauri webviews (remembering the last folder), paired with `downloadBlob`, `downloadUrl`, an `<a download>` interceptor using `showSaveFilePicker` in supported browsers, and explicit suggested filenames across FileViewer, CreatedFiles, Podcast, Video, and Skill downloads."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Giữ nguyên câu trả lời nháp & cải thiện thẻ `sub_agent` + check monorepo",
          "en": "Preserve rejected draft answers, `sub_agent` card wrapping & monorepo checks"
        },
        "text": {
          "vi": "lưu giữ nội dung câu trả lời nháp khi agent bị nhắc chạy kiểm tra tiếp hoặc bị bấm Stop giữa chừng, chỉnh layout thẻ `sub_agent` xuống dòng gọn gàng hơn, và mở rộng `isProjectCheck` để nhận diện cờ workspace/filter (`pnpm --filter ... build`, `vite build`, `oxlint`, `svelte-check`).",
          "en": "preserved rejected plain-text final answers across check continuations, `finish`, and mid-run Stop; improved wrapping and model badges in `sub_agent` cards; and added monorepo flag stripping (`pnpm --filter ... build`, `vite build`, `oxlint`, `svelte-check`) to `isProjectCheck`."
        }
      }
    ]
  },
  {
    "version": "1.9.1",
    "date": "2026-12-17",
    "summary": {
      "vi": "Sửa bật tool `sub_agent` cho kiểm tra trình duyệt, tách lượt chat rõ ràng khi nhắn chen ngang Ctrl + Enter, nhận diện `gemini-decision-1`/`2` + tự phát hiện model Decision Google mới, và dọn cây tiến trình Windows ổn định hơn.",
      "en": "Always-available browser `sub_agent` with execution-model fallback, clean mid-run Ctrl + Enter chat-turn splitting, `gemini-decision-1`/`2` + auto-discovered Google decision models, and resilient Windows process-tree cleanup."
    },
    "items": [
      {
        "tag": "fixed",
        "title": {
          "vi": "Luôn cấp `sub_agent` cho `browser` & fallback đúng execution model",
          "en": "Hot-upgrade `browser` subagent & execution-model fallback"
        },
        "text": {
          "vi": "tác vụ mở/kiểm tra trình duyệt (kể cả khi yêu cầu giữa lượt bằng **Ctrl + Enter** hoặc đang bật `Manual pick only`) luôn được cấp tool `sub_agent` ngay lập tức, không còn bị cờ chặn subagent ngầm ẩn mất; đồng thời khi chưa ghim model riêng ở **Models → Agent → Browser**, `mode: \"browser\"` fallback thẳng về **execution model** đang chạy thay vì chuyển sang pool **Subagents**.",
          "en": "UI and browser tasks (including mid-run **Ctrl + Enter** follow-ups and keys with `Manual pick only` enabled) now hot-enable `sub_agent` without being blocked by implicit-subagent gating; when no dedicated **Browser** model is pinned under **Models → Agent**, `mode: \"browser\"` falls back directly to the active **execution model** instead of the **Subagents** pool."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Nhắn chen ngang **Ctrl + Enter** tách thành lượt chat độc lập",
          "en": "Mid-run **Ctrl + Enter** splits cleanly into a new chat turn"
        },
        "text": {
          "vi": "khi gửi tin bằng **Ctrl + Enter** lúc agent đang chạy, phần bước làm việc phía trên được khoá gọn thành một lượt trả lời hoàn chỉnh và tin nhắn của bạn hiện ngay thành bong bóng chat bình thường kèm lượt trả lời mới phía dưới, vẫn giữ nguyên thống kê tổng token/USD của run và thẻ duyệt tool giữa các lượt.",
          "en": "sending a **Ctrl + Enter** message mid-run cleanly closes the prior work as its own upper turn and renders a standard right-aligned user bubble with a fresh assistant turn below, while preserving cumulative run token/USD stats and cross-turn tool approvals."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Hỗ trợ `gemini-decision-2` & tự phát hiện model Decision Google mới",
          "en": "Support `gemini-decision-2` & auto-discover new Google decision models"
        },
        "text": {
          "vi": "bổ sung `gemini-decision-2` cùng `gemini-decision-1` cho provider Google (`Gemini` và **Google Decisions**), chuẩn hoá URL `/v1beta/decisions`, và tự truy vấn `models.list()` của Google (`supportedActions` hoặc tên chứa `decision`) để các model Decision mới sau này tự động xuất hiện.",
          "en": "added `gemini-decision-2` alongside `gemini-decision-1` for Google providers (`Gemini` and **Google Decisions**), normalized `/v1beta/decisions` base URLs, and merged results from Google's `models.list()` (`supportedActions` or `decision` IDs) so newly released Gemini decision models appear automatically."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Dọn cây tiến trình con Windows ổn định trong môi trường hạn chế",
          "en": "Resilient Windows child process-tree termination fallback"
        },
        "text": {
          "vi": "bổ sung cơ chế dừng cây tiến trình từ dưới lên qua PowerShell/Kernel32 (`CreateToolhelp32Snapshot`) khi `taskkill /T /F` báo lỗi phân quyền, giúp dừng gọn server nền, smoke test và tránh khoá thư mục tạm khi chạy test hoặc dừng agent.",
          "en": "added a PowerShell/Kernel32 (`CreateToolhelp32Snapshot`) bottom-up tree termination fallback in `killWinTree` when `taskkill /T /F` fails under restricted tokens, preventing orphaned child Node processes from holding temp directories or lingering after stop."
        }
      }
    ]
  },
  {
    "version": "1.9.0",
    "date": "2026-12-16",
    "summary": {
      "vi": "Nhúng & tự crop sơ đồ thật từ nguồn vào Slide/Video, Revise cho Video & Infographic (kèm tỉ lệ ngang/vuông), xuất BibTeX/APA, tay nắm & gióng căn hàng `.deck.html`, subagent test giao diện live và nhiều tối ưu mới.",
      "en": "Real source diagrams with vision auto-crop in Slides/Video, Video & Infographic Revise (plus landscape/square posters), BibTeX/APA citation export, `.deck.html` resize handles & snap guides, live browser subagent, and core speedups."
    },
    "items": [
      {
        "tag": "improved",
        "title": {
          "vi": "Slide/Video nhúng & tự crop sơ đồ thật từ tài liệu nguồn",
          "en": "Real source visuals with vision auto-crop in Slides & Video"
        },
        "text": {
          "vi": "bổ sung nhận diện tọa độ vùng sơ đồ/flowchart trên trang PDF bằng model vision (fallback qua vai trò **Vision OCR** khi model chính không có vision) để crop gọn thay vì dán cả trang, hỗ trợ giữ/đổi ảnh nguồn khi dùng **Revise slide**, và hiển thị đúng gợi ý trong hộp thoại tạo Slide/Video ngay cả khi chưa chọn model vẽ ảnh.",
          "en": "added vision-guided bounding-box auto-cropping for vector diagrams and flowcharts on PDF pages (falling back to the **Vision OCR** role when needed), allowed **Revise slide** to attach or swap real source figures, and clarified image-source behavior in the Slide/Video creation dialog."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Revise từng slide của Video, Revise Infographic & tỉ lệ Ngang/Vuông",
          "en": "Video 1-slide Revise, Infographic Revise & Landscape/Square aspects"
        },
        "text": {
          "vi": "cho phép **Revise** trực tiếp một slide bất kỳ trong **Video** (chỉ đọc lại voice của slide đó và dựng lại MP4, giữ nguyên `Undo` cả audio cũ) lẫn **Infographic** (giữ trích dẫn, style và `Undo`); đồng thời thêm chọn tỉ lệ **Portrait**, **Landscape (16:9)** và **Square (1:1)** khi tạo và xem Infographic.",
          "en": "added **Revise slide** for finished **Videos** (re-narrating only the changed slide clip and rebuilding the MP4, with single-step audio+slide **Undo**), **Revise** for **Infographics**, and selectable **Portrait**, **Landscape (16:9)**, and **Square (1:1)** layouts at creation and in the viewer."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Xuất trích dẫn BibTeX & APA từ nguồn Notebook",
          "en": "BibTeX & APA citation export for Notebook sources"
        },
        "text": {
          "vi": "lưu đầy đủ metadata học thuật (`authors`, `year`, `venue`, `doi`, `arxiv`, `title`, `url`) khi nhập bài báo từ tìm kiếm, thêm hộp thoại **Export Citations** (`.bib` / APA 7th, lọc theo nguồn học thuật/đã tick/tất cả, copy nhanh & tải file) ở bảng **Sources** và thẻ chép nhanh ngay trong **SourceView**.",
          "en": "exposed full academic metadata (`authors`, `year`, `venue`, `doi`, `arxiv`, `title`, `url`) on Notebook sources and added an **Export Citations** modal (`.bib` / APA 7th, scope filters, copy & download) plus quick BibTeX/APA copy buttons inside **SourceView**."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Tay nắm kéo đổi cỡ & đường gióng căn hàng (snap guides) cho `.deck.html`",
          "en": "Resize handles & alignment snap guides in `.deck.html` editor"
        },
        "text": {
          "vi": "nâng cấp trình sửa slide trực quan trong `RichDeckViewer` với 8 tay nắm đổi kích thước (`Shift` giữ tỉ lệ, `Alt` tắt bắt dính), đường gióng căn lề/tâm giữa slide và các phần tử xung quanh kèm HUD hiển thị tọa độ/kích thước trực tiếp; bấm xuyên qua các khung bố cục trong suốt tới đúng khối bên trong (kèm nút `↑ Parent` ở panel bên cạnh), chặn kéo co nhỏ làm tràn chữ/thẻ ra ngoài khung và tự làm sạch overlay trước khi lưu xuống file.",
          "en": "upgraded `RichDeckViewer` with 8 interactive resize handles (`Shift` aspect lock, `Alt` snap bypass), live center/edge/sibling snap guides, and a size/position HUD; clicks pass cleanly through transparent flex/grid layout wrappers to inner blocks (with `↑ Parent` in the side panel), overflow-safe resizing keeps text/cards inside their box, and editor overlays are stripped automatically on save."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Subagent chuyên test giao diện live (`mode: \"browser\"`)",
          "en": "Dedicated live browser-testing subagent (`mode: \"browser\"`)"
        },
        "text": {
          "vi": "các task kiểm tra web, UI hay game mặc định uỷ quyền cho subagent `browser` chạy ở context riêng (thêm vai trò **Browser** trong **Models → Agent** để ghim model vision rẻ, mặc định tự chọn model vision trong Subagents hoặc model chat), phát trực tiếp lên tab **Browser** và bung sẵn từng bước, ghi chú + ảnh thu nhỏ ngay trong khung chat.",
          "en": "UI, web, and game checks delegate by default to a dedicated `browser` subagent with an isolated context (configure an optional **Browser** vision model under **Models → Agent**, or auto-pick a vision model), streaming live to the **Browser** tab while rendering live steps, notes, and screenshot thumbnails inline in chat."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Tách riêng Thinking effort cho Plan và Execute",
          "en": "Separate Plan vs Execute thinking effort"
        },
        "text": {
          "vi": "thêm tuỳ chọn **Planning effort** trong **Models → Agent → Planning** và trực tiếp trong popover `EffortPicker` khi bật Planner riêng, tránh việc mọi bước thực thi bị giữ full reasoning đắt tiền hoặc ngược lại.",
          "en": "added independent **Planning effort** controls in **Models → Agent → Planning** and inline inside `EffortPicker` whenever a separate planner model is configured."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "`/compact` giữ AI phiên chat & Plan mode chỉ chạy ở Agent",
          "en": "Session-AI `/compact` & Agent-only Plan mode"
        },
        "text": {
          "vi": "cả `/compact` thủ công lẫn auto-compact đều dùng đúng model của phiên chat hiện tại (kể cả khi chọn `Auto` hoặc đang bật Planner/Ultracode); Planner 2 pha chỉ kích hoạt trong chế độ Agent.",
          "en": "both manual `/compact` and auto-compact strictly use the session's active chat model (even with `Auto` or Ultracode), while 2-phase Plan mode stays strictly scoped to Agent mode."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Chi phí theo vai trò (Cost by role)",
          "en": "Cost by role breakdown"
        },
        "text": {
          "vi": "thêm mục dropdown **Cost by role** đóng sẵn trong tab **Cost** của Agent để tách riêng số request, input/cached, output và tiền USD giữa **Planner**, **Execute** và **Subagents** (cập nhật trực tiếp khi chạy và lưu vào `stats.costBreakdown`), vẫn giữ tổng chi phí mặc định ở bảng Run và thanh **Info**.",
          "en": "added a collapsible **Cost by role** dropdown in Agent's **Cost** tab splitting requests, cached input, output tokens, and USD across **Planner**, **Execute**, and **Subagents** (streamed live and persisted in `stats.costBreakdown`) while keeping totals as the default view in the Run table and **Info** panel."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Modal Changelog trong trang Hướng dẫn",
          "en": "In-app Changelog modal in Help"
        },
        "text": {
          "vi": "thêm nút **Changelog** bên cạnh nút chọn ngôn ngữ `Tiếng Việt | English` để mở modal lịch sử cập nhật từ `v1.2.3` tới nay, có lọc `Mới` / `Cải thiện` / `Sửa lỗi`, accordion thu gọn từng phiên bản và hỗ trợ song ngữ.",
          "en": "added a **Changelog** button beside the `Tiếng Việt | English` toggle opening a bilingual release-history modal from `v1.2.3` onward with `New` / `Improved` / `Fixed` filters, collapsible version accordions, and inline formatting."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Tăng tốc trang Models & Roles",
          "en": "Faster Models & Roles loading"
        },
        "text": {
          "vi": "cache danh sách model 3 phút trên server kèm gộp request trùng đồng thời (trừ `llamacpp`, tự làm mới khi `?refresh=1` hoặc sửa/xoá provider), bỏ fetch trùng trong `ModelPicker` / `RoleModels`, và gộp 9 request đếm badge **Roles** thành `GET /settings/roles-summary`.",
          "en": "added a 3-minute server-side model-list cache with in-flight request deduplication (skipping `llamacpp`, refreshed on `?refresh=1` or provider edits), eliminated duplicate upstream fetches in `ModelPicker` / `RoleModels`, and collapsed 9 role-count requests into `GET /settings/roles-summary`."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Hiển thị gọn `exit_plan_mode`",
          "en": "Cleaner `exit_plan_mode` step"
        },
        "text": {
          "vi": "khi thoát Plan mode thành công chỉ hiện đúng 1 dòng `Exited plan mode`, không bung raw JSON `plan` hay thông báo chuyển pha nội bộ (vẫn giữ nguyên `plan` gửi sang Execute model và vẫn mở xem được nếu gọi lỗi).",
          "en": "renders a single non-expandable `Exited plan mode` line on success instead of exposing raw `plan` JSON and internal handoff text (keeping the full plan payload intact for the execution model and keeping errors inspectable)."
        }
      }
    ]
  },
  {
    "version": "1.8.0",
    "date": "2026-12-15",
    "summary": {
      "vi": "Agent 2 pha Plan → Execute, hook dự án, lưu SQLite, Vision OCR, bảo mật local và tối ưu Models/Cost.",
      "en": "2-phase Plan → Execute agent, project hooks, SQLite persistence, Vision OCR, local privacy, and Models/Cost upgrades."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Chế độ 2 pha Plan → Execute & bỏ qua khi trùng model (Agent)",
          "en": "2-phase Plan → Execute & same-model bypass (Agent)"
        },
        "text": {
          "vi": "tách pha lập kế hoạch (`Agent · Plan`) khỏi pha thực thi (`execute_plan` / `enter_plan_mode`), nhưng chạy thẳng một mạch nếu **Agent · Plan** đang chọn cùng model với khung chat để giữ nguyên prefix cache.",
          "en": "splits planning (`Agent · Plan`) from execution (`execute_plan` / `enter_plan_mode`) while running straight in one pass when **Agent · Plan** uses the same model as the chat, keeping tool definitions prefix-cached."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Thao tác file mở rộng, tab Git trên repo thường & hook dự án (Agent)",
          "en": "File operations, normal-repo Git tab & project hooks (Agent)"
        },
        "text": {
          "vi": "thêm sửa nhiều đoạn nguyên tử (`ws_edit.edits`), xoá file (`ws_delete`), di chuyển/đổi tên (`ws_move`), mở tab **Git** cho cả repo git thường (không chỉ worktree), và hỗ trợ `.trev/hooks.json` (`PreToolUse`, `PostToolUse`, `PreFinish`) kèm bước hỏi tin cậy bằng mã băm SHA-256.",
          "en": "adds atomic multi-edit (`ws_edit.edits`), `ws_delete`, `ws_move`, the **Git** tab (`GitTab`) on normal git repositories (not only worktrees), and `.trev/hooks.json` (`PreToolUse`, `PostToolUse`, `PreFinish`) gated by SHA-256 workspace trust prompts."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Lưu trạng thái vào SQLite & dọn dẹp trong Storage",
          "en": "SQLite state persistence & Storage cleanup"
        },
        "text": {
          "vi": "lưu phiên nối tiếp của subagent (`subagent_sessions`), tác vụ nghiên cứu web (`web_research_jobs`) và bộ đếm `bg<N>` qua các lần khởi động lại app; thêm mục tuỳ chọn trong **Settings → Storage** để xem dung lượng và dọn khi cần (không bao giờ lưu API key vào SQLite).",
          "en": "persists subagent follow-up sessions (`subagent_sessions`), web research jobs (`web_research_jobs`), and monotonic `bg<N>` job IDs across restarts, with optional checkboxes in **Settings → Storage** to inspect sizes and clean them up anytime (never storing API keys in SQLite)."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Bảo vệ quyền riêng tư khi chat bằng model Local",
          "en": "Local-chat helper privacy guard"
        },
        "text": {
          "vi": "tự động chặn các tác vụ phụ như **Decision**, **Title**, gợi ý commit Git, rerank tìm kiếm hay mặc định cloud của `Agent · Plan` / `Subagents` gọi ra model cloud khi cuộc trò chuyện đang chạy ở local.",
          "en": "automatically skips cloud **Decision**, **Title**, Git commit drafting, search rerank, and `Agent · Plan` / `Subagents` cloud defaults whenever a conversation runs on a local model, keeping local project data on-device unless a local helper is picked."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Role Vision OCR, Tesseract native & cắt slide `source_clip`",
          "en": "Vision OCR, native Tesseract & slide `source_clip`"
        },
        "text": {
          "vi": "thêm role **Vision OCR** trong **Manage → Models** để đọc trang scan/chữ viết tay khó, tích hợp Tesseract native gọn hơn và tool `source_clip` trích xuất hình ảnh/sơ đồ từ slide hiển thị thẳng vào chat.",
          "en": "adds the **Vision OCR** role in **Manage → Models** for poorly scanned PDFs/images, native Tesseract support without extra wrappers, and clean cropped slide/diagram rendering (`source_clip`) directly in chat."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Chỉnh ngưỡng tự compact, bảo vệ search & tương thích cổng API",
          "en": "Auto-compact control, search & gateway fixes"
        },
        "text": {
          "vi": "cho phép chỉnh ngưỡng auto-compact (10%–90%), chặn agent search quét nhầm vào `node_modules`, thêm `providerCapabilities` cùng fallback `tool_choice: \"auto\"` cho một số gateway OpenAI khó tính, và cải thiện ước tính chi phí Studio.",
          "en": "adds a configurable auto-compact threshold (10%–90%), blocks agent search from wandering into `node_modules`, adds `providerCapabilities` and `tool_choice: \"auto\"` fallback for strict OpenAI gateways, and improves Studio cost estimates."
        }
      }
    ]
  },
  {
    "version": "1.7.0",
    "date": "2026-12-13",
    "summary": {
      "vi": "Terminal tương tác, harness cho Agent cloud, theo dõi prompt cache, nâng cấp Studio video/slide và Cloud↔Cloud.",
      "en": "Interactive PTY terminal, cloud agent harness, live cache telemetry, Studio slides/video overhaul, and Cloud↔Cloud switching."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Terminal tương tác & chạy thử app desktop (Agent)",
          "en": "Interactive terminal & desktop app smoke test (Agent)"
        },
        "text": {
          "vi": "thêm tab **Terminal** (PTY) ngay trong panel Agent (mở nhiều tab ngay trong thư mục dự án, **Copy output**, **+ New terminal**), cùng tool `app_smoke_run` mở nhanh phần mềm desktop hoặc game, ghi stdout/stderr và ảnh chụp màn hình tuỳ chọn để kiểm tra app lên ổn không crash rồi đóng gọn (qua bước duyệt lệnh).",
          "en": "added a built-in PTY **Terminal** tab right in the Agent panel (multi-tab shell in the project folder, **Copy output**, **+ New terminal**), plus `app_smoke_run` to briefly launch desktop apps or games, capture stdout/stderr and optional screenshots, verify startup without crashing, and close cleanly (with approval gating)."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Harness cho Agent cloud & giữ ấm prefix cache",
          "en": "Cloud agent harness & prefix-cache engine"
        },
        "text": {
          "vi": "giữ nguyên mức suy luận (effort) trên model cloud (kể cả `thinking_levels` của 9Router và `reasoning_effort` của cổng tuỳ chỉnh, kèm cảnh báo `loweredEffort`), mở rộng ngưỡng đọc/output/context cho cloud, cho phép agent cloud kết thúc thẳng bằng văn bản thuần, giữ prefix prompt/lịch sử ổn định qua từng bước, và tự bỏ tool notebook ở lượt code theo folder khi tắt **My notebooks**.",
          "en": "keeps full reasoning effort on cloud models (including 9Router `thinking_levels` and custom gateway `reasoning_effort`, with `loweredEffort` warnings), scales cloud read/output/context budgets, finishes directly with plain text on cloud, preserves prefix-stable tool/history snapshots across steps, and omits notebook tools on folder runs when **My notebooks** is off."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Hiển thị prompt cache & độ ấm cache (agent chính + subagent)",
          "en": "Prompt-cache telemetry & warmth indicator (main + subagents)"
        },
        "text": {
          "vi": "hiện tỉ lệ input lấy từ cache, số tiền tiết kiệm ước tính và huy hiệu độ ấm trung thực theo từng provider (đếm ngược chính xác 5:00 trên Anthropic; ước lượng *Warm / Cooling / Likely cold* với các cổng cloud ngầm định như OpenAI, Gemini, 9Router; ẩn trên llama.cpp) ở câu trả lời, panel **Info** và các tab **Cost**, **Subagents** của Agent.",
          "en": "shows cached input %, estimated money saved, and a provider-honest warmth badge (an exact 5:00 countdown on Anthropic; estimated *Warm / Cooling / Likely cold* on implicit cloud gateways such as OpenAI, Gemini and 9Router; hidden on llama.cpp) across replies, the **Info** panel, and Agent's **Cost** & **Subagents** tabs."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Cải tiến Studio slide & video thuyết minh",
          "en": "Studio slides & narrated videos"
        },
        "text": {
          "vi": "sửa lỗi cắt/trùng viền `.hl` và bố cục Quiz / VS / Callout; cập nhật prompt đọc thuyết minh để tránh AI phiên âm tiếng Việt kiểu thô (\"pê hít\", \"ô một\"...), thêm bộ chuẩn hoá ký hiệu đọc TTS và fallback căn nhịp MP3; chia phụ đề cân đối hơn (`splitBalanced`), bám dấu câu, đồng bộ `requestAnimationFrame` và nâng thanh phụ đề lên trên chân slide.",
          "en": "fixed clipped/double `.hl` slide borders and Quiz / VS / Callout layouts; updated spoken scripts to stop Vietnamese phonetic transliteration of technical terms, added TTS symbol normalization and an MP3 timing fallback; improved caption splitting (`splitBalanced`), pause snapping, `requestAnimationFrame` sync and subtitle placement above the footer."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Đổi provider cùng nhóm Cloud & cải thiện UX subagent",
          "en": "Cloud↔Cloud switching & subagent UX"
        },
        "text": {
          "vi": "cho phép đổi qua lại giữa các provider **Cloud ↔ Cloud** giữa cuộc chat (ví dụ API trả phí sang cổng cloud rẻ/miễn phí) trong khi vẫn chặn trộn **Local ↔ Cloud**; thiết kế lại bộ chọn model subagent với ID gắn tiền tố provider để tránh trùng tên; đóng/xoá terminal và subagent cũ hoặc lỗi; gộp `todo_write` nhiều danh sách kèm lý do khi huỷ; làm gọn thông báo `sub_agent_wait`.",
          "en": "switch between providers of the same tier mid-chat (Cloud ↔ Cloud, e.g. paid API to a cheaper/free cloud gateway) while still blocking Local ↔ Cloud mixing; redesigned subagent model picker with provider-prefixed IDs to prevent same-name collisions; close or remove finished terminals and old/failed subagents; batch `todo_write` updates with reason-backed cancellation; quiet `sub_agent_wait`."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Riêng tư, giao diện & sửa lỗi",
          "en": "Privacy, UI & bug fixes"
        },
        "text": {
          "vi": "thêm nút **Don't ask again** khi gửi file lên model cloud (bật lại trong **Settings → Privacy**); thu nhỏ con trỏ mèo chuối và thống nhất animation chờ (`SquareDots` / `PulsatingDots`); sửa lỗi thiếu cột `icon` trong tool MCP và tràn hộp thoại; menu lệnh `/` chỉ bật ở đầu ô nhập; tin nhắn thông báo gọn hơn và bỏ mặc định ép trả lời tiếng Việt.",
          "en": "added **Don't ask again** when sending files to cloud providers (toggleable in **Settings → Privacy**); smaller banana-cat cursor and unified loading animations (`SquareDots` / `PulsatingDots`); fixed MCP tool `icon` column and modal overflow; slash command menu opens only at the start of input; cleaner notification bodies and removed forced Vietnamese defaults."
        }
      }
    ]
  },
  {
    "version": "1.6.2",
    "date": "2026-12-12",
    "summary": {
      "vi": "Subagent chạy nền song song và bé mèo chuối động trên thanh chat.",
      "en": "Background subagents running concurrently and optional animated banana cat mascot."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Subagent chạy nền",
          "en": "Background subagents"
        },
        "text": {
          "vi": "subagent làm việc ngầm trong khi agent tiếp tục các việc độc lập khác, rồi gửi báo cáo về như tin nhắn trước bước kế tiếp. Khi không còn việc gì khác để làm, agent tự tạm chờ gọn gàng (**Waiting for subagents…**) tới khi có báo cáo — hoặc tỉnh dậy ngay nếu bạn nhắn xen bằng **Ctrl + Enter**. Bấm **Stop this subagent** hiện **Stopping…**, huỷ ngay cả các bước đang chờ duyệt mà lượt chạy chính vẫn tiếp tục; cập nhật của subagent chạy nền được vá đúng vào vòng gọi ban đầu.",
          "en": "subagents now work in the background while the agent continues other work, and their reports arrive as messages before its next step. When nothing else is left, the agent waits cleanly (**Waiting for subagents…**) until one reports — or wakes right away if you send a message with **Ctrl + Enter**. **Stop this subagent** shows **Stopping…**, aborts pending approvals immediately, and lets the run keep going; background updates stay on their original round."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Mascot pet trên thanh chat",
          "en": "Mascot pet on the chat bar"
        },
        "text": {
          "vi": "bé mèo chuối Trev ngồi động (8 fps) trên mép thanh chat với sáu trạng thái (idle, blink, thinking, working, happy, sleepy), phản ứng khi bạn gõ, khi AI nghĩ/làm/xong, lúc rảnh hoặc khi bấm vào để cưng; tự dừng ở **Lite mode** và chế độ giảm chuyển động, bật tắt ở **Menu `+`** hoặc **Settings → Appearance**.",
          "en": "Trev the banana cat sits animated (8 fps) on top of the chat box with six states (idle, blink, thinking, working, happy, sleepy), reacting as you type, as the AI thinks, works or finishes, when idle, or when clicked; pauses in **Lite mode** and reduced motion, and toggles on or off from the **`+` menu** or **Settings → Appearance**."
        }
      }
    ]
  },
  {
    "version": "1.6.1",
    "date": "2026-12-11",
    "summary": {
      "vi": "Xếp hàng & nhắn xen ngang cho Agent, pool nhiều model subagent, nối tiếp subagent, chi phí trực tiếp và thông báo.",
      "en": "Queued & mid-run agent messages, multi-model subagent pool, follow-up turns, live USD costs, and notifications."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Gõ khi agent đang làm",
          "en": "Type while the agent works"
        },
        "text": {
          "vi": "**Enter** đưa tin vào hàng chờ (tối đa 5), gửi khi lượt chạy xong, với → để gửi ngay, ✏ để sửa, 🗑 để xoá; **Ctrl + Enter** nói ngay với agent, tin hiện lên liền cho tới khi agent đọc nó trước bước kế tiếp.",
          "en": "**Enter** queues a message (up to 5) that goes out once the run ends, with → to send it now, ✏ to edit and 🗑 to remove; **Ctrl + Enter** tells the agent at once, and your message shows right away until it reads it before its next step."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Nhiều model subagent",
          "en": "Several subagent models"
        },
        "text": {
          "vi": "đặt nhiều model ở **Models → Agent → Subagents** (**Add as another one**), agent tự chọn một cho mỗi việc, model rẻ để đọc, model mạnh cho việc sửa khó.",
          "en": "set more than one under **Models → Agent → Subagents** (**Add as another one**) and the agent picks one per job, a cheaper one for reading, a stronger one for hard changes."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Theo dõi được subagent",
          "en": "Subagents you can follow"
        },
        "text": {
          "vi": "agent giao thêm việc được cho subagent đã báo cáo (nó vẫn nhớ những gì đã đọc), đóng những subagent không cần nữa, và bạn dừng được một subagent mà lượt chạy vẫn tiếp tục. Mỗi subagent hiện token, tiền và context đầy bao nhiêu; việc giao dài được thu gọn.",
          "en": "the agent can give a subagent that reported a follow-up (it keeps all it read), close the ones it no longer needs, and you can stop one subagent without stopping the run. Each shows its own tokens, cost and how full its context is; long jobs fold."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Tính tiền đúng, cập nhật liền",
          "en": "Honest costs, live"
        },
        "text": {
          "vi": "mỗi request tính theo giá model của chính nó (subagent theo giá subagent, không theo model chính), tab **Cost** và panel Info tăng dần trong lúc chạy. Studio tính cả tiền ảnh và video.",
          "en": "a run's cost prices each request at its own model (subagents at the subagent's, not the run model's), and the **Cost** tab and the Info panel count up while it works. Studio counts its pictures and videos too."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Thông báo",
          "en": "Notifications"
        },
        "text": {
          "vi": "thông báo hệ thống kèm tiếng báo ngắn khi lượt agent xong, hỏi bạn hoặc chờ bạn duyệt trong lúc bạn ở chỗ khác, cả trên trình duyệt và app desktop; tắt ở **Settings → Appearance**.",
          "en": "a system notification and a short tone when an agent run finishes, asks you something or waits for your OK while you are elsewhere, in the browser and the desktop app; turn either off in **Settings → Appearance**."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Ít bị dừng hơn",
          "en": "Fewer stops"
        },
        "text": {
          "vi": "nâng hạn mức token trong ngày giữa chừng thì có hiệu lực ngay; sau \"chạy tiếp\" subagent vẫn giữ tool; giọng Gemini chờ hết giới hạn mỗi phút rồi thử lại.",
          "en": "a daily token limit raised mid-run is honored at once; after \"carry on\" the subagents keep their tools; Gemini voices wait out a per-minute rate limit and retry."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Giao diện gọn hơn",
          "en": "Tidier screens"
        },
        "text": {
          "vi": "dòng các bước ghi \"Asked 3 subagents\" thay vì \"Searched once\", dải trên ô chat giữ hai tab subagent và gom phần còn lại vào **+N**, hai panel bên đồng màu khi có video nền, chữ trong artifact hết bị đổ bóng, Skills và MCP nằm trên một thẻ.",
          "en": "the steps line says \"Asked 3 subagents\" instead of \"Searched once\", the strip over the chat box keeps two subagent tabs and puts the rest under **+N**, both side panels match over a background video, text in artifacts no longer gets a shadow, and Skills and MCP sit on a card."
        }
      },
      {
        "tag": "fixed",
        "text": {
          "vi": "Sửa lỗi ở chat, notebook, Studio, trình duyệt của agent, tìm trong tài liệu và Trev.",
          "en": "Fixes across chat, notebooks, Studio, the agent's browser, document search and Trevs."
        }
      }
    ]
  },
  {
    "version": "1.6.0",
    "date": "2026-12-11",
    "summary": {
      "vi": "Mười phong cách slide, hàng loạt bố cục mới, xuất .pptx thật, video mượt hơn và Artifact Trev kéo rộng được.",
      "en": "Ten slide looks, rich new layouts, editable .pptx export, smoother videos, and resizable Trev artifacts."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Mười phong cách slide",
          "en": "Ten slide looks"
        },
        "text": {
          "vi": "Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint và Chalk, dùng cho slide và video của Studio, file .pptx tải về và file PowerPoint do AI làm. Deck làm bằng phong cách cũ mở bằng phong cách gần nhất.",
          "en": "Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint and Chalk, in Studio slides, videos, the downloaded .pptx and the AI's PowerPoint files. Decks made with an old look open in the one closest to it."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Bố cục slide mới",
          "en": "New slide layouts"
        },
        "text": {
          "vi": "ngoài thẻ, các bước, trích dẫn, số lớn, các cột và bảng, một slide có thể là mục lục, dòng thời gian, lộ trình, vòng lặp, các tầng, sơ đồ tỏa tia, cây, ma trận 2×2, biểu đồ cột, các phần của một tổng thể, bento, lưới icon, trước/sau, Venn, quiz, một con số lớn, ảnh tràn slide hoặc một hàng ảnh. Code có thể kèm ghi chú bên cạnh, tô sáng đúng dòng; ô bảng hiện dấu ✓ và ✗. AI chọn bố cục hợp với từng slide.",
          "en": "besides cards, steps, quotes, big numbers, columns and tables, a slide can be an agenda, timeline, roadmap, cycle, stack, hub, tree, 2×2 matrix, bar chart, parts of a whole, bento, icon grid, before/after, Venn, quiz, one big figure, a full-bleed picture or a row of pictures. Code can have notes beside it that mark its lines; table cells show ✓ and ✗ marks. The AI picks the layout that fits each slide."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "File .pptx thật sự",
          "en": "A real .pptx"
        },
        "text": {
          "vi": "deck tải về vẽ đúng các phong cách và bố cục đó bằng shape của PowerPoint, sửa được (đường, mũi tên, thẻ bo góc), kèm ảnh của slide.",
          "en": "the downloaded deck draws the same looks and layouts with PowerPoint shapes you can edit (lines, arrows, rounded cards), with the slides' pictures."
        }
      },
      {
        "tag": "new",
        "text": {
          "vi": "**Infographic dùng cùng mười phong cách**, chọn trong Studio hoặc để AI chọn, đổi được sau khi tạo trên thanh công cụ; poster cũ mở bằng phong cách gần nhất.",
          "en": "**Infographics in the same ten looks**, picked in Studio or by the AI and changed afterwards from the toolbar; older posters open in the closest one."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Video mượt hơn",
          "en": "Smoother videos"
        },
        "text": {
          "vi": "hết tiếng click ở cuối mỗi đoạn đọc, phụ đề chạy theo giọng đọc, ảnh lấp đầy chỗ của nó.",
          "en": "no click at the end of each spoken part, subtitles that follow the voice, and pictures that fill their place."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Subagent chỉ khi bạn nhờ",
          "en": "Subagents only when you ask"
        },
        "text": {
          "vi": "agent dùng subagent khi tin nhắn nhờ dùng (hoặc gọi tên **Subagent model**, \"để DeepSeek code phần client\"), và mọi lượt có subagent đều giao được việc sửa file cho chúng, với cùng khoá và thẻ duyệt như Ultracode. **Models → Agent** có bộ chọn riêng cho **Planning** và **Subagents**.",
          "en": "an agent run uses subagents when your message asks for them (or names the **Subagent model**, \"let DeepSeek code the client\"), and any run with subagents may give one files to change, with the same locks and approval cards as Ultracode. **Models → Agent** has a picker each for **Planning** and **Subagents**."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Artifact của Trev rộng hơn",
          "en": "A wider Trev artifact"
        },
        "text": {
          "vi": "chiếm 60% cửa sổ và kéo rộng hẹp được; bấm đúp để trả lại như cũ.",
          "en": "it takes 60% of the window and can be dragged wider or narrower; double-click puts it back."
        }
      },
      {
        "tag": "improved",
        "text": {
          "vi": "Ô chat không còn hiện banner bảo vệ API trả phí và hạn mức trong ngày.",
          "en": "The chat box no longer shows the paid-API protection and daily quota banners."
        }
      }
    ]
  },
  {
    "version": "1.5.1",
    "date": "2026-12-10",
    "summary": {
      "vi": "Role tạo Video (3–15s, 360p–4K), ảnh Google 1K–8K, tính giá media riêng và chạy subagent tiết kiệm hơn.",
      "en": "Video generation role (3–15s, 360p–4K), 1K–8K Google pictures, separate media pricing, and cheaper subagent runs."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Video",
          "en": "Videos"
        },
        "text": {
          "vi": "vai trò **Video** mới (**Models → Video**) tạo clip ngắn bằng Gemini Omni (key Google) hoặc model video của 9Router/xAI, dài 3 đến 15 giây, 360p đến 4K, ngang hoặc dọc, có thể làm từ một ảnh. Nhờ trong chat, Trev hoặc agent; clip phát ngay dưới câu trả lời, trong **Files** của Trev hoặc trong folder. **⋯ → Test** làm thử một clip ngắn, không lưu.",
          "en": "a new **Video** role (**Models → Video**) makes short clips with Gemini Omni (Google key) or a 9Router/xAI video model, 3 to 15 seconds, 360p to 4K, landscape or portrait, also from a picture. Ask in a chat, a Trev or an agent run; clips play under the answer, in the Trev's **Files** or in the folder. **⋯ → Test** makes a short one that is not kept."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Độ phân giải ảnh",
          "en": "Picture sizes"
        },
        "text": {
          "vi": "ảnh của Google có thể là 1K, 2K, 4K hoặc 8K (mặc định 1K), chọn ở ô Test hoặc nói trong chat.",
          "en": "Google pictures can be 1K, 2K, 4K or 8K (1K unless you ask), from the Test dropdown or in the chat."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Giá ảnh và video",
          "en": "Prices for pictures and videos"
        },
        "text": {
          "vi": "token của riêng ảnh được đếm và tính giá riêng (Nano Banana: khoảng $30 cho 1 triệu); video tính giá theo giây cho từng độ phân giải, có sẵn giá Omni của Google. **Usage** liệt kê ở mục **Pictures** và **Videos**.",
          "en": "a picture's own tokens are counted and priced apart (Nano Banana: about $30 per 1M); videos are priced per second for each resolution, with Google's Omni rates built in. **Usage** lists them under **Pictures** and **Videos**."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Chạy agent rẻ hơn",
          "en": "Cheaper agent runs"
        },
        "text": {
          "vi": "mọi subagent chạy bằng **Subagent model** ở **Models → Agent**, kể cả ở Ultracode, và chỉ sửa file khi agent giao việc sửa, trong thư mục riêng của nó. Nhờ vậy model trả phí lên kế hoạch và kiểm tra, còn model miễn phí đọc và sửa. Trang của subagent hiện model của lượt chạy là **Parent**, kèm logo.",
          "en": "every subagent runs on the **Subagent model** of **Models → Agent**, in Ultracode too, and changes files only when the agent asks it to, in a folder of its own. So a paid model can plan and check while a free one does the reading and the edits. A subagent's page shows the run's model as **Parent**, with its logo."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Mọi chat đều biết app",
          "en": "Every chat knows the app"
        },
        "text": {
          "vi": "chat, Trev và notebook được cho biết, như agent, rằng chúng chạy trong Trev LLM và app có những phần nào, và đọc Help khi bạn hỏi về Trev LLM có gọi tên. Lúc bạn code, \"app này\" vẫn là dự án của bạn.",
          "en": "chats, Trevs and notebooks are told, like agent runs, that they run in Trev LLM and what its places are, and read its Help when you ask about Trev LLM by name. While you code, \"this app\" stays your own project."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Danh sách model chat",
          "en": "Chat model list"
        },
        "text": {
          "vi": "Nano Banana, Gemini Omni và Genie không còn hiện trong model chat.",
          "en": "Nano Banana, Gemini Omni and Genie no longer show among chat models."
        }
      },
      {
        "tag": "improved",
        "text": {
          "vi": "**`pnpm dev`** dùng dữ liệu riêng ở `server/data` trừ khi đặt **DATA_DIR**, nên không mở dữ liệu và key trả phí của app đã cài.",
          "en": "**`pnpm dev`** keeps its own data in `server/data` unless **DATA_DIR** is set, so it does not open the installed app's data and its paid keys."
        }
      }
    ]
  },
  {
    "version": "1.5.0",
    "date": "2026-12-10",
    "summary": {
      "vi": "File Trev có phiên bản & sửa tại chỗ, slide .deck.html, trang sandbox, Agent git worktree, trình duyệt web và Chromium riêng.",
      "en": "Versioned Trev files with in-place editing, .deck.html slides, sandboxed pages, agent worktrees, web browser, and bundled Chromium."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "File Trev có phiên bản",
          "en": "Trev files that keep versions"
        },
        "text": {
          "vi": "file do AI viết, khi đổi sẽ thành phiên bản mới (tối đa 50) thay vì bản sao. File mở cạnh khung chat (toàn màn hình bằng Ctrl + Shift + \\), ở đó bạn xem lại các phiên bản, khôi phục một bản, **Undo** lần sửa gần nhất và **Download** thành Word, PDF hoặc Markdown.",
          "en": "a file the AI wrote gets a new version when it changes (up to 50), instead of a copy. It opens beside the chat (full screen with Ctrl + Shift + \\), where you go back through versions, restore one, **Undo** the last change and **Download** it as Word, PDF or Markdown."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Sửa tại chỗ",
          "en": "Edit in place"
        },
        "text": {
          "vi": "văn bản mở trong trình soạn ghi chú (bảng sắp xếp được, checklist, ảnh chèn bằng **/Image** vào được Word và PDF), bảng tính mở thành ô có tính công thức, slide mở thành từng slide để đổi thứ tự, nhân bản hay xoá. Khi lưu, phần bạn không đụng tới giữ nguyên như đã viết.",
          "en": "documents open in the rich note editor (tables you can sort, checklists, **/Image** pictures that go into Word and PDF), spreadsheets as cells with formulas computed, slides as slides to reorder, copy or remove. Saving keeps what you did not touch as it was written."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Edit with AI",
          "en": "Edit with AI"
        },
        "text": {
          "vi": "bôi đen một phần file rồi nói cần đổi gì; AI chỉ viết lại mục đó (hoặc đúng một đoạn HTML hay code), và bạn thấy bản nháp lớn dần khi AI viết.",
          "en": "select part of a file and say what to change; the AI rewrites only that section (or one exact piece of HTML or code), and you watch its draft grow as it writes."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Mẫu",
          "en": "Templates"
        },
        "text": {
          "vi": "**Add** trong Trev tạo văn bản, slide Markdown, slide HTML đẹp, bảng tính hoặc dashboard.",
          "en": "**Add** in a Trev starts a document, Markdown slides, rich HTML slides, a spreadsheet or a dashboard."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Slide HTML đẹp (.deck.html)",
          "en": "Rich HTML slides (.deck.html)"
        },
        "text": {
          "vi": "bấm thành phần nào cũng chọn được, kéo hoặc dời bằng phím mũi tên, chỉnh vị trí, kích thước, chữ, căn lề, màu và độ trong ở panel thuộc tính. **Present** (F) và ghi chú người nói (N).",
          "en": "click any element to select it, drag or nudge it with the arrow keys, and set its position, size, font, alignment, colours and opacity in a properties panel. **Present** (F) and speaker notes (N)."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Trang như app nhỏ",
          "en": "Pages as small apps"
        },
        "text": {
          "vi": "file .html (hoặc .jsx / .tsx) chạy trong hộp cát không có mạng, Chart.js, D3, Tailwind và React do app cung cấp. Trang có thể giữ dữ liệu riêng, hỏi AI (sau khi hỏi bạn) và đọc một tool MCP, nên dashboard hiện số liệu thật. **Fix with AI** gửi lỗi script của trang vào chat.",
          "en": "an .html (or .jsx / .tsx) file runs in a sandbox with no network, with Chart.js, D3, Tailwind and React served by the app. A page can keep its own data, ask the AI (after asking you), and read an MCP tool, so a dashboard shows live numbers. **Fix with AI** sends a page's script errors to the chat."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Agent trong git worktree",
          "en": "Agent in a git worktree"
        },
        "text": {
          "vi": "**Run settings → Worktree** cho mỗi task chạy trên nhánh riêng, trong một worktree cạnh bản checkout của bạn (bản này giữ nguyên). Tab **Git** hiện các thay đổi và cho commit (có message soạn sẵn), push, mở pull request, hoặc squash vào nhánh gốc.",
          "en": "**Run settings → Worktree** runs each task on a branch of its own, in a worktree beside your checkout, which stays as it is. A **Git** tab shows the changes and lets you commit (with a drafted message), push, open a pull request, or squash into the base branch."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Trình duyệt của agent ra web",
          "en": "Agent browser on the web"
        },
        "text": {
          "vi": "agent mở và dùng được trang web, mỗi trang đều hỏi trước (kể cả ở **Ask only for commands**). Trang được đọc như một dàn ý, mỗi thứ bấm được đánh số ngay tại chỗ, `browser_find` tìm chữ trên trang, và popup đăng nhập thành một tab để agent làm tiếp. Chế độ Local only giữ nó trong máy này.",
          "en": "the agent can open and use pages of the web, each site asked for first (also under **Ask only for commands**). Pages are read as an outline with every clickable thing numbered where it is, `browser_find` finds words on a page, and a sign-in popup becomes a tab the agent goes on in. Local only mode keeps it on this computer."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Chromium riêng của app",
          "en": "The app's own Chromium"
        },
        "text": {
          "vi": "slide, video, ảnh chụp trang và trình duyệt của agent chạy bằng Chromium để trong thư mục dữ liệu, không bao giờ dùng Edge hay Chrome đã cài. Chỉ tải (khoảng 200 MB) khi bạn đồng ý, lần đầu một tính năng cần tới, hoặc ở **Settings → Storage**.",
          "en": "slides, videos, screenshots and the agent's browser run in a Chromium kept in the data folder, never your installed Edge or Chrome. It is downloaded (about 200 MB) only when you agree, the first time a feature needs it, or from **Settings → Storage**."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Agent, thêm nữa",
          "en": "Agent, also"
        },
        "text": {
          "vi": "",
          "en": ""
        },
        "details": {
          "vi": [
            "Phải qua được bước kiểm tra của chính project (test, build, typecheck, lint) mới được báo xong, không thì câu trả lời kết bằng **Not checked: …**.",
            "**Go back to here** ở một bước đưa folder về như lúc bước đó xong; tab Files undo được riêng một lượt, và ô lọc tìm cả chữ trong file.",
            "**Mẫu task** trong menu **+** của ô nhập, và **Export report (Markdown)** ở tab Cost.",
            "**/verify** chạy phần đã đổi đúng như khi dùng thật và kết bằng PASS, FAIL hoặc BLOCKED.",
            "Bỏ công tắc **Plan first**: **/plan** giữ mọi thay đổi lại cho tới khi bạn đã xem kế hoạch. Agent không còn hỏi \"bắt đầu nhé?\".",
            "Chữ bạn gõ kèm **Deny** tới model như câu trả lời của lời gọi đó; `browser_inspect` đọc console và các request lỗi của trang.",
            "Lệnh và script của skill không còn thấy biến môi trường có tên kiểu key, token hay password."
          ],
          "en": [
            "It must pass the project's own checks (tests, build, typecheck, lint) before it says it is done, or its answer ends with **Not checked: …**.",
            "**Go back to here** on a step puts the folder back as that step left it; the Files tab can undo one run alone, and its filter searches inside files.",
            "**Task templates** in the message box's **+** menu, and **Export report (Markdown)** in the Cost tab.",
            "**/verify** runs what changed the way it really runs and ends with PASS, FAIL or BLOCKED.",
            "The **Plan first** switch is gone: **/plan** holds every change until you have seen the plan. The agent no longer asks \"shall I start?\".",
            "Text you type with **Deny** reaches the model as the call's answer; `browser_inspect` reads a page's console and failed requests.",
            "Commands and skill scripts no longer see environment variables named like keys, tokens or passwords."
          ]
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "MCP",
          "en": "MCP"
        },
        "text": {
          "vi": "server kết nối ngay khi app khởi động, nên chat đầu tiên không phải chờ; server nhiều tool thì gửi tên trước, chỉ đọc tham số khi dùng tới.",
          "en": "servers connect when the app starts, so the first chat no longer waits for them; a big server's tools are sent as names first, with their arguments read only when used."
        }
      },
      {
        "tag": "new",
        "text": {
          "vi": "**Giao diện thông minh** lại được vẽ thường hơn, kèm bài luyện tập sau phần bạn đang học.",
          "en": "**Interactive answers** are drawn more often again, with practice problems after something you study."
        }
      },
      {
        "tag": "new",
        "text": {
          "vi": "**Tìm kiếm** chat và usage khớp chữ có dấu hay không dấu.",
          "en": "**Search** of chats and usage matches letters with or without accents."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Phím tắt của riêng bạn",
          "en": "Your own shortcuts"
        },
        "text": {
          "vi": "ở **Help → Keyboard shortcuts**, bấm vào phím của một phím tắt trong **Đi lại trong app** (tìm kiếm, chat mới, Chat, Agent, thanh bên) rồi nhấn tổ hợp mới; ↺ đưa về phím mặc định.",
          "en": "in **Help → Keyboard shortcuts**, click the keys of a **Getting around** shortcut (search, new chat, Chat, Agent, sidebar) and press new ones; ↺ puts back the default."
        }
      },
      {
        "tag": "improved",
        "text": {
          "vi": "**`pnpm dev`** chỉ mở trang khi API đã chạy, nên trang để mở sẵn không còn làm console đầy lỗi proxy lúc khởi động.",
          "en": "**`pnpm dev`** opens the page once the API listens, so a page left open no longer fills the console with proxy errors at start."
        }
      }
    ]
  },
  {
    "version": "1.4.0",
    "date": "2026-12-05",
    "summary": {
      "vi": "Check citations trong Notebook, duyệt dàn ý slide trước khi render, /guide, lịch sử ghi chú và /debug cho Agent.",
      "en": "Notebook citation checks, slide outline review, /guide, note history, and Agent /debug & background commands."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Check citations",
          "en": "Check citations"
        },
        "text": {
          "vi": "nút dưới câu trả lời trong notebook nhờ model đang chọn ở thanh trên đọc từng câu có trích **[n]** cùng các đoạn nguồn nó trích, rồi liệt kê những câu mà nguồn không chứng minh được, kèm lý do. Câu trả lời giữ nguyên.",
          "en": "a button under a notebook answer has the model in the top bar read each sentence that cites **[n]** with the passages it cites, and lists the sentences they do not back, with why. The answer itself is left as it is."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Review the slides first",
          "en": "Review the slides first"
        },
        "text": {
          "vi": "slide và video có thể dừng lại khi vừa viết xong chữ. Đọc và sửa slide (và lời đọc của video) trong Studio, rồi **Make it** mới vẽ ảnh và thu giọng cho phần bạn giữ lại.",
          "en": "slides and videos can stop once their text is written. Read and change the slides (and a video's narration) in Studio, then **Make it** draws the pictures and records the voice only for what you kept."
        }
      },
      {
        "tag": "new",
        "text": {
          "vi": "**/guide** trong chat notebook: tự làm một bài tập hay câu hỏi từng bước, có gợi ý lấy từ nguồn.",
          "en": "**/guide** in a notebook chat: work through one exercise or question yourself, step by step, with hints from the sources."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Lịch sử ghi chú",
          "en": "Note history"
        },
        "text": {
          "vi": "các bản cũ của một ghi chú, lưu lại trước khi agent sửa, nằm trong **History** và khôi phục được.",
          "en": "a note's older texts, kept before the agent changes it, are listed under **History** and can be restored."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Agent",
          "en": "Agent"
        },
        "text": {
          "vi": "",
          "en": ""
        },
        "details": {
          "vi": [
            "**/debug** tìm lỗi từ cách chương trình chạy thật: vài giả thuyết, dòng log để kiểm từng cái, chạy lại, chỉ sửa điều mà log chứng minh, rồi gỡ dòng log.",
            "Lệnh chạy quá 2 phút chuyển sang chạy nền thay vì bị dừng, agent đọc output sau.",
            "Lệnh Git chỉ đọc (`git status`, `diff`, `log`, `show`, `blame`…) không còn phải duyệt, trừ khi config của repo có thể chạy chương trình.",
            "Bước kiểm lệnh nguy hiểm coi thay đổi chưa commit và lịch sử Git là dữ liệu, và hiểu test, build, dev server của project là việc bình thường.",
            "`browser_snapshot` đọc được trang dài quá 4.000 ký tự đầu (`from`).",
            "Agent tìm nguồn cho notebook và thêm trang web mà không cần folder làm việc.",
            "Prompt được chỉnh qua một lượt thử với model thật: câu hỏi thì trả lời, chỉ sửa khi được nhờ, không đụng vào phần chưa commit và chương trình đang chạy của bạn, và chỉ coi là đã kiểm khi một lần build, chạy hay test đã qua."
          ],
          "en": [
            "**/debug** finds a bug from what the program does: a few guesses, log lines that test them, a run, and a fix only the logs prove, then the log lines removed.",
            "A command still running after 2 minutes goes on in the background instead of being stopped, and the agent reads its output later.",
            "Read-only Git commands (`git status`, `diff`, `log`, `show`, `blame`…) no longer ask for approval, unless the repository's config could run a program.",
            "The risky-command check counts uncommitted changes and Git history as data, and knows a project's tests, builds and dev servers are normal work.",
            "`browser_snapshot` reads a long page past its first 4,000 characters (`from`).",
            "The agent finds sources for a notebook and adds web pages without a working folder.",
            "Its prompt was tuned in a test with a real model: a question gets an answer and a fix only when asked, your uncommitted work and running programs are left alone, and a run counts as checked only after a build, run or test that passed."
          ]
        }
      },
      {
        "tag": "new",
        "text": {
          "vi": "**Settings** và menu **Manage** hiện phiên bản app.",
          "en": "**Settings** and the **Manage** menu show the app's version."
        }
      },
      {
        "tag": "improved",
        "text": {
          "vi": "**OCR** đọc trang ở dạng xám, chữ màu không còn bị bỏ sót.",
          "en": "**OCR** reads pages in grey, so coloured text is no longer dropped."
        }
      }
    ]
  },
  {
    "version": "1.3.0",
    "date": "2026-12-04",
    "summary": {
      "vi": "Tìm nguồn web & học thuật, Compare/Research Studio, Manage → Tools, bộ lọc Provider/Guardrails và trình soạn Notes mới (gồm 1.2.4).",
      "en": "Web & academic source search, Studio Compare/Research, Manage → Tools, Provider guardrails, and rich Notes editor (incl. 1.2.4)."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Tìm nguồn trên web",
          "en": "Find sources on the web"
        },
        "text": {
          "vi": "ô tìm ở đầu cột **Sources** của notebook tìm nguồn **Web**, **News** hoặc **Academic**. **Search** tìm khoảng mười nguồn trong chưa tới một phút; **Deep research** lên kế hoạch, đọc các trang rồi viết báo cáo. Cả hai chạy ở nền, rồi **Discover sources** cho bạn tick nguồn muốn thêm (PDF thêm thành file, trang web thành văn bản). **Add sources** gợi ý từ khóa tìm dựa trên tên các nguồn, và chat notebook cũng tìm nguồn khi bạn nhờ (\"tìm thêm nguồn về…\").",
          "en": "a search box at the top of a notebook's **Sources** looks for **Web**, **News** or **Academic** sources. **Search** finds about ten in under a minute; **Deep research** plans, reads the pages and writes a report. Both run in the background, then **Discover sources** lets you tick what to import (a PDF as a file, a page as its text). **Add sources** suggests searches from your sources' names, and a notebook chat can find sources when you ask (\"find more sources on…\")."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Tìm bài báo khoa học",
          "en": "Academic search"
        },
        "text": {
          "vi": "Semantic Scholar, arXiv, OpenAlex, Crossref và PubMed, gộp lại để mỗi bài chỉ hiện một lần, kèm PDF mở tìm qua Unpaywall. Bài chỉ được đọc từ nhà xuất bản hoặc kho mở.",
          "en": "Semantic Scholar, arXiv, OpenAlex, Crossref and PubMed, merged so each paper shows once, with open PDFs found through Unpaywall. Papers are only read from their publisher or an open archive."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Engine tìm kiếm web",
          "en": "Web search engines"
        },
        "text": {
          "vi": "**Manage → Tools → Web search** chọn các engine mà `web_search` của Agent và ô tìm của notebook dùng, cho Web, News và Academic. Engine được thử theo thứ tự bạn xếp; engine nào hết lượt, bị từ chối, lỗi hoặc chạm giới hạn ngày thì engine sau làm thay. Tool tìm kiếm của server MCP (Tavily, Exa, Brave…) cũng thêm được làm engine.",
          "en": "**Manage → Tools → Web search** sets the engines that the Agent's `web_search` and a notebook's search try, for Web, News and Academic. They go in your order, the next one taking over when one is out of credit, refused, failing or at its daily limit. Add the search tool of an MCP server (Tavily, Exa, Brave…) as an engine."
        }
      },
      {
        "tag": "new",
        "text": {
          "vi": "**Compare table** (Studio): mỗi nguồn một hàng, mỗi câu hỏi một cột, câu trả lời nào cũng dựa trên một đoạn nguồn đã đối chiếu. Câu trả lời trong một cột sắp được thành đồng ý / có thể mâu thuẫn / khác điều kiện / chỉ một nguồn. Xuất CSV, Markdown hoặc lưu thành ghi chú.",
          "en": "**Compare table** (Studio): one row per source, one column per question, every answer resting on a checked passage. A column's answers can be sorted into agree / may conflict / different conditions / only one source. Export to CSV or Markdown, or save as a note."
        }
      },
      {
        "tag": "new",
        "text": {
          "vi": "**Research report** (Studio): dàn ý gợi ý từ các nguồn để bạn sửa, rồi mỗi mục được viết từ đoạn nguồn của nó với trích dẫn đã đối chiếu. Báo cáo trình bày như một tài liệu có mục lục, bảng và hình, ở mức **Standard**, **Detailed** hoặc **Interactive** (biểu đồ, kèm sơ đồ tư duy, quiz hay flashcard ở chỗ cần), và lưu thành ghi chú.",
          "en": "**Research report** (Studio): an outline suggested from the sources for you to edit, then each section written from its passages with checked quotes. It is laid out as a document with contents, tables and figures, at **Standard**, **Detailed** or **Interactive** depth (charts, plus a mind map, quiz or flashcards where they help), and saved as a note."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Studio",
          "en": "Studio"
        },
        "text": {
          "vi": "các ô chia nhóm Study, Present, Analyse; bộ lọc theo loại cho những gì đã tạo; thẻ Studio trong chat và báo cáo thu gọn được.",
          "en": "tiles grouped as Study, Present and Analyse; a type filter on what was made; Studio cards in chats and reports fold away."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "MCP",
          "en": "MCP"
        },
        "text": {
          "vi": "danh mục chọn lọc hơn một trăm server theo nhóm (Search, Research & study, Browser, Apps, Design & web, On this computer…), mỗi server có logo. Bộ lọc nhóm chọn nhiều, tìm trong **MCP Registry** chính thức, và hộp thêm server nhận cả lệnh trên một dòng.",
          "en": "a curated catalog of over a hundred servers in groups (Search, Research & study, Browser, Apps, Design & web, On this computer…), with a logo each. A multi-choice group filter, a search of the official **MCP Registry**, and an add form that takes the command as one line."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Skill",
          "en": "Skills"
        },
        "text": {
          "vi": "lưới chia On và Off, menu **Create** (nhờ Agent, điền form, file .zip hoặc thư mục) và menu **⋯** cho từng skill: Use now, Edit with the Agent, Edit manually, Download, Replace with a .zip, Available in, Turn off, Delete. Agent sửa từng file của skill (`skill_write`).",
          "en": "a grid split into On and Off, a **Create** menu (with the Agent, a form you fill in, a .zip or a folder) and a **⋯** menu per skill: Use now, Edit with the Agent, Edit manually, Download, Replace with a .zip, Available in, Turn off, Delete. The Agent edits one file of a skill at a time (`skill_write`)."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Skill có sẵn",
          "en": "Built-in skills"
        },
        "text": {
          "vi": "**trev-search-lite** được cài sẵn; **trev-brainstorming**, **trev-perspective** và **trev-prompt** nằm ở mục **Suggested**, bấm **+** để thêm.",
          "en": "**trev-search-lite** comes installed; **trev-brainstorming**, **trev-perspective** and **trev-prompt** wait under **Suggested** with a **+**."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Agent",
          "en": "Agent"
        },
        "text": {
          "vi": "khung trình duyệt có nút Stop ngay trên trang và hiện con trỏ; tool notebook thêm nguồn bằng URL và không còn ghi đè ghi chú nếu bạn không yêu cầu.",
          "en": "the browser view has an in-page Stop and shows the pointer; notebook tools add a source by its URL and no longer overwrite a note unless asked."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Provider",
          "en": "Providers"
        },
        "text": {
          "vi": "**Settings → Providers** giờ là một danh mục chia ba nhóm (Cloud, Local, API Key Providers) với các tab **All / Cloud / Local / Paid**; bấm một thẻ để nối, hoặc thêm bất kỳ server **OpenAI**, **Anthropic** hay **Google Compatible** nào. Mỗi provider có trang riêng với các tab **Connection**, **Models** và **Guardrails**, và **Test All** kiểm tra mọi kết nối một lượt.",
          "en": "**Settings → Providers** is now a catalog in three groups (Cloud, Local, API Key Providers) with **All / Cloud / Local / Paid** tabs; click a card to connect it, or add any **OpenAI**, **Anthropic** or **Google Compatible** server. Each provider has its own page with **Connection**, **Models** and **Guardrails** tabs, and **Test All** checks every connection at once."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Giới hạn cho API key trả phí",
          "en": "Guardrails for paid API keys"
        },
        "text": {
          "vi": "provider đánh dấu **Paid** không bao giờ được **Auto** chọn hay dùng để đặt tiêu đề, tóm tắt (**Manual pick only**), dừng ở **hạn mức token mỗi ngày** (mặc định 500.000, có **Allow once**), cho lượt agent giới hạn bước và token riêng, hỏi trước khi gửi prompt trên 80.000 token, và chặn vòng lặp gọi dồn dập hay lỗi liên tiếp. **Unrestricted** tắt hết; **Reset defaults** bật lại.",
          "en": "a provider marked **Paid** is never picked by **Auto** or used for titles and summaries (**Manual pick only**), stops at a **daily token limit** (500,000 by default, with **Allow once**), gives agent runs their own step and token limits, asks before a prompt over 80,000 tokens, and halts a loop of fast requests or repeated errors. **Unrestricted** turns them off; **Reset defaults** brings them back."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Trang Tools",
          "en": "Tools page"
        },
        "text": {
          "vi": "**Manage → Tools** gom **Skills** và **MCP** vào một chỗ (`/tools/skills`, `/tools/mcp`).",
          "en": "**Manage → Tools** holds **Skills** and **MCP** in one place (`/tools/skills`, `/tools/mcp`)."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Skill",
          "en": "Skills"
        },
        "text": {
          "vi": "mỗi skill có **Availability** (Chat & Agent, Chat only hay Agent only) và công tắc **Manual only** để skill không nằm trong prompt cho tới khi bạn gõ `/tên`; đặt được ở trang của skill hoặc trong front matter (`scope`, `manual`).",
          "en": "each skill has an **Availability** (Chat & Agent, Chat only or Agent only) and a **Manual only** switch that keeps it out of the prompt until you type `/name`; both can be set in the skill's page or in its front matter (`scope`, `manual`)."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Ô Context",
          "en": "Context panel"
        },
        "text": {
          "vi": "phần chia nhỏ gom thành **System & built-in**, **Custom & extensions** (có **Memory files**, skill và từng server MCP) và **Conversation**; mở từng dòng để xem mỗi tool, skill, file tốn bao nhiêu token. Thanh có vạch auto-compact (90%), và chat notebook hiện phần Studio đã tốn trong lúc chat mở.",
          "en": "the breakdown is grouped into **System & built-in**, **Custom & extensions** (with **Memory files**, skills and each MCP server) and **Conversation**; rows open to show each tool, skill and file with its tokens. The bar marks the auto-compact point (90%), and notebook chats show what Studio spent while the chat was open."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Ghi chú",
          "en": "Notes"
        },
        "text": {
          "vi": "trình soạn mới với menu `/`, phím tắt Markdown, thanh công cụ khi bôi đen, nhãn trích dẫn, nút chuyển Source/Draft và tự lưu.",
          "en": "a rich editor with a slash menu, Markdown shortcuts, a selection toolbar, citation pills, a Source/Draft toggle and autosave."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Studio",
          "en": "Studio"
        },
        "text": {
          "vi": "mỗi mục hiện chi phí, và menu **⋮** dừng được mục đang tạo.",
          "en": "each item shows what it cost, and its **⋮** menu can stop it while it is being made."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Giao diện",
          "en": "Look"
        },
        "text": {
          "vi": "panel bên mờ kiểu kính, và **Lite mode** (Settings → Appearance) tắt hiệu ứng mờ và chuyển động cho máy yếu.",
          "en": "frosted side panels, and **Lite mode** (Settings → Appearance) that turns off blur and animations on slower computers."
        }
      },
      {
        "tag": "fixed",
        "title": {
          "vi": "Sửa lỗi",
          "en": "Fixes"
        },
        "text": {
          "vi": "rà soát bảo mật và độ ổn định của server và client (stream chat, bộ đọc SSE, quiz, rò bộ nhớ), cùng bộ test chạy tách biệt với kiểm tra trung thực.",
          "en": "a security and reliability audit of the server and the client (chat streaming, the SSE reader, quizzes, memory leaks), and a test suite that runs isolated with honest assertions."
        }
      }
    ]
  },
  {
    "version": "1.2.3",
    "date": "2026-11-29",
    "summary": {
      "vi": "Trang Agent kiểu chat mới, trích dẫn [n]?, trang Models & Roles mới, Usage redesigned, kéo thả Skill và đăng nhập MCP.",
      "en": "Redesigned Agent & Usage pages, [n]? citation checks, Chat models/Roles views, drag-and-drop Skills, and MCP sign-in."
    },
    "items": [
      {
        "tag": "new",
        "title": {
          "vi": "Trang Agent",
          "en": "Agent page"
        },
        "text": {
          "vi": "bày như một chat mới, ô nhập ở dưới cùng. Thẻ **Where it works** liệt kê các project gần nhất và **Conversation (No project)**, chân thẻ có **New project**, **Notebooks**, Trev được đọc và **Settings**; thẻ **Study** chứa các việc học. **Run settings** gom Plan first, Limits và **Progress notes** mới; Approval chọn ngay trong ô nhập, project chọn ở dải phía trên.",
          "en": "laid out like a new chat, with the message box at the bottom. A **Where it works** card lists your latest projects and **Conversation (No project)**, with **New project**, **Notebooks**, a Trev to read and **Settings** at its foot; a **Study** card holds the study jobs. **Run settings** gathers Plan first, Limits and the new **Progress notes**; Approval is picked in the message box and the project on the strip above it."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Subagent",
          "en": "Subagents"
        },
        "text": {
          "vi": "chạy bằng chính model của lượt (subagent đọc thấp hơn một mức effort, worker giữ nguyên), trừ khi bạn ghi tên model khác trong việc giao, ở bất kỳ provider nào bạn được dùng.",
          "en": "they run on the run's own model (one effort level lower for readers, the same for workers) unless you name another in your task, from any provider you may use."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Trích dẫn",
          "en": "Citations"
        },
        "text": {
          "vi": "câu trả lời của agent về notebook trích đoạn bằng **[n]** mở được nguồn. Phần AI tự đọc được trích theo từng trang PDF, hoặc từng đoạn với nguồn khác. Trích dẫn gần như không khớp đoạn nó chỉ tới hiện **[n]?** màu hổ phách, kèm gợi ý đoạn khớp hơn.",
          "en": "agent answers about notebooks cite passages with **[n]** that open the source. What the AI reads itself is cited per PDF page, or per part of other sources. A citation that barely matches the passage it points to shows as an amber **[n]?**, with a closer passage suggested."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Models",
          "en": "Models"
        },
        "text": {
          "vi": "hai chế độ xem, **Chat models** và **Roles** (mỗi việc một thẻ: Embedding, Reranker, Image, Voice, Title, Decision, Agent Plan và Subagent). Mọi vai trò dùng chung kiểu bảng với Chat models và menu **⋯**, giá gõ trong ô bật ra từ cột **Price** (model vẽ có giá theo ảnh), cột context hiện đủ giới hạn của model.",
          "en": "two views, **Chat models** and **Roles** (a card per job: Embedding, Reranker, Image, Voice, Title, Decision, Agent Plan and Subagent). Every role uses the same table as chat models with a **⋯** menu, prices are typed in a popover from the **Price** column (per picture for image models), and the context column shows the model's whole limit."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "Usage",
          "en": "Usage"
        },
        "text": {
          "vi": "ô tổng gọn kèm biểu đồ nhỏ, biểu đồ vùng xếp chồng tách theo loại token, model, provider hoặc việc, chọn token / số lần gọi / tiền cho mọi biểu đồ, câu trả lời chat gom theo chế độ (Agent, Notebook, Trev, chat thường), model gom chung giữa các provider.",
          "en": "compact totals with sparklines, a stacked area chart split by token type, model, provider or use, tokens / requests / cost for every chart, chat replies grouped by mode (Agent, Notebook, Trev, Ordinary), and models grouped across providers."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Skill",
          "en": "Skills"
        },
        "text": {
          "vi": "thả file `.zip` hay thư mục skill vào trang Skills để cài; notebook cũng nhận thư mục thả vào.",
          "en": "drop a `.zip` or a skill folder onto the Skills page to install it; notebooks take dropped folders too."
        }
      },
      {
        "tag": "improved",
        "title": {
          "vi": "MCP",
          "en": "MCP"
        },
        "text": {
          "vi": "server HTTP cần đăng nhập, như `https://mcp.notion.com/mcp` của Notion, hiện nút **Sign in** trên thẻ và app giữ phiên đăng nhập. Tool của mỗi server bật/tắt được từng cái (hoặc **All on** / **All off**); tool đã tắt không gửi cho AI nữa, nên server lớn không còn chiếm hết context.",
          "en": "HTTP servers that need a sign-in, such as Notion's `https://mcp.notion.com/mcp`, show **Sign in** on their card and the app keeps the sign-in. Each server's tools can be switched on or off one by one (or **All on** / **All off**); tools that are off are not sent to the AI, so a big server no longer fills the context."
        }
      },
      {
        "tag": "new",
        "title": {
          "vi": "Desktop",
          "en": "Desktop"
        },
        "text": {
          "vi": "server đi kèm hiện tên `trev-llm-server.exe` trong Task Manager, hộp chọn file có icon của app.",
          "en": "the bundled server shows as `trev-llm-server.exe` in Task Manager, and the app's icon is on its file pickers."
        }
      }
    ]
  }
];
