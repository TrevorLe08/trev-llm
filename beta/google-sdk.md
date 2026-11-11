# Google Gen AI SDK: chat, ảnh, giọng, embedding và video gọi thế nào

**Trạng thái:** chat, embedding, ảnh và giọng đã chuyển sang SDK từ 11/11/2026 (`server/src/models/gemini.ts`, `server/src/models/endpoint.ts`, `server/src/chat/images.ts`). Video (Veo) mới tìm hiểu, chưa làm.
**Ngày viết:** 11/11/2026. Đọc từ file kiểu của `@google/genai` 2.32.0 (`node_modules/@google/genai/dist/node/node.d.ts`), và liệt kê model bằng key AI Studio gói free của máy này.

## Vì sao dùng SDK

Bộ SDK chính thức của Google cho cả Gemini API (AI Studio) và Vertex AI là **Google Gen AI SDK**: gói `@google/genai` cho JS/TS, `google-genai` cho Python, `google.golang.org/genai` cho Go. Trước đây app gọi Gemini qua lớp tương thích OpenAI của Google (`/v1beta/openai`) cho chat, và gọi REST bằng tay cho embedding, ảnh và giọng. Giờ tất cả đi qua một client:

```ts
new GoogleGenAI({ apiKey, httpOptions: { baseUrl, retryOptions: { attempts: 1 } } })
```

- **`baseUrl`:** chỉ là gốc của API, vì SDK tự thêm `v1beta`. Hàm `googleBase()` cắt `/v1beta` và `/v1beta/openai` nếu người dùng gõ vào.
- **`retryOptions`:** để `attempts: 1`, vì mặc định SDK thử lại 5 lần với lỗi 408, 429 và 5xx. App tự quyết khi nào chờ, ví dụ giọng đọc chờ khi gặp 429.
- **Vertex AI:** dùng `vertexai: true` (bản mới gọi là `enterprise`), kèm `project` và `location`, xác thực qua google-auth-library. App chưa hỗ trợ.

## Từng việc

| Việc | Hàm SDK | REST bên dưới | Ghi chú |
|---|---|---|---|
| Danh sách model | `ai.models.list({ config: { pageSize: 1000 } })`, lặp bằng `for await` | `GET /v1beta/models` | Mỗi model có `supportedActions`, `inputTokenLimit`, `thinking`, `displayName`. App lọc theo việc: `generateContent` cho chat, `embedContent` cho embedding, tên chứa `image` cho ảnh, tên chứa `tts` cho giọng |
| Chat có stream | `ai.models.generateContentStream({ model, contents, config })` | `:streamGenerateContent?alt=sse` | `config`: `systemInstruction`, `tools: [{ functionDeclarations }]` (schema JSON qua `parametersJsonSchema`), `toolConfig.functionCallingConfig.mode` (`ANY` để bắt buộc gọi tool), `thinkingConfig`, `abortSignal`. Xem phần dưới |
| Embedding | `ai.models.embedContent({ model, contents: [...] })` | `:batchEmbedContents` | Mỗi văn bản là một `Content` riêng, cả lô đi trong một lần gọi. `gemini-embedding-001` trả vector 3072 chiều; có `outputDimensionality` và `taskType` nếu cần |
| Ảnh (Gemini, "Nano Banana") | `ai.models.generateContent` với `responseModalities: ['TEXT','IMAGE']`, `imageConfig: { aspectRatio }` | `:generateContent` | Ảnh gốc gửi vào dạng `inlineData` để sửa. Ảnh về trong `inlineData` của một phần trả lời |
| Ảnh (Imagen) | `ai.models.generateImages({ model, prompt, config: { numberOfImages, aspectRatio } })` | `:predict` | Chỉ vẽ từ chữ. SDK còn có `editImage`, `upscaleImage`, `recontextImage`, `segmentImage` (chưa thử). Key free của máy này không thấy model Imagen nào |
| Giọng đọc | `ai.models.generateContent` với `responseModalities: ['AUDIO']`, `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName` | `:generateContent` | Trả PCM 16-bit, 24 kHz (`audio/L16;codec=pcm;rate=24000`), app bọc thành WAV. Có `multiSpeakerVoiceConfig` cho nhiều người nói trong một lần gọi (chưa dùng). Câu quá ngắn như "Xin chào" bị 400 "should only be used for TTS" (T26) |
| Video (Veo) | `ai.models.generateVideos({ model, source: { prompt, image? }, config })`, rồi hỏi lại bằng `ai.operations.getVideosOperation({ operation })` tới khi `done` | `:predictLongRunning` | `config`: `aspectRatio`, `durationSeconds`, `resolution`, `generateAudio`, `negativePrompt`, `numberOfVideos`, `lastFrame`, `referenceImages`. Kết quả nằm ở `operation.response.generatedVideos[0].video` (`uri` hoặc `videoBytes`). Tải về bằng `ai.files.download({ file, downloadPath })`. Key free không có model Veo |

