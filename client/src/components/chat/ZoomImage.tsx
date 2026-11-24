import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

// An image that opens large in a viewer when clicked (Esc, the X or a click outside closes it).
export default function ZoomImage({ src, alt, className, onOpenChange }: { src: string; alt?: string; className?: string; onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const label = alt || 'Image';
  const handleOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  return (
    <>
      <button type="button" onClick={() => handleOpen(true)} className="inline-flex shrink-0 cursor-zoom-in" aria-label={`View ${label} larger`}>
        <img src={src} alt={alt ?? ''} className={className} />
      </button>
      <Dialog open={open} onOpenChange={handleOpen}>
        {/* sized to the picture; the close button gets a dark disc so it shows on any image */}
        <DialogContent className="w-fit max-w-[calc(100%-2rem)] gap-0 border-0 bg-transparent p-0 shadow-none sm:max-w-[calc(100%-2rem)] [&>button]:rounded-full [&>button]:bg-black/60 [&>button]:p-1.5 [&>button]:text-white [&>button]:opacity-100">
          <DialogTitle className="sr-only">{label}</DialogTitle>
          <DialogDescription className="sr-only">Enlarged image</DialogDescription>
          <img src={src} alt={alt ?? ''} className="max-h-[calc(100dvh-4rem)] max-w-[calc(100vw-4rem)] rounded-lg object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}
