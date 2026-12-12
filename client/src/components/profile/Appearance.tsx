import { useRef, useState } from 'react';
import { ImagePlus, Monitor, Moon, Plus, RotateCcw, Sun, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { setNotify, setNotifySound, setShowPet, setTextSize, setTheme, useStore, type Theme } from '@/state/store.ts';
import { askToNotify, notifyAgent, notifyPermission } from '@/lib/notify.ts';
import {
  CUSTOM,
  DEFAULT_FONT,
  DEFAULT_PRESET,
  PRESETS,
  SYSTEM_FONTS,
  addWebFont,
  fontStack,
  isInstalled,
  onColor,
  parseGoogleFont,
  pickPreset,
  removeImage,
  removeWebFont,
  setBlur,
  setColor,
  setFont,
  setImage,
  setImageOn,
  setLite,
  setVeil,
  useAppearance,
  type Mode,
  type Palette,
} from '@/state/appearance.ts';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';

// The page's root font size in % of 16px (state/store.ts: textSize).
const SIZES: [number, string][] = [
  [100, 'Small (16px)'],
  [112.5, 'Default (18px)'],
  [125, 'Large (20px)'],
  [137.5, 'Larger (22px)'],
];
const THEMES: [Theme, typeof Sun, string][] = [
  ['system', Monitor, 'Follow the system'],
  ['light', Sun, 'Light'],
  ['dark', Moon, 'Dark'],
];

const Row = ({ id, label, help, children }: { id?: string; label: string; help?: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-4 py-3">
    <div className="min-w-0">
      <Label htmlFor={id}>{label}</Label>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
    {children}
  </div>
);

// A color as a swatch (the system picker) and its hex code, which is applied once it is a whole #rrggbb.
function ColorField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="flex h-8 w-36 shrink-0 items-center gap-2 rounded-md border bg-transparent px-2 focus-within:ring-2 focus-within:ring-ring/50">
      <input type="color" aria-label="Pick a color" value={value} onChange={(e) => onChange(e.target.value)} className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 [&::-webkit-color-swatch]:rounded [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0" />
      <span className="text-muted-foreground">#</span>
      <input
        id={id}
        className="w-full min-w-0 bg-transparent font-mono text-sm uppercase outline-none"
        spellCheck={false}
        maxLength={6}
        value={draft ?? value.slice(1)}
        onChange={(e) => {
          const v = e.target.value.replace(/[^0-9a-f]/gi, '');
          setDraft(v);
          if (v.length === 6) onChange(`#${v.toLowerCase()}`);
        }}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}

const COLORS: [keyof Palette, string][] = [
  ['bg', 'Background'],
  ['fg', 'Text'],
  ['accent', 'Accent'],
];

function PaletteCard({ mode }: { mode: Mode }) {
  const preset = useAppearance((s) => s.preset[mode]);
  const colors = useAppearance((s) => s.colors[mode]);
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">{mode === 'light' ? 'Light theme' : 'Dark theme'}</h3>
      <div className="divide-y rounded-lg border bg-card px-4 shadow-xs">
        <Row id={`${mode}-preset`} label="Preset">
          <div className="flex items-center gap-1">
            {preset !== DEFAULT_PRESET[mode] && (
              <Button variant="ghost" size="icon-sm" onClick={() => pickPreset(mode, DEFAULT_PRESET[mode])} aria-label="Back to the default colors" title="Back to the default colors">
                <RotateCcw />
              </Button>
            )}
            <Select value={preset} onValueChange={(v) => pickPreset(mode, v)}>
              <SelectTrigger id={`${mode}-preset`} size="sm" className="w-44 shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {Object.entries(PRESETS[mode]).map(([name, p]) => (
                  <SelectItem key={name} value={name}>
                    <span className="flex size-3.5 overflow-hidden rounded-full border" aria-hidden>
                      <span className="w-1/2" style={{ background: p.bg }} />
                      <span className="w-1/2" style={{ background: p.accent }} />
                    </span>
                    {name}
                  </SelectItem>
                ))}
                {preset === CUSTOM && <SelectItem value={CUSTOM} disabled>{CUSTOM}</SelectItem>}
              </SelectContent>
            </Select>
          </div>
        </Row>
        {COLORS.map(([key, label]) => (
          <Row key={key} id={`${mode}-${key}`} label={label}>
            <ColorField id={`${mode}-${key}`} value={colors[key]} onChange={(v) => setColor(mode, key, v)} />
          </Row>
        ))}
        {/* what the colors look like together, whichever mode is on screen */}
        <div className="-mx-4 rounded-b-lg px-4 py-3 text-sm" style={{ background: colors.bg, color: colors.fg }}>
          <p>
            Text on the background, with <span style={{ color: colors.accent }}>an accent link</span>.
          </p>
          <span className="mt-2 inline-block rounded-md px-2.5 py-1 text-xs font-medium" style={{ background: colors.accent, color: onColor(colors.accent) }}>
            A button
          </span>
        </div>
      </div>
    </div>
  );
}