## Chat: những chỗ khác lớp OpenAI

- **Chữ ký thought (thought signature):** Gemini 3 gắn `thoughtSignature` vào phần trả lời, nhất là lời gọi tool đầu tiên của một lượt. Lượt có tool phải được gửi lại kèm chữ ký, nếu không thì bị 400.
  - App lưu nguyên các phần của lượt vào `extra` của lời gọi tool đầu tiên (`{ gemini: Part[] }`), giống cách làm với Claude.
  - Lượt cũ viết qua lớp OpenAI thì lấy chữ ký từ `extra_content.google.thought_signature`.
  - Lượt do model khác viết thì dùng giá trị thay thế mà Google đưa ra: `skip_thought_signature_validator`.
- **Id của lời gọi tool:** Gemini có thể không đặt id. Khi đó app tự đặt (`gen_…`) và không gửi id đó lên. Kết quả tool khớp với lời gọi theo tên và thứ tự.
- **Thinking:**
  - Gemini 3 trở lên dùng `thinkingLevel` (`MINIMAL`, `LOW`, `MEDIUM`, `HIGH`).
  - Gemini 2.5 dùng `thinkingBudget` tính bằng token (`0` là tắt, chỉ Flash tắt được).
  - `includeThoughts: true` để hiện phần tóm tắt suy nghĩ khi đang chạy.
- **Kết thúc:** `finishReason` là `STOP`, `MAX_TOKENS`, `SAFETY` và các lý do chặn khác, hoặc `MALFORMED_FUNCTION_CALL`. App đổi sang `stop`, `length`, `content_filter`. Lượt dừng mà không có gì để hiện thì báo lỗi kèm `finishMessage`.
- **Token:** `usageMetadata` gồm `promptTokenCount` (đã gồm phần cache), `candidatesTokenCount`, `thoughtsTokenCount` và `cachedContentTokenCount` (cache ngầm).

## Nếu làm video bằng Veo

Khác với [video.md](video.md): file đó ghép slide với podcast. Veo thì tự sinh cả đoạn phim từ chữ hoặc từ ảnh.

1. Tab **Video** trên trang Models, như tab Image: lọc model theo tên `veo` và `predictLongRunning`.
2. Một job chạy nền giống Studio: gọi `generateVideos`, lưu `operation.name`, cứ khoảng 10 s hỏi lại một lần, ghi tiến độ vào cột `progress`.
3. Xong thì tải file về `data/` và phát trong trình duyệt bằng `<video>`.
4. **Rủi ro:**
   - Veo tốn tiền và không có ở gói free.
   - Mỗi đoạn chỉ vài giây (`durationSeconds`), nên muốn video dài phải ghép nhiều đoạn.
   - Đoạn chạy có thể mất vài phút, server khởi động lại giữa chừng thì phải hỏi lại theo `operation.name` đã lưu.
