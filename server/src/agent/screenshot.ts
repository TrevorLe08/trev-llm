import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Entry } from '../tools/index.ts';
import { fn } from '../chat/projects.ts';
import { PAGE, pagePicture } from '../chat/video-render.ts';
import { approvalOf, inWorkspace, workspaceRoots, type ApprovalSrc } from './tools.ts';
import { siteOf, stopped, webHost } from './browser.ts';
import { SCALE_PARAM, ZOOM_PARAM, scaleOf, scaledPicture, scaledText, zoomOf, zoomPicture, zoomText } from './zoom.ts';

const PICTURES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const PAGES = new Set(['.html', '.htm', '.svg']);
export const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/i;
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (LOCAL.test(h)) return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) || h === '0.0.0.0') return true;
  if (h === '[::]' || h === '[0:0:0:0:0:0:0:1]' || h === '[0:0:0:0:0:0:0:0]') return true;
  if (/^\[::ffff:(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|7f[0-9a-f]{2}:[0-9a-f]{1,4}|0:0)\]$/.test(h)) return true;
  return false;
}
export function isMetadataUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname.toLowerCase();
    return (
      h === 'metadata.google.internal' ||
      /^169\.254\.\d{1,3}\.\d{1,3}$/.test(h) ||
      /^\[?(fd00:ec2::254|::ffff:169\.254\.\d{1,3}\.\d{1,3}|::ffff:a9fe:[0-9a-f]{1,4})\]?$/.test(h)
    );
  } catch {
    return false;
  }
}
const effectivePort = (u: URL) =>
  u.port || (u.protocol === 'https:' || u.protocol === 'wss:' ? '443' : u.protocol === 'http:' || u.protocol === 'ws:' ? '80' : '');
// The app's own page and API: an agent there could let its own calls through, change the user's settings or read other chats.
const OWN = new Set([effectivePort(new URL(PAGE)), String(process.env.API_PORT ?? 7332)].filter(Boolean));
export const ownApp = (raw: string) => {
  try {
    const u = new URL(raw);
    return /^(https?|wss?):$/.test(u.protocol) && isLoopbackHost(u.hostname) && OWN.has(effectivePort(u));
  } catch {
    return false;
  }
};
const MAX_PICTURE = 5 * 1024 * 1024;

