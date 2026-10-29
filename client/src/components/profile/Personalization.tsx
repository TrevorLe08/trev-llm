import { RotateCcw } from 'lucide-react';
import { DEFAULT_STYLE, setIntelligentUi, setStyle, setTextSize, useStore, type Level, type Style, type Tone } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const TONES: [Tone, string, string][] = [
  ['default', 'Default', 'The model’s own style'],
  ['professional', 'Professional', 'Polished and precise'],
  ['friendly', 'Friendly', 'Warm and chatty'],
  ['candid', 'Candid', 'Direct and encouraging'],
  ['quirky', 'Quirky', 'Playful and imaginative'],
  ['efficient', 'Efficient', 'Concise and plain'],
  ['nerdy', 'Nerdy', 'Exploratory and enthusiastic'],
  ['cynical', 'Cynical', 'Critical and sarcastic'],
];

const LEVELS: [keyof Style, string, string][] = [
  ['warmth', 'Warmth', 'How caring and empathetic it sounds'],
  ['enthusiasm', 'Enthusiasm', 'How energetic and excited it sounds'],
  ['emoji', 'Emoji', 'How often it uses emoji'],
  ['visual', 'Visual answers', 'Tables, diagrams and worked examples'],
  ['headers', 'Headers and lists', 'Headings and bullet points instead of paragraphs'],
];

// The page's root font size in % of 16px (state/store.ts: textSize).
const SIZES: [number, string][] = [
  [100, 'Small (16px)'],
  [112.5, 'Default (18px)'],
  [125, 'Large (20px)'],
  [137.5, 'Larger (22px)'],
];

const Row = ({ id, label, help, children }: { id: string; label: string; help: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-4 py-3">
    <div className="min-w-0">
      <Label htmlFor={id}>{label}</Label>
      <p className="text-xs text-muted-foreground">{help}</p>
    </div>
    {children}
  </div>
);

export function PersonalizationSettings() {
  const style = useStore((s) => s.style);
  const ui = useStore((s) => s.intelligentUi);
  const textSize = useStore((s) => s.textSize);
  const changed = JSON.stringify(style) !== JSON.stringify(DEFAULT_STYLE);

  return (
    <section className="space-y-4">
      <div className="rounded-lg border px-4">
        <Row id="text-size" label="Text size" help="Text and spacing across the app, in this browser">
          <Select value={String(textSize)} onValueChange={(v) => setTextSize(Number(v))}>
            <SelectTrigger id="text-size" size="sm" className="w-40 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {SIZES.map(([v, label]) => (
                <SelectItem key={v} value={String(v)}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
      </div>
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-muted-foreground">How the AI writes its answers, in every chat and with every model. Applied right away.</p>
        <Button variant="outline" size="sm" disabled={!changed} onClick={() => setStyle(DEFAULT_STYLE)}>
          <RotateCcw /> Reset
        </Button>
      </div>
      <div className="divide-y rounded-lg border px-4">
        <Row id="style-tone" label="Base style and tone" help="The overall voice of the answers">
          <Select value={style.tone} onValueChange={(v) => setStyle({ tone: v as Tone })}>
            <SelectTrigger id="style-tone" size="sm" className="w-40 shrink-0">
              {/* just the name; the items also carry a description line */}
              <SelectValue>{TONES.find(([v]) => v === style.tone)?.[1]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              {TONES.map(([v, label, help]) => (
                <SelectItem key={v} value={v} textValue={label}>
                  <span className="flex flex-col">
                    <span>{label}</span>
                    <span className="text-xs text-muted-foreground">{help}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        {LEVELS.map(([k, label, help]) => (
          <Row key={k} id={`style-${k}`} label={label} help={help}>
            <Select value={style[k]} onValueChange={(v) => setStyle({ [k]: v as Level })}>
              <SelectTrigger id={`style-${k}`} size="sm" className="w-40 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="default">Default</SelectItem>
                <SelectItem value="more">More</SelectItem>
                <SelectItem value="less">Less</SelectItem>
              </SelectContent>
            </Select>
          </Row>
        ))}
        <Row id="style-ui" label="Interactive answers" help="Charts, calculators, checklists, forms, flashcards and quizzes drawn in the chat. Off saves about 1,000 tokens per message.">
          <Switch id="style-ui" checked={ui} onCheckedChange={setIntelligentUi} />
        </Row>
      </div>
      <div className="space-y-2">
        <Label htmlFor="style-instructions">Custom instructions</Label>
        <Textarea
          id="style-instructions"
          value={style.instructions}
          onChange={(e) => setStyle({ instructions: e.target.value })}
          maxLength={5000}
          className="min-h-40"
          placeholder="e.g. Talk to me casually, like a friend. For coding questions be precise and structured. If I'm wrong, say so directly."
        />
        <p className="flex justify-between gap-4 text-xs text-muted-foreground">
          <span>Extra instructions and context for all chats. They win over the options above when the two disagree.</span>
          <span className="shrink-0 tabular-nums">{style.instructions.length} / 5000</span>
        </p>
      </div>
    </section>
  );
}
