import { lookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { HttpError } from '../core/http.ts';
import { address, HEADERS, htmlText, MAX_BODY, MAX_HOPS, WEB_MS } from '../agent/web.ts';
import { abstractOnly, openPdf, pirate, type Paper } from '../tools/academic.ts';

// A page of the web read to become a notebook source (plan N5). Unlike an agent's web_fetch, which may read a dev server
// on this computer, this never reaches this computer or its network (SSRF): every address a name resolves to is checked
// as the connection is made (so a name cannot resolve to a public address for the check and a private one after), and
// again at each redirect.
const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');
// (an IPv4 address written as IPv6, ::ffff:127.0.0.1, is checked against the IPv4 ranges by BlockList itself)
export const blockedAddress = (ip: string) => PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
// host:port pairs let through anyway: only the tests set it, to read pages of their own servers
const ALLOW = (process.env.WEB_SOURCE_ALLOW ?? '').split(',').filter(Boolean);

const refuse = (host: string, ip: string) => new HttpError(400, `${host} is on this computer or its network (${ip}): it is not read`);
const guard: LookupFunction = (host, options, cb) =>
  lookup(host, options, (err, found, family) => {
    const ips = Array.isArray(found) ? (found as LookupAddress[]).map((a) => a.address) : [found as string];
    const bad = err ? undefined : ips.find(blockedAddress);
    (cb as (e: Error | null, a: unknown, f?: number) => void)(err ?? (bad ? refuse(host, bad) : null), found, family);
  });

type Answer = { status: number; type: string; location?: string; data: Buffer; cut: boolean };
// One request, at most MAX_BODY bytes of its answer (cut: there was more).
function request(url: URL, signal: AbortSignal): Promise<Answer> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!ALLOW.includes(url.host) && isIP(host) && blockedAddress(host)) return Promise.reject(refuse(host, host)); // an address, not a name: no lookup is made
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(url, { headers: HEADERS, signal: AbortSignal.any([signal, AbortSignal.timeout(WEB_MS)]), lookup: ALLOW.includes(url.host) ? undefined : guard }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const done = (cut: boolean) => resolve({ status: res.statusCode ?? 0, type: (res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(), location: res.headers.location, data: Buffer.concat(chunks), cut });
      res.on('data', (c: Buffer) => {
        chunks.push(c);
        if ((size += c.length) >= MAX_BODY) {
          done(true);
          req.destroy();
        }
      });
      res.on('end', () => done(false));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

// A file name from a title: no characters a file system refuses, not too long.
const fileName = (title: string) => title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 80).trim();

// The page at raw as what a notebook source is made of: a PDF as it is (read by the upload path, OCR included), any
// other page as its text (never its HTML). title: the search result's, else the page's.
export async function fetchSource(raw: string, title: string, signal: AbortSignal): Promise<{ url: string; name: string; mime: 'application/pdf' | 'text/plain'; data: Buffer }> {
  let url = address(raw);
  for (let hop = 0; ; hop++) {
    if (hop > MAX_HOPS) throw new HttpError(400, `${raw} sends the reader on too many times`);
    if (pirate(url.href)) throw new HttpError(400, `${url.hostname} shares papers without their publishers' leave: it is not read`);
    const r = await request(url, signal);
    if (r.status >= 300 && r.status < 400 && r.location) {
      url = address(new URL(r.location, url).href);
      continue;
    }
    if (r.status < 200 || r.status >= 300) throw new HttpError(400, `${url.host} answered ${r.status}`);
    const pdf = r.type === 'application/pdf' || r.data.subarray(0, 5).toString('latin1') === '%PDF-';
    if (pdf) {
      if (r.cut) throw new HttpError(400, `${url.href} is a PDF larger than ${MAX_BODY / 1024 / 1024} MB: download it and add it as a file`);
      return { url: url.href, name: `${fileName(title) || fileName(url.pathname.split('/').pop()?.replace(/\.pdf$/i, '') ?? '') || url.hostname}.pdf`, mime: 'application/pdf', data: r.data };
    }
    let text: string;
    if (r.type === 'text/html' || r.type === 'application/xhtml+xml') text = htmlText(r.data.toString('utf8'), url.href);
    else if (!r.type || r.type.startsWith('text/') || /(json|xml)$/.test(r.type)) text = r.data.toString('utf8');
    else throw new HttpError(400, `${url.href} is not a page or a PDF (${r.type})`);
    if (!text.replace(/^# .*$/m, '').trim()) throw new HttpError(400, `${url.href} has no text to read (a page built by its scripts?)`);
    if (r.cut) text += `\n\n…[the page is longer: only its first ${MAX_BODY / 1024 / 1024} MB were read]`;
    const heading = /^# (.+)$/m.exec(text)?.[1] ?? '';
    return { url: url.href, name: `${fileName(title) || fileName(heading) || url.hostname}.md`, mime: 'text/plain', data: Buffer.from(text, 'utf8') };
  }
}

type Fetched = Awaited<ReturnType<typeof fetchSource>>;
// A paper as a source (plan N6): its open PDF, else one Unpaywall knows by its DOI (asked only with the email the person
// gave), else its abstract with a line saying the full text was not found (abstractOnly), else its page.
export async function paperSource(p: Paper, email: string, signal: AbortSignal): Promise<Fetched & { abstractOnly: boolean }> {
  const pdfs = [p.pdfUrl, async () => (p.doi && email ? openPdf(p.doi, email, signal) : null)];
  for (const at of pdfs) {
    const url = typeof at === 'function' ? await at() : at;
    if (!url) continue;
    try {
      const got = await fetchSource(url, p.title, signal);
      if (got.mime === 'application/pdf') return { ...got, abstractOnly: false };
    } catch (err) {
      if (signal.aborted) throw err;
      // a PDF that cannot be had (a publisher's wall, a dead link): the next way
    }
  }
  if (p.abstract) return { url: p.url, name: `${fileName(p.title) || 'Paper'}.md`, mime: 'text/plain', data: Buffer.from(abstractOnly(p), 'utf8'), abstractOnly: true };
  return { ...(await fetchSource(p.url, p.title, signal)), abstractOnly: false };
}
