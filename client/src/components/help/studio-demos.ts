import type { StudioRow, StudioSection } from '@/types.ts';
import type { HelpLang } from './sections.ts';

// Sample Studio items for the Help gallery, drawn by the real Studio views (StudioDemo.tsx). A guide places one with
// {{studio:<kind>}}; guides.test.ts checks every kind it names is here.
export function studioDemos(lang: HelpLang) {
  const t = (vi: string, en: string) => (lang === 'vi' ? vi : en);
  const at = (page: number, quote: string, verified = true) => ({ source: 'KTMT_Chapter1.pdf', page, quote, verified });
  const section = (heading: string, body: string, page: number, quote: string, verified = true): StudioSection => ({ heading, body, ...at(page, quote, verified) });

  const summary = [
    section(t('1. Các thế hệ máy tính', '1. Generations of computers'), t('Máy tính trải qua **4 thế hệ**, mỗi thế hệ gắn với một công nghệ phần cứng:\n\n- Thế hệ 1 (1945–1955): đèn điện tử chân không, ví dụ ENIAC.\n- Thế hệ 2 (1955–1964): transistor.\n- Thế hệ 3 (1965–1980): mạch tích hợp.\n- Thế hệ 4 (1971–nay): bộ vi xử lý.', 'Computers went through **4 generations**, each tied to one hardware technology:\n\n- 1st (1945–1955): vacuum tubes, e.g. ENIAC.\n- 2nd (1955–1964): transistors.\n- 3rd (1965–1980): integrated circuits.\n- 4th (1971–now): microprocessors.'), 3, 'Thế hệ 1 1945 – 1955 Đèn điện tử chân không'),
    section(t('2. Kiến trúc von Neumann', '2. The von Neumann architecture'), t('Chương trình và dữ liệu nằm **chung một bộ nhớ**. CPU lấy lệnh, giải mã rồi thực hiện, lặp lại liên tục. Đây là nền tảng của gần như mọi máy tính hiện nay.', 'Programs and data share **one memory**. The CPU fetches an instruction, decodes it and runs it, over and over. Almost every computer today is built this way.'), 5, 'máy tính von Neumann'),
    section(t('3. Phân loại máy tính', '3. Kinds of computers'), t('Máy chủ phục vụ nhiều người dùng qua mạng; máy để bàn và máy trạm cho một người; thiết bị di động ưu tiên tiết kiệm pin.', 'Servers serve many users over a network; desktops and workstations serve one person; mobile devices put battery life first.'), 9, 'Phân loại máy tính theo mục đích', false),
  ];

  return {
    keypoints: {
      title: t('Kiến trúc máy tính: ý chính', 'Computer architecture: key points'),
      points: [
        t('Máy tính trải qua 4 thế hệ: đèn điện tử, transistor, mạch tích hợp và bộ vi xử lý.', 'Computers went through 4 generations: vacuum tubes, transistors, integrated circuits and microprocessors.'),
        { text: t('Kiến trúc **von Neumann** để chương trình và dữ liệu chung một bộ nhớ.', 'The **von Neumann** architecture keeps programs and data in one memory.'), ...at(5, 'máy tính von Neumann') },
        t('Mọi dữ liệu trong máy được mã hóa thành số nhị phân, thường theo bội của 8 bit (1 byte).', 'All data in a computer is binary, usually in multiples of 8 bits (1 byte).'),
        t('Little-endian lưu byte thấp ở địa chỉ nhỏ; big-endian thì ngược lại.', 'Little-endian stores the low byte at the lower address; big-endian the other way round.'),
        t('Số nguyên có dấu thường dùng **mã bù 2**: đảo bit rồi cộng 1.', 'Signed integers usually use **two’s complement**: flip the bits, then add 1.'),
      ],
    },
    summary: { title: t('Tóm tắt chương 1', 'Chapter 1 summary'), sections: summary },
    faq: {
      title: t('Câu hỏi thường gặp', 'Frequently asked questions'),
      sections: [
        section(t('ENIAC lớn cỡ nào?', 'How big was ENIAC?'), t('Dài khoảng 20 m, cao 2,8 m và nặng **30 tấn**, dùng 18.000 đèn điện tử.', 'About 20 m long, 2.8 m high and **30 tonnes**, with 18,000 vacuum tubes.'), 4, 'Nặng 30 tấn'),
        section(t('Transistor thay đổi điều gì?', 'What did the transistor change?'), t('Máy nhỏ hơn, tốn ít điện hơn và bền hơn đèn điện tử; ngôn ngữ cấp cao như FORTRAN ra đời.', 'Machines got smaller, used less power and broke less than with tubes; high-level languages like FORTRAN appeared.'), 6, 'transistor lưỡng cực'),
        section(t('Mạch tích hợp SSI chứa bao nhiêu transistor?', 'How many transistors does an SSI chip hold?'), t('Vài chục transistor trên một chip; về sau MSI, LSI rồi VLSI chứa tới hàng triệu.', 'A few dozen per chip; later MSI, LSI and VLSI reached millions.'), 7, 'SSI'),
        section(t('Máy chủ khác máy để bàn thế nào?', 'How is a server different from a desktop?'), t('Máy chủ chạy liên tục, phục vụ nhiều người qua mạng và có phần cứng dự phòng.', 'A server runs all the time, serves many people over a network and has spare hardware.'), 9, 'Máy chủ (Server)'),
      ],
    },
    studyguide: {
      title: t('Ôn tập chương 1', 'Chapter 1 study guide'),
      sections: [
        { ...summary[0], checks: [{ question: t('Một máy dùng transistor rời, chưa có mạch tích hợp, thuộc thế hệ nào?', 'A machine built from single transistors, with no integrated circuits, belongs to which generation?'), answer: t('Thế hệ 2.', 'The 2nd.') }] },
        summary[1],
        section(t('3. Lỗi thường gặp', '3. Common mistakes'), t('- Nhầm **thế hệ 3** (mạch tích hợp) với **thế hệ 4** (vi xử lý).\n- Quên rằng mốc của thế hệ 4 (1971) trùng với cuối thế hệ 3.', '- Mixing up the **3rd** (integrated circuits) and **4th** (microprocessors) generations.\n- Forgetting that the 4th generation (1971) starts before the 3rd ends.'), 3, 'Thế hệ 4 1971 – nay'),
        section(t('4. Trước khi thi', '4. Before the exam'), t('Nhớ bảng 4 thế hệ (mốc năm + công nghệ) và vẽ lại được sơ đồ von Neumann.', 'Know the table of 4 generations (years and technology) and be able to draw the von Neumann diagram.'), 5, 'máy tính von Neumann'),
      ],
    },
    table: {
      title: t('Các bộ xử lý tiêu biểu', 'Landmark processors'),
      columns: [t('Bộ xử lý', 'Processor'), t('Năm', 'Year'), t('Số transistor', 'Transistors'), t('Thế hệ', 'Generation')],
      rows: [
        ['Intel 4004 ($2^{12}$ bytes)', '1971', '2300', '4'],
        ['Intel 8086', '1978', '29000', '4'],
        ['Intel 80386', '1985', '275000', '4'],
        ['Pentium', '1993', '3100000', '4'],
        ['Pentium 4', '2000', '42000000', '4'],
      ].map((cells, i): StudioRow => ({ cells, ...at(10 + i, cells[0], i !== 3) })),
    },
  };
}

export type StudioDemoKind = keyof ReturnType<typeof studioDemos>;