function BackgroundCard() {
  const { hasImage, imageOn, blur, veil, video } = useAppearance();
  const what = video ? 'video' : 'picture';
  const shown = hasImage && imageOn;
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Background picture or video</h3>
      <div className="divide-y rounded-lg border bg-card px-4 shadow-xs">
        <Row label={hasImage ? (video ? 'Video' : 'Picture') : 'Picture or video'} help="Shown behind the whole app, in this browser. Large pictures are made smaller to fit; a video plays on a loop, without sound (up to 200 MB).">
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" onClick={() => file.current?.click()}>
              <ImagePlus /> {hasImage ? 'Change' : 'Choose…'}
            </Button>
            {hasImage && (
              <Button variant="ghost" size="icon-sm" onClick={() => void removeImage()} aria-label={`Remove the ${what}`} title={`Remove the ${what}`}>
                <Trash2 />
              </Button>
            )}
            <input
              ref={file}
              type="file"
              accept="image/*,video/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  await setImage(f);
                } catch {
                  toast.error('That file could not be used: it is not a picture or a video, it is over 200 MB, or it does not fit in the browser’s storage.');
                }
              }}
            />
          </div>
        </Row>
        <Row label={`Show the ${what}`} help={hasImage ? (imageOn ? `On: the ${what} is behind the app.` : `Off: the theme’s own background. The ${what} is kept, so switching back needs no new upload.`) : 'Choose a picture or a video first.'}>
          <Switch className="shrink-0" checked={shown} onCheckedChange={setImageOn} disabled={!hasImage} aria-label={`Show the background ${what}`} />
        </Row>
        <Row label="Blur" help={`${blur}px: a softer ${what} keeps text easier to read`}>
          <Slider className="w-44 shrink-0" min={0} max={30} step={1} value={[blur]} onValueChange={([v]) => setBlur(v)} disabled={!shown} aria-label="Blur" />
        </Row>
        <Row label="Dimming" help={`${veil}%: the theme's background color over the ${what}; raise it if text gets hard to read`}>
          <Slider className="w-44 shrink-0" min={0} max={95} step={1} value={[veil]} onValueChange={([v]) => setVeil(v)} disabled={!shown} aria-label="Dimming" />
        </Row>
      </div>
    </div>
  );
}

