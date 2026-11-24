import { useRef, useState } from 'react';
import { Trash2, Upload, User } from 'lucide-react';
import { toast } from 'sonner';
import { saveProfile, showError, useStore, type Profile } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const SIZE = 160;

// Center-crops and shrinks the picture so it fits comfortably in localStorage (~10 KB).
async function toAvatar(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    canvas.getContext('2d')!.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function UserAvatar({ profile, className }: { profile?: Pick<Profile, 'name' | 'avatar'>; className?: string }) {
  const own = useStore((s) => s.profile);
  const { name, avatar } = profile ?? own;
  const box = cn('flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-semibold text-primary-foreground', className);
  if (avatar) return <img src={avatar} alt={name || 'Avatar'} className={cn(box, 'object-cover')} />;
  return <div className={box}>{name.trim() ? name.trim()[0].toUpperCase() : <User className="size-[60%]" />}</div>;
}

export function ProfileSettings() {
  const saved = useStore((s) => s.profile);
  const [p, setP] = useState(saved);
  const file = useRef<HTMLInputElement>(null);
  const field = (k: keyof Profile) => ({ id: `profile-${k}`, value: p[k], onChange: (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value }) });
  const dirty = JSON.stringify(p) !== JSON.stringify(saved);

  return (
    <section className="space-y-5 rounded-lg border bg-card p-4 shadow-xs">
      <div className="flex items-center gap-4">
        <UserAvatar profile={p} className="size-20 text-2xl" />
        <div className="flex flex-wrap gap-2">
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                setP({ ...p, avatar: await toAvatar(f) });
              } catch {
                showError('Could not read this image');
              }
            }}
          />
          <Button variant="outline" size="sm" onClick={() => file.current?.click()}>
            <Upload /> Change avatar
          </Button>
          {p.avatar && (
            <Button variant="outline" size="sm" onClick={() => setP({ ...p, avatar: '' })}>
              <Trash2 /> Remove avatar
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="profile-name">Display name</Label>
          <Input {...field('name')} placeholder="e.g. Alex" maxLength={60} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="profile-email">Email</Label>
          <Input {...field('email')} type="email" placeholder="ban@example.com" maxLength={120} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="profile-bio">About you</Label>
        <Textarea {...field('bio')} placeholder="Job, interests, how you like to be addressed…" maxLength={1000} />
      </div>
      <p className="text-xs text-muted-foreground">Stored in this browser. While “Profile” is on in the chat box, your name and bio are added to the system prompt so the AI knows who you are; your email is not.</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={!dirty} onClick={() => setP(saved)}>
          Discard changes
        </Button>
        <Button
          disabled={!dirty}
          onClick={() => {
            saveProfile({ ...p, name: p.name.trim(), email: p.email.trim() });
            toast.success('Profile saved');
          }}
        >
          Save
        </Button>
      </div>
    </section>
  );
}