// The agent's look at what it made: a page on this computer (a dev server, an HTML or SVG file of its folder) as a
// headless browser shows it (chat/video-render.ts), or a picture file of its folder, sent to the model to see.
// `pages`: false without /browser: only picture files, no page is opened.
// `web`: a page of the web too, its site asked for as web_fetch's (not in Local only mode). `vision`: the model can see images.
export function screenshotTool(dirs: string | string[] | null, vision: () => boolean, web = false, approval: ApprovalSrc = 'ask', pages = true): [string, Entry] {
  const roots = workspaceRoots(dirs);
  return [
    'screenshot',
    {
      def: fn(
        'screenshot',
        !pages ? 'See a picture file of the working folder (.png, .jpg, .gif, .webp). The image comes in the next message. To read small text or check a detail, take it again with zoom on that part. Pages are shown only when the user runs /browser.' : `See what you made: a picture of a page on this computer (a dev server at http://localhost:…, or an .html or .svg file of the working folder)${web ? ', or of a page of the web (its site is asked for the first time)' : ''} as a browser shows it, with its script errors and failed loads; or a picture file of the folder (.png, .jpg, .gif, .webp). The image comes in the next message. Use it after changing a page, a layout or a chart, to check how it looks; start the dev server first if the page needs one. To read small text or check a detail, take it again with zoom on that part.`,
        {
          target: { type: 'string', description: !pages ? 'A picture file\'s path in the working folder' : `A local URL (e.g. http://localhost:5173/about)${web ? ', a web address (https://…)' : ''} or a file path in the working folder` },
          width: { type: 'number', description: 'Window width in pixels (default 1280; 390 to see it as on a phone)' },
          height: { type: 'number', description: 'Window height in pixels (default 800)' },
          whole_page: { type: 'boolean', description: 'The whole page down to 4000 px, not only the window (default false)' },
          zoom: ZOOM_PARAM,
          scale: SCALE_PARAM,
        },
        ['target'],
      ),
      // it only looks; a site of the web is asked for by its name, as web_fetch (the same key), but in Full access
      approvalKey: (a) => {
        const host = web ? webHost(a.target) : null;
        return host && approvalOf(approval) !== 'all' ? `agent:web:${host}` : null;
      },
      run: async (a, signal) => {
        if (!vision()) return { ok: false, text: 'This model cannot see images: check the page with run_command (a test, curl) or by reading its files.' };
        const target = String(a.target ?? '').trim();
        if (!target) return { ok: false, text: 'target is empty' };
        if (!pages && (/^https?:\/\//i.test(target) || !PICTURES[path.extname(target).toLowerCase()])) return { ok: false, text: 'Only picture files: a page is opened only when the user runs /browser. Check it with its tests or a request to its server, and say it was not looked at.' };
        const zoom = zoomOf(a.zoom);
        const closer = async (picture: Uint8Array, text: string) => {
          const z = await zoomPicture(picture, zoom!);
          return { ok: true, text: `${target}: ${zoomText(z)}${text}`, image: { type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${Buffer.from(z.jpeg).toString('base64')}` } } };
        };
        const scale = scaleOf(a.scale);
        const smaller = async (picture: Uint8Array, text: string, after = '') => {
          const p = await scaledPicture(picture, scale);
          return { ok: true, text: `${text}${scaledText(p, scale)}${after}`, image: { type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${Buffer.from(p.jpeg).toString('base64')}` } } };
        };
        let url: string;
        const host = webHost(target);
        if (/^https?:\/\//i.test(target)) {
          if (ownApp(target)) return { ok: false, text: "This is the app's own page: the agent does not look at the app it runs in." };
          if (host && !web) return { ok: false, text: 'Only pages on this computer (localhost, 127.0.0.1) can be photographed: the web is off for this chat (Local only mode).' };
          url = target;
        } else {
          if (!roots.length) return { ok: false, text: 'This run has no working folder: give a local URL (http://localhost:…).' };
          const file = inWorkspace(roots, target).full;
          if (!existsSync(file) || statSync(file).isDirectory()) return { ok: false, text: `No file ${target}` };
          const ext = path.extname(file).toLowerCase();
          if (PICTURES[ext]) {
            if (statSync(file).size > MAX_PICTURE) return { ok: false, text: `${target} is over 5 MB: too big to show.` };
            const buf = readFileSync(file);
            if (zoom) return closer(buf, '');
            if (scale < 1) return smaller(buf, `${target} is shown in the next message.`);
            if (ext !== '.gif' && buf.length > 128 * 1024) {
              try {
                const p = await scaledPicture(buf, 1);
                if (p.jpeg.length < buf.length) {
                  return { ok: true, text: `${target} is shown in the next message.`, image: { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${Buffer.from(p.jpeg).toString('base64')}` } } };
                }
              } catch {
                // fall back to original bytes if image re-encoding fails
              }
            }
            return { ok: true, text: `${target} is shown in the next message.`, image: { type: 'image_url', image_url: { url: `data:${PICTURES[ext]};base64,${buf.toString('base64')}` } } };
          }
          if (!PAGES.has(ext)) return { ok: false, text: `${target} is not a page (.html, .svg) or a picture: read it with ws_read.` };
          url = pathToFileURL(file).href;
        }
        const width = Math.min(2560, Math.max(320, Number(a.width) || 1280));
        const height = Math.min(2000, Math.max(240, Number(a.height) || 800));
        // a redirect or link to another site or to the app itself, and files outside the folder, are not loaded (as browser_open)
        const sites = host ? new Set([siteOf(host)]) : undefined;
        const shot = await pagePicture(url, { width, height, whole: a.whole_page === true || a.whole_page === 'true' }, signal, (u, main) => stopped(u, main, dirs, sites));
        const problems = shot.problems.length ? `\nWhat went wrong on the page:\n${shot.problems.map((p) => `- ${p}`).join('\n')}` : '\nNo script errors or failed loads.';
        if (zoom) return closer(shot.jpeg, problems);
        if (scale < 1) return smaller(shot.jpeg, `${target} at ${width}×${shot.height} is shown in the next message.`, problems);
        return {
          ok: true,
          text: `${target} at ${width}×${shot.height} is shown in the next message.${problems}`,
          image: { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${Buffer.from(shot.jpeg).toString('base64')}` } },
        };
      },
    },
  ];
}