// The font menu (this computer's fonts and the Google fonts added here) and the box to add one from Google Fonts.
function FontRow({ font }: { font: string }) {
  const webFonts = useAppearance((s) => s.webFonts);
  const [system] = useState(() => SYSTEM_FONTS.filter(([n]) => isInstalled(n)).map(([n]) => n)); // measured once per visit
  const [link, setLink] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async () => {
    setBusy(true);
    setError('');
    try {
      const { family, url } = await parseGoogleFont(link);
      addWebFont({ label: label.trim() || family, family, url });
      setLink('');
      setLabel('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const item = (name: string) => (
    <SelectItem key={name} value={name} style={{ fontFamily: fontStack(name, webFonts) || undefined }}>
      {name}
    </SelectItem>
  );

  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <Label htmlFor="app-font">Font</Label>
          <p className="text-xs text-muted-foreground">{system.length} fonts on this computer, and the Google fonts you add below</p>
        </div>
        <Select value={font} onValueChange={setFont}>
          <SelectTrigger id="app-font" size="sm" className="w-44 shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end" className="max-h-80">
            {item(DEFAULT_FONT)}
            {/* a font picked earlier that this computer no longer has still shows as the choice */}
            {[...new Set([...system, ...(font !== DEFAULT_FONT && !webFonts.some((f) => f.label === font) ? [font] : [])])].map(item)}
            {webFonts.length > 0 && (
              <>
                <div className="mt-1 border-t px-2 pt-2 pb-1 text-xs text-muted-foreground">Google Fonts</div>
                {webFonts.map((f) => item(f.label))}
              </>
            )}
          </SelectContent>
        </Select>
      </div>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim() && !busy) void add();
        }}
      >
        <Input className="h-8 min-w-56 flex-[2] text-sm" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Google Fonts link, e.g. fonts.google.com/specimen/Inter" aria-label="Google Fonts link" spellCheck={false} />
        <Input className="h-8 min-w-32 flex-1 text-sm" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name (optional)" aria-label="Name in the menu" />
        <Button type="submit" variant="outline" size="sm" disabled={!link.trim() || busy}>
          {busy ? <Spinner kind="busy" /> : <Plus />} Add
        </Button>
      </form>
      {error ? (
        <p className="mt-1.5 text-xs text-destructive">{error}</p>
      ) : (
        <p className="mt-1.5 text-xs text-muted-foreground">Paste a font's page or its embed link; the name is read from it when you leave Name empty. Google fonts need the internet: offline the text falls back to the system font.</p>
      )}
      {webFonts.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {webFonts.map((f) => (
            <span key={f.label} className="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-xs" title={f.label === f.family ? f.url : `${f.family} · ${f.url}`}>
              {f.label}
              <button className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => removeWebFont(f.label)} aria-label={`Remove ${f.label}`}>
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Agent notifications (lib/notify.ts): on by default, shown only while the user looks elsewhere.
function NotifyCard() {
  const on = useStore((s) => s.notify);
  const sound = useStore((s) => s.notifySound);
  const [perm, setPerm] = useState(notifyPermission);
  const turn = async (v: boolean) => {
    setNotify(v);
    if (v) await askToNotify();
    setPerm(notifyPermission());
  };
  const blocked = perm === 'denied' ? 'This browser blocks notifications for this site: allow them in the site settings (the lock icon by the address), then reload.' : perm === 'unsupported' ? 'This browser cannot show notifications: only the sound plays.' : '';
  return (
    <div className="divide-y rounded-lg border bg-card px-4 shadow-xs">
      <Row id="notify" label="Agent notifications" help={blocked || 'When an agent run finishes, asks you something or waits for your OK while you are in another tab or app. Clicking one opens that chat.'}>
        <Switch id="notify" className="shrink-0" checked={on} onCheckedChange={(v) => void turn(v)} />
      </Row>
      <Row id="notify-sound" label="Sound" help="A short tone with each notification">
        <Switch id="notify-sound" className="shrink-0" checked={sound} onCheckedChange={setNotifySound} disabled={!on} />
      </Row>
      <Row label="Try it" help={perm === 'default' ? 'The browser asks first whether this site may show notifications.' : 'Shows one now, even with this window in front.'}>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={!on}
          onClick={async () => {
            await askToNotify();
            setPerm(notifyPermission());
            notifyAgent('Agent finished · Test', 'This is how a finished run is told.', { force: true });
          }}
        >
          Send a test
        </Button>
      </Row>
    </div>
  );
}

export function AppearanceSettings() {
  const theme = useStore((s) => s.theme);
  const textSize = useStore((s) => s.textSize);
  const font = useAppearance((s) => s.font);
  const lite = useAppearance((s) => s.lite);
  const showPet = useStore((s) => s.showPet);

  return (
    <section className="space-y-6">
      <div className="divide-y rounded-lg border bg-card px-4 shadow-xs">
        <Row label="Theme">
          <div role="radiogroup" aria-label="Theme" className="flex shrink-0 gap-0.5 rounded-lg border p-0.5">
            {THEMES.map(([v, Icon, label]) => (
              <button key={v} role="radio" aria-checked={theme === v} aria-label={label} title={label} onClick={() => setTheme(v)} className={cn('rounded-md p-1.5 text-muted-foreground transition-colors hover:text-foreground', theme === v && 'bg-muted text-foreground')}>
                <Icon className="size-4" />
              </button>
            ))}
          </div>
        </Row>
        <FontRow font={font} />
        <Row id="text-size" label="Text size" help="Text and spacing across the app, in this browser">
          <Select value={String(textSize)} onValueChange={(v) => setTextSize(Number(v))}>
            <SelectTrigger id="text-size" size="sm" className="w-44 shrink-0">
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
        <Row id="lite-mode" label="Lite mode" help="For slow computers: no animations or frosted glass, and a background video stays still">
          <Switch id="lite-mode" className="shrink-0" checked={lite} onCheckedChange={setLite} />
        </Row>
        <Row id="show-pet" label="Mascot pet" help="Show Trev the banana cat sitting on the chat bar">
          <Switch id="show-pet" className="shrink-0" checked={showPet} onCheckedChange={setShowPet} />
        </Row>
      </div>
      <NotifyCard />
      <BackgroundCard />
      <div className="grid gap-6 md:grid-cols-2">
        <PaletteCard mode="light" />
        <PaletteCard mode="dark" />
      </div>
    </section>
  );
}
