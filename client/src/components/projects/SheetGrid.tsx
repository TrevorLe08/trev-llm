import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { colName, computeSheets, parseSheets, withCells } from '@/lib/sheet.ts';
import { cn } from '@/lib/utils.ts';

// A spreadsheet the AI wrote, as a grid: its formulas computed (lib/sheet.ts), a tab per sheet. With onChange the cells
// are edited where they are: click one to type its value or formula (=SUM(B2:B5)); Enter goes down, Tab right.
export default function SheetGrid({ text, onChange }: { text: string; onChange?: (md: string) => void }) {
  const sheets = useMemo(() => parseSheets(text), [text]);
  const shown = useMemo(() => computeSheets(sheets), [sheets]);
  const [i, setI] = useState(0);
  const [at, setAt] = useState<{ r: number; c: number } | null>(null);
  if (!sheets.length) return <MarkdownFile text={text} />;
  const si = Math.min(i, sheets.length - 1);
  const sheet = sheets[si];
  const cols = Math.max(1, ...sheet.cells.map((r) => r.length));
  const set = (cells: string[][]) => onChange?.(withCells(text, sheet, cells));
  const copy = () => sheet.cells.map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? ''));
  const write = (r: number, c: number, v: string) => {
    const cells = copy();
    cells[r][c] = v;
    set(cells);
  };
  const move = (r: number, c: number) => setAt({ r: Math.max(0, Math.min(r, sheet.cells.length - 1)), c: Math.max(0, Math.min(c, cols - 1)) });
  const addRow = () => (set([...copy(), Array(cols).fill('')]), setAt({ r: sheet.cells.length, c: at?.c ?? 0 }));
  const addCol = () => set(copy().map((r, y) => [...r, y ? '' : `Column ${cols + 1}`]));
  const dropRow = () => at && at.r > 0 && sheet.cells.length > 2 && (set(copy().filter((_, y) => y !== at.r)), move(at.r - 1, at.c));
  const dropCol = () => at && cols > 1 && (set(copy().map((r) => r.filter((_, x) => x !== at.c))), move(at.r, at.c - 1));
  const tab = (n: number) => (setI(n), setAt(null));
  return (
    <div className="space-y-2">
      {sheets.length > 1 && (
        <div role="tablist" className="flex flex-wrap gap-1 border-b pb-2">
          {sheets.map((sh, n) => (
            <Button key={n} role="tab" aria-selected={n === si} variant={n === si ? 'secondary' : 'ghost'} size="sm" onClick={() => tab(n)}>
              {sh.name}
            </Button>
          ))}
        </div>
      )}
      {onChange && (
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <span className="mr-1 min-w-10 font-mono text-muted-foreground">{at ? `${colName(at.c)}${at.r + 1}` : ''}</span>
          <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={addRow}>
            + Row
          </Button>
          <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={addCol}>
            + Column
          </Button>
          <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={dropRow} disabled={!at || at.r === 0 || sheet.cells.length <= 2} title="Delete the row of the selected cell">
            − Row
          </Button>
          <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={dropCol} disabled={!at || cols <= 1} title="Delete the column of the selected cell">
            − Column
          </Button>
          <span className="ml-auto text-muted-foreground">A cell starting with = is a formula: =SUM(B2:B5), =AVERAGE(…), =IF(…)</span>
        </div>
      )}
      <div className="overflow-auto rounded-md border">
        <table className="w-max min-w-full border-collapse text-sm">
          <thead>
            <tr className="bg-muted/60 text-xs text-muted-foreground">
              <th className="sticky left-0 w-10 border-r border-b bg-muted px-2 py-1" />
              {Array.from({ length: cols }, (_, c) => (
                <th key={c} className={cn('border-r border-b px-2 py-1 font-normal', at?.c === c && 'bg-accent text-foreground')}>
                  {colName(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.cells.map((row, r) => (
              <tr key={r}>
                <td className={cn('sticky left-0 border-r border-b bg-muted px-2 py-1 text-right text-xs text-muted-foreground tabular-nums', at?.r === r && 'bg-accent text-foreground')}>{r + 1}</td>
                {Array.from({ length: cols }, (_, c) => {
                  const raw = row[c] ?? '';
                  const value = shown[si][r]?.[c] ?? '';
                  const editing = onChange && at?.r === r && at.c === c;
                  const number = r > 0 && value !== '' && !Number.isNaN(Number(value));
                  return (
                    <td
                      key={c}
                      onClick={() => setAt({ r, c })}
                      title={raw.startsWith('=') ? raw : undefined}
                      className={cn('h-8 max-w-72 min-w-24 truncate border-r border-b px-2 py-1', r === 0 && 'font-semibold', number && 'text-right tabular-nums', value.startsWith('#') && raw.startsWith('=') && 'text-destructive', at?.r === r && at.c === c && 'outline-2 -outline-offset-2 outline-primary', editing && 'p-0')}
                    >
                      {editing ? (
                        <input
                          autoFocus
                          value={raw}
                          aria-label={`Cell ${colName(c)}${r + 1}`}
                          onChange={(e) => write(r, c, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.preventDefault(), move(r + 1, c);
                            else if (e.key === 'Tab') e.preventDefault(), move(r, c + (e.shiftKey ? -1 : 1));
                            else if (e.key === 'Escape') setAt(null);
                            else if (e.key === 'ArrowUp') e.preventDefault(), move(r - 1, c);
                            else if (e.key === 'ArrowDown') e.preventDefault(), move(r + 1, c);
                          }}
                          className={cn('h-8 w-full min-w-24 bg-background px-2 font-mono text-xs outline-none', r === 0 && 'font-semibold')}
                        />
                      ) : (
                        value
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
