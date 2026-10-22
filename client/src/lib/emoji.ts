// Where the picture of an emoji is: public/emoji/<codepoints>.png, made by scripts/emoji.mjs ("🚀" → 1f680,
// "❤️" → 2764-fe0f, "🧑‍💻" → 1f9d1-200d-1f4bb).
export const emojiUrl = (emoji: string) => `/emoji/${Array.from(emoji, (c) => c.codePointAt(0)!.toString(16).padStart(4, '0')).join('-')}.png`;
