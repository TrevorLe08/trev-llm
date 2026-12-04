# trim

Shorten an existing prompt.

- Keep every constraint, number, format rule and fact; remove filler and duplicates.
- Add no new placeholders or facts.
- Do not change how strong a constraint is: "khoảng 3 câu" stays "khoảng", not "tối đa"; "nên" stays "nên", not "phải"; "không" does not become "tuyệt đối không".
- Fit the prompt to the four blocks only if that does not lose content. Do not move rules into [Đầu ra] when they are not output format.
- Report the saving as a rough percentage, then `Đã bỏ:` with up to 5 ideas of the original no longer kept, or "không có". A heavy cut of a long prompt rarely loses nothing; this line lets the user see what went.

## Worked reply

Request: `!trim` + prompt gốc "Bạn là trợ lý rất giỏi, vui lòng dịch đoạn sau sang tiếng Anh, giữ giọng trang trọng, khoảng 100 từ nhé, cảm ơn: {{đoạn}}"

Chế độ: TRIM

```
Dịch sang tiếng Anh, giọng trang trọng, khoảng 100 từ: {{đoạn}}
```

Giảm ~50%.

Đã bỏ: không có (chỉ bỏ lời chào, "trợ lý rất giỏi", "vui lòng", "cảm ơn").

Note what stays: "khoảng 100 từ" is not turned into "tối đa 100 từ", and no new placeholder is added.
