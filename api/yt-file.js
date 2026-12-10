// Streams a YouTube file for a link made by system/ytdl.js (ytLink). Only signed, unexpired links work (not an open proxy).
import { Readable } from 'node:stream';
import { readToken, loadYtdl, cleanName } from '../system/ytdl.js';
import { ytdlpStream, ytdlpTitle } from '../system/ytdlp.js';

const err = (status, msg) => new Response(JSON.stringify({ success: false, error: msg }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default {
  async fetch(request) {
    const tk = await readToken(process.env, new URL(request.url).searchParams.get('t')).catch(() => null);
    if (!tk) return err(403, 'Link is invalid or expired. Ask the API for a new one.');
    try {
      if (tk.g === 'ytdlp') {   // yt-dlp engine: stream its stdout
        const title = await ytdlpTitle(tk.u, process.env).catch(() => null);
        const { stream } = await ytdlpStream(tk.u, tk.y, tk.h, process.env);
        const name = `${cleanName(title)}.${tk.y === 'audio' ? 'm4a' : 'mp4'}`;
        return new Response(stream, { status: 200, headers: {
          'Content-Type': tk.y === 'audio' ? 'audio/mp4' : 'video/mp4',
          'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
          'Cache-Control': 'no-store'
        } });
      }
      const ytdl = await loadYtdl();
      const info = await ytdl.getInfo(tk.u);
      const format = tk.y === 'audio'
        ? ytdl.chooseFormat(info.formats, { filter: 'audioonly', quality: 'highestaudio' })
        : ytdl.chooseFormat(info.formats, { filter: 'videoandaudio', quality: 'highest' });
      const ext = tk.y === 'audio' ? (format.container === 'webm' ? 'webm' : 'm4a') : (format.container || 'mp4');
      const name = `${cleanName(info.videoDetails?.title)}.${ext}`;
      const stream = ytdl.downloadFromInfo(info, { format });
      return new Response(Readable.toWeb(stream), { status: 200, headers: {
        'Content-Type': String(format.mimeType || (tk.y === 'audio' ? 'audio/mp4' : 'video/mp4')).split(';')[0],
        'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'Cache-Control': 'no-store'
      } });
    } catch (e) { return err(e?.status === 504 ? 504 : 502, 'YouTube refused or failed: ' + String(e?.message || e).slice(0, 140)); }
  }
};
