import type { HelpLang } from './sections.ts';

// The "Interactive UI gallery" guide: one live ```ui block of every kind, drawn by the same components as a chat answer
// (so it can be clicked, dragged and ticked). The blocks are objects turned into JSON here, which keeps their quotes and
// backslashes right; guides.test.ts checks that each one parses.
export function gallery(lang: HelpLang) {
  const t = (vi: string, en: string) => (lang === 'vi' ? vi : en);
  const ui = (block: object) => `\`\`\`ui\n${JSON.stringify(block)}\n\`\`\``;
  const part = (n: number, name: string, what: string, ask: string, block: object) => `## ${n}. ${name}\n\n${what}\n\n> ${t('Thử hỏi', 'Try asking')}: “${ask}”\n\n${ui(block)}`;
  // a Studio view, drawn by HelpSectionPage where {{studio:<kind>}} stands (StudioDemo.tsx)
  const studio = (n: number, kind: string, name: string, what: string) => `## ${n}. ${name}\n\n${what}\n\n> ${t('Cách làm', 'How')}: ${t(`bấm **${name}** trong cột Studio của notebook, hoặc nhờ trong chat notebook.`, `click **${name}** in a notebook's Studio column, or ask in the notebook's chat.`)}\n\n{{studio:${kind}}}`;

  return [
    t(
      'Trang này là các giao diện thông minh **thật**, vẽ bằng đúng các thành phần dùng trong chat: bấm, kéo, tick, gõ số đều được. Mỗi loại có một câu gợi ý để nhờ AI làm giống vậy. Cách bật và các lưu ý ở [Giao diện thông minh](/help/interactive).\n\nỞ đây không có ô chat, nên các nút đưa câu hỏi vào ô chat (nút dưới khối, thẻ bấm được, nút gửi của form) không làm gì. Số liệu chỉ là ví dụ.',
      'These are **real** interactive answers, drawn by the same components as in the chat: you can click, drag, tick and type in them. Each kind comes with a prompt to get one like it from the AI. How to turn them on and what to know is in [Interactive answers](/help/interactive).\n\nThere is no chat box here, so buttons that put a prompt in the chat box (buttons under a block, clickable tiles, a form\'s button) do nothing. The numbers are only examples.',
    ),

    part(1, t('Thẻ số liệu', 'Stat cards'), t('Vài con số chính, kèm mũi tên tăng giảm, dòng chú thích và thanh tiến độ.', 'A few key numbers with up or down arrows, a caption and a progress bar.'), t('Tóm tắt kết quả kinh doanh quý này thành vài con số chính', "Sum up this quarter's results in a few key numbers"), {
      type: 'stats',
      title: t('Kết quả quý 3', 'Q3 results'),
      items: [
        { label: t('Doanh thu', 'Revenue'), value: '1,28', unit: t('tỷ đ', 'bn'), trend: 'up', text: t('+12% so với quý 2', '+12% on Q2'), icon: 'money' },
        { label: t('Khách hàng mới', 'New customers'), value: '342', progress: 68, text: t('68% mục tiêu quý', '68% of the target'), icon: 'users' },
        { label: t('Giữ chân khách', 'Retention'), value: '91', unit: '%', trend: 'up', icon: 'heart' },
        { label: t('Đơn hoàn trả', 'Returns'), value: '2,1', unit: '%', trend: 'down', icon: 'cart' },
      ],
      note: t('Số liệu ví dụ.', 'Example numbers.'),
      actions: [{ label: t('Phân tích sâu hơn', 'Dig deeper'), prompt: t('Phân tích vì sao doanh thu quý 3 tăng', 'Explain why Q3 revenue grew') }],
    }),

    part(2, t('Biểu đồ', 'Chart'), t('Cột, đường hoặc tròn. Rê chuột lên điểm để xem giá trị.', 'Bar, line or pie. Hover a point to see its value.'), t('Vẽ biểu đồ số lượt truy cập 8 tuần qua của web và app', 'Chart the visits of the web and the app over the last 8 weeks'), {
      type: 'chart',
      kind: 'line',
      title: t('Lượt truy cập theo tuần', 'Visits by week'),
      labels: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'].map((w) => (lang === 'vi' ? w : w.replace('T', 'W'))),
      series: [
        { name: 'Web', values: [24, 37, 32, 51, 48, 70, 84, 90] },
        { name: 'App', values: [10, 14, 22, 25, 33, 41, 46, 58] },
      ],
      unit: t('nghìn', 'k'),
    }),

    part(3, t('Bảng', 'Table'), t('Bấm tiêu đề cột để sắp xếp, cột số sắp theo số. Bảng hơn 8 dòng có ô lọc.', 'Click a column header to sort; a column of numbers sorts by number. Tables of more than 8 rows get a filter box.'), t('Lập bảng các ngôn ngữ lập trình phổ biến: năm ra đời, kiểu, dùng cho gì', 'Make a table of popular programming languages: year, kind, what for'), {
      type: 'table',
      title: t('Ngôn ngữ lập trình', 'Programming languages'),
      columns: [t('Ngôn ngữ', 'Language'), t('Năm', 'Year'), t('Kiểu', 'Typing'), t('Dùng nhiều cho', 'Mostly for')],
      rows: [
        ['C', '1972', t('Tĩnh', 'Static'), t('Hệ điều hành, nhúng', 'Operating systems, embedded')],
        ['C++', '1985', t('Tĩnh', 'Static'), t('Game, hiệu năng cao', 'Games, high performance')],
        ['Python', '1991', t('Động', 'Dynamic'), t('AI, dữ liệu, script', 'AI, data, scripts')],
        ['Java', '1995', t('Tĩnh', 'Static'), t('Doanh nghiệp, Android', 'Enterprise, Android')],
        ['JavaScript', '1995', t('Động', 'Dynamic'), 'Web'],
        ['PHP', '1995', t('Động', 'Dynamic'), t('Web phía server', 'Server-side web')],
        ['C#', '2000', t('Tĩnh', 'Static'), t('Ứng dụng Windows, game Unity', 'Windows apps, Unity games')],
        ['Go', '2009', t('Tĩnh', 'Static'), t('Dịch vụ mạng, cloud', 'Network services, cloud')],
        ['Rust', '2015', t('Tĩnh', 'Static'), t('Hệ thống an toàn bộ nhớ', 'Memory-safe systems')],
        ['TypeScript', '2012', t('Tĩnh', 'Static'), t('Web lớn', 'Large web apps')],
      ],
    }),

    part(4, t('Máy tính', 'Calculator'), t('Kéo thanh trượt hoặc gõ số, kết quả tính lại ngay. Kết quả có thể kèm thanh tiến độ.', 'Drag a slider or type a number and the results update at once. A result can come with a progress bar.'), t('Làm máy tính ngân sách tháng và mục tiêu tiết kiệm của mình', 'Make a calculator for my monthly budget and savings goal'), {
      type: 'calculator',
      title: t('Ngân sách và mục tiêu tiết kiệm', 'Budget and savings goal'),
      inputs: [
        { id: 'income', label: t('Thu nhập mỗi tháng', 'Monthly income'), min: 5e6, max: 1e8, step: 5e5, value: 15e6, unit: 'đ' },
        { id: 'spend', label: t('Chi tiêu mỗi tháng', 'Monthly spending'), min: 0, max: 1e8, step: 5e5, value: 85e5, unit: 'đ' },
        { id: 'goal', label: t('Mục tiêu tiết kiệm', 'Savings goal'), min: 1e7, max: 1e9, step: 5e6, value: 1e8, unit: 'đ' },
        { id: 'have', label: t('Đang có', 'Saved so far'), min: 0, max: 1e9, step: 1e6, value: 25e6, unit: 'đ' },
      ],
      outputs: [
        { id: 'left', label: t('Còn lại mỗi tháng', 'Left each month'), expr: 'income - spend', unit: 'đ', digits: 0 },
        { label: t('Tỷ lệ để dành', 'Saving rate'), expr: 'left / income * 100', unit: '%', digits: 0 },
        { label: t('Tiến độ mục tiêu', 'Progress to the goal'), expr: 'min(100, have / goal * 100)', unit: '%', digits: 0, bar: true },
        { label: t('Số tháng nữa', 'Months to go'), expr: 'ceil(max(0, goal - have) / max(left, 1))', unit: t('tháng', 'months'), digits: 0 },
      ],
    }),

    part(5, 'Checklist', t('Tick việc đã xong, thêm việc mới, xóa việc. Nhiều danh sách thì có nút chuyển. Dạng theo bước xem ở mục 15.', 'Tick what is done, add tasks, remove them. Several lists get buttons to switch. Steps in order: see part 15.'), t('Lên checklist chuẩn bị đi Đà Lạt 3 ngày', 'Make a checklist for a 3-day trip to the mountains'), {
      type: 'checklist',
      title: t('Chuẩn bị chuyến đi', 'Getting ready for the trip'),
      groups: [
        { name: t('Hành lý', 'Luggage'), items: [t('Áo khoác ấm', 'A warm jacket'), t('Sạc dự phòng', 'A power bank'), t('Giấy tờ tùy thân', 'ID'), t('Thuốc cá nhân', 'Personal medicine')] },
        { name: t('Trước khi đi', 'Before leaving'), items: [t('Đặt phòng', 'Book the room'), t('Xem dự báo thời tiết', 'Check the weather'), t('Khóa ga và điện', 'Turn off gas and power')] },
      ],
    }),

    part(6, t('Thẻ', 'Cards'), t('Lưới hoặc danh sách thẻ có icon. Có nhóm thì hiện chip lọc, hơn 6 thẻ thì có ô tìm. Thẻ có câu hỏi thì bấm được.', 'A grid or list of tiles with icons. Groups give filter chips; more than 6 tiles get a search box. A tile with a prompt can be clicked.'), t('Cho mình xem các kiểu giao diện bạn làm được', 'Show me the kinds of interface you can make'), {
      type: 'cards',
      title: t('Thư viện giao diện', 'Interface library'),
      items: [
        { title: 'Dashboard', text: t('KPI, tổng quan và báo cáo', 'KPIs, overviews and reports'), icon: 'dashboard', tag: t('Dữ liệu', 'Data'), prompt: t('Làm dashboard', 'Make a dashboard') },
        { title: 'AI Agent Studio', text: t('Mục tiêu, công cụ và quy trình', 'Goals, tools and workflow'), icon: 'bot', tag: 'AI', prompt: t('Thiết kế một AI agent', 'Design an AI agent') },
        { title: 'Code Playground', text: t('Tạo code và cấu trúc dự án', 'Code and project structure'), icon: 'code', tag: t('Lập trình', 'Coding'), prompt: t('Tạo code', 'Write code') },
        { title: 'Finance Lab', text: t('Ngân sách và kịch bản tiết kiệm', 'Budgets and savings plans'), icon: 'wallet', tag: t('Tài chính', 'Finance'), prompt: t('Lập ngân sách', 'Plan a budget') },
        { title: 'Study Lab', text: t('Flashcard, quiz và lộ trình', 'Flashcards, quizzes and paths'), icon: 'school', tag: t('Học tập', 'Study'), badge: t('Mới', 'New'), prompt: t('Tạo bộ học', 'Make a study set') },
        { title: 'Research Desk', text: t('Tổng hợp và đối chiếu nguồn', 'Gather and compare sources'), icon: 'search', tag: t('Nghiên cứu', 'Research'), prompt: t('Nghiên cứu một chủ đề', 'Research a topic') },
        { title: 'Toolbox', text: t('Máy tính, chuyển đổi đơn vị', 'Calculators, unit converters'), icon: 'tool', tag: t('Công cụ', 'Tools'), prompt: t('Làm công cụ tính', 'Make a calculator') },
      ],
    }),

    part(7, t('Thẻ dạng danh sách', 'Cards as a list'), t('Cùng loại thẻ, xếp thành danh sách: hợp cho menu lựa chọn hay các bước tiếp theo.', 'The same tiles as a list: good for a menu of choices or next steps.'), t('Những kiểu AI agent nào hợp cho việc học?', 'Which kinds of AI agent help with studying?'), {
      type: 'cards',
      layout: 'list',
      title: t('Các kiểu agent', 'Kinds of agent'),
      items: [
        { title: 'Research Agent', text: t('Tìm kiếm và tổng hợp thông tin', 'Searches and sums up'), icon: 'search', prompt: t('Thiết kế Research Agent', 'Design a research agent') },
        { title: 'Coding Agent', text: t('Phân tích yêu cầu và viết code', 'Reads requirements and writes code'), icon: 'code', prompt: t('Thiết kế Coding Agent', 'Design a coding agent') },
        { title: 'Tutor Agent', text: t('Cá nhân hóa lộ trình học', 'A learning path made for you'), icon: 'school', prompt: t('Thiết kế Tutor Agent', 'Design a tutor agent') },
      ],
    }),

    part(8, t('Mốc thời gian', 'Timeline'), t('Lộ trình, kế hoạch theo tuần hay các bước; bước đã xong có dấu tick.', 'Roadmaps, week-by-week plans or steps; finished ones are ticked.'), t('Lập lộ trình 4 tuần học React từ đầu', 'Plan 4 weeks of learning React from scratch'), {
      type: 'timeline',
      title: t('Lộ trình học React', 'Learning React'),
      items: [
        { time: t('Tuần 1', 'Week 1'), title: t('JavaScript hiện đại', 'Modern JavaScript'), text: t('let/const, arrow function, module, async/await', 'let/const, arrow functions, modules, async/await'), done: true },
        { time: t('Tuần 2', 'Week 2'), title: t('Component và props', 'Components and props'), text: t('JSX, chia nhỏ giao diện', 'JSX, splitting the interface'), icon: 'code' },
        { time: t('Tuần 3', 'Week 3'), title: t('State và hook', 'State and hooks'), text: 'useState, useEffect, useMemo', icon: 'zap' },
        { time: t('Tuần 4', 'Week 4'), title: t('Làm dự án nhỏ', 'A small project'), text: t('Todo app có lưu dữ liệu', 'A to-do app that saves its data'), icon: 'rocket' },
      ],
    }),

    part(9, t('So sánh', 'Comparison'), t('2 đến 4 lựa chọn đặt cạnh nhau, mỗi loại (đặc điểm, ưu, nhược) có nhãn riêng. Danh sách dài thì có nút chuyển **Key points / Pros / Cons** để xem từng loại cho mọi lựa chọn. Chỉ một lựa chọn có huy hiệu thì nó được làm nổi.', '2 to 4 options side by side, each kind of list (key points, pros, cons) under its own label. Long lists get a **Key points / Pros / Cons** switch to see one kind across every option. When only one option has a badge, it stands out.'), t('So sánh tự học, bootcamp và đại học để học lập trình', 'Compare self-study, a bootcamp and university for learning to code'), {
      type: 'compare',
      title: t('Học lập trình theo cách nào?', 'How to learn to code?'),
      options: [
        { name: t('Tự học online', 'Self-study online'), points: [t('Chi phí: 0–2 triệu', 'Cost: low'), t('Thời gian: tùy bạn', 'Time: up to you')], pros: [t('Rẻ hoặc miễn phí', 'Cheap or free'), t('Tự chọn tốc độ', 'Your own pace')], cons: [t('Dễ bỏ dở', 'Easy to give up'), t('Ít người hướng dẫn', 'Little guidance')] },
        { name: 'Bootcamp', badge: t('Đề xuất', 'Suggested'), text: t('Hợp khi muốn đi làm nhanh', 'Good to get a job fast'), points: [t('Chi phí: 30–80 triệu', 'Cost: high'), t('Thời gian: 3–6 tháng', 'Time: 3–6 months')], pros: [t('Lộ trình rõ ràng', 'A clear path'), t('Có dự án thực tế', 'Real projects')], cons: [t('Học phí cao', 'Costly')] },
        { name: t('Đại học', 'University'), points: [t('Chi phí: theo học phí trường', 'Cost: tuition'), t('Thời gian: 4 năm', 'Time: 4 years')], pros: [t('Nền tảng vững', 'Strong foundations'), t('Có bằng cấp', 'A degree')], cons: [t('Mất 4 năm', 'Takes 4 years')] },
      ],
    }),

    part(10, t('Địa điểm', 'Places'), t('Danh sách nơi đến có ghi chú; **Map** mở chỗ đó trên OpenStreetMap.', 'Places to go with notes; **Map** opens each in OpenStreetMap.'), t('Gợi ý 3 chỗ nên ghé khi ở Hà Nội một ngày', 'Suggest 3 places to visit on a day in Hanoi'), {
      type: 'places',
      title: t('Một ngày ở Hà Nội', 'A day in Hanoi'),
      places: [
        { name: t('Hồ Hoàn Kiếm', 'Hoan Kiem Lake'), address: t('Quận Hoàn Kiếm', 'Hoan Kiem district'), note: t('Đi dạo buổi sáng, ghé đền Ngọc Sơn', 'A morning walk and Ngoc Son temple'), lat: 21.0287, lng: 105.8524 },
        { name: t('Văn Miếu', 'Temple of Literature'), address: t('58 Quốc Tử Giám', '58 Quoc Tu Giam'), note: t('Trường đại học đầu tiên của Việt Nam', "Vietnam's first university"), lat: 21.0293, lng: 105.8355 },
        { name: t('Lăng Chủ tịch Hồ Chí Minh', 'Ho Chi Minh Mausoleum'), address: t('Quảng trường Ba Đình', 'Ba Dinh Square'), note: t('Mở cửa buổi sáng, trừ thứ Hai và thứ Sáu', 'Open in the mornings, closed Mondays and Fridays'), lat: 21.0368, lng: 105.8346 },
      ],
    }),

    part(11, 'Form', t('AI hỏi lại nhiều thứ một lúc: ô chữ, ô văn bản dài, số, chọn một, chọn nhiều, hộp đánh dấu. Nút gửi gom câu trả lời thành một tin nhắn trong ô chat.', 'The AI asks several things at once: text, long text, numbers, one choice, several choices, a checkbox. Its button turns the answers into one message in the chat box.'), t('Giúp mình thiết kế một AI agent, hỏi mình những gì bạn cần biết', 'Help me design an AI agent; ask me what you need to know'), {
      type: 'form',
      title: t('Thiết kế AI agent', 'Design an AI agent'),
      fields: [
        { id: 'goal', label: t('Mục tiêu của agent', 'What the agent is for'), kind: 'textarea', placeholder: t('Ví dụ: giúp học lập trình từ số 0', 'e.g. help someone learn to code from zero') },
        { id: 'priority', label: t('Ưu tiên', 'Priority'), kind: 'choice', options: [t('Nhanh, ít bước', 'Fast, few steps'), t('Cân bằng', 'Balanced'), t('Kiểm chứng kỹ', 'Carefully checked')] },
        { id: 'tools', label: t('Công cụ được dùng', 'Tools it may use'), kind: 'checks', options: [t('Tìm web', 'Web search'), t('Chạy code', 'Run code'), t('Đọc file', 'Read files')] },
        { id: 'budget', label: t('Ngân sách mỗi tháng (USD)', 'Budget a month (USD)'), kind: 'number' },
      ],
      submit: { label: t('Thiết kế agent này', 'Design this agent'), prompt: t('Thiết kế AI agent để {goal}. Ưu tiên: {priority}. Công cụ: {tools}. Ngân sách {budget} USD/tháng.', 'Design an AI agent to {goal}. Priority: {priority}. Tools: {tools}. Budget {budget} USD a month.') },
    }),

    part(12, t('Bộ học', 'Study deck'), t('Flashcard lật được và quiz chấm điểm cuối bài, chia cấp độ từ dễ đến khó. Câu hỏi viết được code và công thức.', 'Flashcards to flip and a quiz graded at the end, in levels from easy to hard. Questions can hold code and maths.'), t('Cho mình bộ flashcard và quiz về JavaScript cơ bản theo cấp độ', 'Give me flashcards and a quiz on basic JavaScript, in levels'), {
      type: 'study',
      title: t('JavaScript cơ bản', 'JavaScript basics'),
      levels: [
        {
          name: t('Dễ', 'Easy'),
          cards: [
            { front: '`let` vs `const`', back: t('`const` không gán lại được; `let` thì được.', '`const` cannot be reassigned; `let` can.') },
            { front: '`===`', back: t('So sánh bằng, không tự đổi kiểu.', 'Equality without converting types.'), hint: t('Ba dấu bằng', 'Three equals signs') },
            { front: t('Mảng rỗng', 'An empty array'), back: '`[]`' },
          ],
          questions: [
            { question: t('`typeof []` trả về gì?', 'What does `typeof []` return?'), options: ['"array"', '"object"', '"list"'], answer: 1, explanation: t('Mảng là một loại object trong JavaScript.', 'Arrays are objects in JavaScript.') },
          ],
        },
        {
          name: t('Khó', 'Hard'),
          questions: [
            {
              question: t('Đoạn code này in ra gì?\n```js\nconsole.log(0.1 + 0.2 === 0.3);\n```', 'What does this print?\n```js\nconsole.log(0.1 + 0.2 === 0.3);\n```'),
              options: ['true', 'false'],
              answer: 1,
              explanation: t('Số thực dấu phẩy động làm tròn nên $0.1 + 0.2 = 0.30000000000000004$.', 'Floating point rounds, so $0.1 + 0.2 = 0.30000000000000004$.'),
            },
          ],
        },
      ],
    }),

    part(13, t('Sơ đồ tư duy', 'Mind map'), t('Bấm một ý để mở hoặc gập nhánh. Kéo để di chuyển, **Ctrl + cuộn chuột** (hoặc chụm hai ngón trên touchpad) hay các nút − / + để zoom, nút vừa khung để thấy hết. Dấu **?** cạnh một ý đưa câu hỏi về ý đó vào ô chat.', 'Click a point to open or close its branch. Drag to move it, **Ctrl + wheel** (or a trackpad pinch) or the − / + buttons to zoom, Fit to see it all. The **?** by a point puts a question about it in the chat box.'), t('Vẽ sơ đồ tư duy về Machine Learning', 'Draw a mind map of machine learning'), {
      type: 'mindmap',
      root: {
        label: 'Machine Learning',
        children: [
          { label: t('Học có giám sát', 'Supervised'), children: [{ label: t('Phân loại', 'Classification') }, { label: t('Hồi quy', 'Regression') }] },
          { label: t('Học không giám sát', 'Unsupervised'), children: [{ label: t('Phân cụm', 'Clustering') }, { label: t('Giảm chiều', 'Dimensionality reduction') }] },
          { label: t('Học tăng cường', 'Reinforcement'), children: [{ label: 'Agent' }, { label: t('Phần thưởng', 'Reward') }] },
          { label: 'Deep Learning', children: [{ label: 'CNN' }, { label: 'Transformer' }] },
        ],
      },
    }),

    part(14, 'Tab', t('Gộp vài khối vào một khung, mỗi khối một tab.', 'Several blocks in one frame, one tab each.'), t('Làm báo cáo bán hàng gồm tổng quan, theo tháng và theo kênh', 'Make a sales report with an overview, by month and by channel'), {
      type: 'tabs',
      title: t('Báo cáo bán hàng', 'Sales report'),
      tabs: [
        {
          label: t('Tổng quan', 'Overview'),
          blocks: [{ type: 'stats', items: [{ label: t('Đơn hàng', 'Orders'), value: '1.284', trend: 'up', icon: 'cart' }, { label: t('Giá trị trung bình', 'Average order'), value: '420', unit: t('nghìn đ', 'k'), icon: 'money' }] }],
        },
        { label: t('Theo tháng', 'By month'), blocks: [{ type: 'chart', kind: 'bar', labels: ['7', '8', '9'].map((m) => t(`Tháng ${m}`, ['Jul', 'Aug', 'Sep'][+m - 7])), series: [{ name: t('Đơn hàng', 'Orders'), values: [380, 412, 492] }] }] },
        { label: t('Theo kênh', 'By channel'), blocks: [{ type: 'chart', kind: 'pie', labels: ['Website', 'App', t('Cửa hàng', 'Store')], series: [{ name: t('Đơn hàng', 'Orders'), values: [610, 452, 222] }] }] },
      ],
    }),

    part(15, t('Các bước và đáp án', 'Steps and an answer'), t('Checklist **theo bước**: đánh số, bước kế tiếp được làm nổi, bấm 💡 để xem gợi ý (có thể có code, công thức). Khối **văn bản** in code và công thức đầy đủ, hợp để giấu đáp án sau một tab.', 'A checklist **in steps**: numbered, the next one picked out, 💡 opens a hint (code and maths allowed). A **text** block prints code and maths in full, good for an answer kept behind a tab.'), t('Chia bài tính tổng các số chẵn thành các bước, có gợi ý, thêm tab đáp án', 'Split "sum the even numbers" into steps with hints, plus an answer tab'), {
      type: 'tabs',
      title: t('Tổng các số chẵn từ 1 đến n', 'Sum of the even numbers from 1 to n'),
      tabs: [
        {
          label: t('Các bước', 'Steps'),
          blocks: [
            {
              type: 'checklist',
              ordered: true,
              items: [
                { text: t('Đọc n', 'Read n'), hint: '`cin >> n;`' },
                { text: t('Tạo biến tổng bằng 0', 'Start a total at 0'), hint: t('Dùng `long long` nếu n lớn.', 'Use `long long` when n is large.') },
                { text: t('Duyệt các số chẵn từ 2 đến n', 'Go through the even numbers from 2 to n'), hint: t('Bước nhảy 2: `for (int i = 2; i <= n; i += 2)`', 'Step by 2: `for (int i = 2; i <= n; i += 2)`') },
                { text: t('Kiểm tra bằng công thức', 'Check with the formula'), hint: t('Với $k = \\lfloor n/2 \\rfloor$ thì tổng là $k(k+1)$.', 'With $k = \\lfloor n/2 \\rfloor$ the sum is $k(k+1)$.') },
              ],
            },
          ],
        },
        {
          label: t('Đáp án', 'Answer'),
          blocks: [{ type: 'text', text: '```cpp\n#include <iostream>\nusing namespace std;\n\nint main() {\n    long long n, sum = 0;\n    cin >> n;\n    for (long long i = 2; i <= n; i += 2) sum += i;\n    cout << sum;\n}\n```\n\n' + t('Kiểm tra: $n = 10$ cho $2 + 4 + 6 + 8 + 10 = 30 = 5 \\cdot 6$.', 'Check: $n = 10$ gives $2 + 4 + 6 + 8 + 10 = 30 = 5 \\cdot 6$.') }],
        },
      ],
    }),

    part(16, t('Bài tập', 'Exercises'), t('Một bộ bài luyện, mỗi bài một thẻ: **Hint** và **Answer** mở ngay dưới bài đó, **Mark done** đánh dấu đã làm, thanh trên cùng đếm số bài xong. Đề, gợi ý và đáp án đều có thể có công thức, code.', 'A set of practice problems, one card each: **Hint** and **Answer** open right under that problem, **Mark done** ticks it, the bar on top counts what is done. Questions, hints and answers may hold maths and code.'), t('Cho bài tập tích phân thực tế, kèm gợi ý và đáp án', 'Give me real-life integral exercises with hints and answers'), {
      type: 'exercises',
      title: t('Ứng dụng tích phân', 'Integrals in practice'),
      items: [
        {
          title: t('Quãng đường xe chạy', 'How far the car goes'),
          question: t('Vận tốc của xe là $v(t) = 3t^2 + 2t$ (m/s). Trong 4 giây đầu xe đi được bao nhiêu mét?', 'The speed of a car is $v(t) = 3t^2 + 2t$ (m/s). How far does it go in the first 4 seconds?'),
          hint: t('Quãng đường là tích phân của vận tốc: $s = \\int_0^4 v(t)\\,dt$.', 'Distance is the integral of speed: $s = \\int_0^4 v(t)\\,dt$.'),
          answer: '$$s = \\int_0^4 (3t^2 + 2t)\\,dt = [t^3 + t^2]_0^4 = 64 + 16 = \\boxed{80\\text{ m}}$$',
        },
        {
          title: t('Nước chảy vào bể', 'Water into a tank'),
          question: t('Lưu lượng nước là $q(t) = 12 - 0.5t$ (lít/phút) với $0 \\le t \\le 10$. Trong 10 phút bể nhận bao nhiêu lít?', 'Water flows in at $q(t) = 12 - 0.5t$ (litres/minute) for $0 \\le t \\le 10$. How many litres in 10 minutes?'),
          hint: t('Lấy tích phân lưu lượng từ 0 đến 10.', 'Integrate the flow from 0 to 10.'),
          answer: '$$V = [12t - 0.25t^2]_0^{10} = 120 - 25 = \\boxed{95}$$',
        },
      ],
    }),

    part(17, t('Khối ghép', 'Section'), t('Vài khối khác loại xếp chồng trong cùng một khung, ví dụ lộ trình ở trên và việc cần làm ở dưới. Đặt được trong một tab, nên mỗi tab cũng có thể là một khối ghép.', 'Several kinds of block stacked in one frame, such as a plan on top and the things to do under it. It fits inside a tab, so each tab can be a section too.'), t('Lập kế hoạch ôn Reading 5 ngày, có lộ trình và việc cần làm hôm nay', 'Plan 5 days of Reading practice, with the route and what to do today'), {
      type: 'section',
      title: t('Ôn Reading trong 5 ngày', '5 days of Reading practice'),
      blocks: [
        {
          type: 'timeline',
          items: [
            { time: t('Ngày 1', 'Day 1'), title: t('Tìm lỗi sai hay gặp', 'Find the usual mistakes'), done: true },
            { time: t('Ngày 2', 'Day 2'), title: t('Luyện định vị và paraphrase', 'Locating and paraphrase') },
            { time: t('Ngày 3', 'Day 3'), title: t('Sửa lỗi lặp lại nhiều nhất', 'Fix the most repeated mistake') },
            { time: t('Ngày 4–5', 'Days 4–5'), title: t('Giữ nhịp và củng cố', 'Keep the pace and consolidate') },
          ],
        },
        {
          type: 'checklist',
          title: t('Hôm nay (ngày 2)', 'Today (day 2)'),
          items: [t('Đọc lướt 2 bài, gạch từ khóa — 15 phút', 'Skim 2 passages, underline key words — 15 min'), t('Tìm câu paraphrase cho 10 câu hỏi — 20 phút', 'Find the paraphrase of 10 questions — 20 min'), t('Ghi lại câu sai và lý do — 10 phút', 'Note the wrong ones and why — 10 min')],
        },
      ],
    }),

    t(
      '---\n\nCác mục dưới đây là giao diện **Studio trong notebook**: Studio làm chúng từ các nguồn đã tick, mỗi ý kèm đoạn trích được kiểm lại trong nguồn (đoạn không tìm thấy hiện màu vàng). Dữ liệu dưới đây là mẫu, nhưng giao diện là thật: tick, chuyển phần, tìm, đổi kiểu xem đều được. Xem thêm ở [Notebooks](/help/notebooks).',
      '---\n\nThe parts below are the **Studio views in a notebook**: Studio makes them from the ticked sources, each point with a quote checked against the source (one not found shows in yellow). The data is a sample but the views are real: tick, move between parts, search and switch views. More in [Notebooks](/help/notebooks).',
    ),
    studio(18, 'keypoints', 'Key points', t('Các ý chính, quan trọng nhất trước: 3 ý đầu được làm nổi. Tick ý đã nhớ, **Review one by one** để ôn từng ý, nút 💬 hỏi kỹ hơn trong chat.', 'The main points, most important first: the first three stand out. Tick what you remember, **Review one by one** to go through them, 💬 to ask more in the chat.')),
    studio(19, 'summary', 'Summary', t('Đọc từng phần: bên trái là số phút đọc và các phần, bên phải là phần đang mở với **Previous / Next**. Hai bên cuộn riêng.', 'Read part by part: minutes to read and the parts on the left, the open part on the right with **Previous / Next**. Each side scrolls on its own.')),
    studio(20, 'faq', 'FAQ', t('Câu hỏi bấm để mở; ô tìm lọc cả câu hỏi lẫn câu trả lời và tự mở các câu khớp. **Ask more** hỏi tiếp trong chat.', 'Questions open on a click; the search covers questions and answers and opens every match. **Ask more** follows up in the chat.')),
    studio(21, 'studyguide', 'Study guide', t('Học từng phần: bên trái là tiến độ và các phần, **Got it** đánh dấu đã học rồi sang phần tiếp, **Quiz me in the chat** nhờ AI ra câu hỏi kiểm tra. Phần đã học được nhớ trong trình duyệt.', 'Learn part by part: progress and the parts on the left, **Got it** marks one learned and moves on, **Quiz me in the chat** has the AI quiz you. What you learned is kept in this browser.')),
    studio(22, 'table', 'Data table', t('Tìm, bấm tiêu đề để sắp xếp, xem dạng **Table / Cards / Chart** (Chart khi có cột số, chọn từng cột). Bấm một dòng để xem đoạn trích.', 'Search, click a header to sort, view as **Table / Cards / Chart** (Chart when a column holds numbers, one column at a time). Click a row to see its quote.')),
  ].join('\n\n');
}
