/* PASIYA AI - build / edit and sign APK files inside the browser (APK Signature v2, Android 7+) */
(function (root) {
  "use strict";
  var enc = new TextEncoder(), C = root.crypto, RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  function cat(a) { var n = 0, o = 0; a.forEach(function (x) { n += x.length; }); var r = new Uint8Array(n); a.forEach(function (x) { r.set(x, o); o += x.length; }); return r; }
  function le(n, v) { var b = new Uint8Array(n); for (var i = 0; i < n; i++) { b[i] = v % 256; v = Math.floor(v / 256); } return b; }
  var u16 = function (v) { return le(2, v); }, u32 = function (v) { return le(4, v); };
  function lp() { var b = cat([].slice.call(arguments)); return cat([u32(b.length), b]); }
  var T = [];
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
  function crc(u) { var c = 0xffffffff; for (var i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  /* zip: untouched entries keep their original compressed bytes */
  function open(u) {
    var v = new DataView(u.buffer, u.byteOffset, u.byteLength), e = -1, map = new Map();
    for (var i = u.length - 22; i >= 0 && i > u.length - 65600; i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("This is not a valid APK.");
    var p = v.getUint32(e + 16, true);
    for (var k = v.getUint16(e + 10, true); k > 0; k--) {
      var cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), lo = v.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)), start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
      if (!/\/$/.test(name)) map.set(name, { method: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true), size: v.getUint32(p + 24, true), data: u.subarray(start, start + cs) });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return map;
  }
  function put(map, name, content) {
    var d = typeof content === "string" ? enc.encode(content) : content;
    map.set(name, { method: 0, crc: crc(d), size: d.length, data: d });
  }
  function zipParts(map) {
    var body = [], dir = [], off = 0;
    map.forEach(function (f, path) {
      var name = enc.encode(path), align = f.method ? 1 : /\.so$/.test(path) ? 16384 : 4;
      var pad = (align - ((off + 30 + name.length) % align)) % align;
      var meta = cat([u16(0x0800), u16(f.method), u16(0), u16(0x21), u32(f.crc), u32(f.data.length), u32(f.size), u16(name.length)]);
      var head = cat([u32(0x04034b50), u16(20), meta, u16(pad), name, new Uint8Array(pad)]);
      dir.push(cat([u32(0x02014b50), u16(20), u16(20), meta, u16(0), u16(0), u16(0), u16(0), u32(0), u32(off), name]));
      body.push(head, f.data); off += head.length + f.data.length;
    });
    var cd = cat(dir), end = cat([u32(0x06054b50), u32(0), u16(dir.length), u16(dir.length), u32(cd.length), u32(off), u16(0)]);
    return { body: cat(body), cd: cd, end: end };
  }

  /* self-signed certificate + key, kept in this browser so app updates install over each other */
  function der(tag) {
    var b = cat([].slice.call(arguments, 1)), n = b.length, l = [];
    if (n < 128) l = [n]; else { for (; n; n = Math.floor(n / 256)) l.unshift(n % 256); l.unshift(128 | l.length); }
    return cat([new Uint8Array([tag].concat(l)), b]);
  }
  function b64(u) { var s = ""; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
  function unb64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  async function identity() {
    var saved = null;
    try { saved = JSON.parse(root.localStorage.getItem("pasiya_apk_key")); } catch (e) {}
    if (saved) return { key: await C.subtle.importKey("pkcs8", unb64(saved.key), RSA, false, ["sign"]), cert: unb64(saved.cert), pub: unb64(saved.pub) };
    var kp = await C.subtle.generateKey({ name: RSA.name, hash: RSA.hash, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);
    var pub = new Uint8Array(await C.subtle.exportKey("spki", kp.publicKey));
    var alg = der(0x30, der(6, new Uint8Array([42, 134, 72, 134, 247, 13, 1, 1, 11])), der(5));
    var who = der(0x30, der(0x31, der(0x30, der(6, new Uint8Array([85, 4, 3])), der(12, enc.encode("PASIYA AI")))));
    var time = function (s) { return der(0x17, enc.encode(s)); };
    var tbs = der(0x30, der(0xa0, der(2, new Uint8Array([2]))), der(2, new Uint8Array([1])), alg, who, der(0x30, time("250101000000Z"), time("491231235959Z")), who, pub);
    var sig = new Uint8Array(await C.subtle.sign(RSA.name, kp.privateKey, tbs));
    var cert = der(0x30, tbs, alg, der(3, new Uint8Array([0]), sig));
    try { root.localStorage.setItem("pasiya_apk_key", JSON.stringify({ key: b64(new Uint8Array(await C.subtle.exportKey("pkcs8", kp.privateKey))), cert: b64(cert), pub: b64(pub) })); } catch (e) {}
    return { key: kp.privateKey, cert: cert, pub: pub };
  }
  async function sha(u) { return new Uint8Array(await C.subtle.digest("SHA-256", u)); }
  async function sign(map) {
    Array.from(map.keys()).forEach(function (p) { if (/^META-INF\/([^/]+\.(SF|RSA|DSA|EC)|MANIFEST\.MF)$/i.test(p)) map.delete(p); });
    var z = zipParts(map), id = await identity(), hashes = [], parts = [z.body, z.cd, z.end];
    for (var s = 0; s < 3; s++) for (var o = 0; o < parts[s].length; o += 1048576) {
      var ch = parts[s].subarray(o, o + 1048576);
      hashes.push(await sha(cat([new Uint8Array([0xa5]), u32(ch.length), ch])));
    }
    var digest = await sha(cat([new Uint8Array([0x5a]), u32(hashes.length)].concat(hashes)));
    var signed = cat([lp(lp(u32(0x0103), lp(digest))), lp(lp(id.cert)), lp()]);
    var sig = new Uint8Array(await C.subtle.sign(RSA.name, id.key, signed));
    var val = lp(lp(lp(signed), lp(lp(u32(0x0103), lp(sig))), lp(id.pub)));
    var pair = cat([le(8, val.length + 4), u32(0x7109871a), val]), size = le(8, pair.length + 24);
    var block = cat([size, pair, size, enc.encode("APK Sig Block 42")]);
    var end = z.end.slice(); end.set(u32(z.body.length + block.length), 16);
    return new Blob([z.body, block, z.cd, end], { type: "application/vnd.android.package-archive" });
  }

  /* replace strings in the binary AndroidManifest.xml string pool */
  function patchManifest(m, swap) {
    var v = new DataView(m.buffer, m.byteOffset, m.byteLength), size = v.getUint32(12, true), count = v.getUint32(16, true);
    var utf8 = v.getUint32(24, true) & 256, base = 8 + v.getUint32(28, true), offs = [], strs = [], at = 0;
    for (var i = 0; i < count; i++) {
      var p = base + v.getUint32(36 + i * 4, true), s = "", len;
      if (utf8) {
        p += m[p] & 128 ? 2 : 1; len = m[p++]; if (len & 128) len = ((len & 127) << 8) | m[p++];
        s = new TextDecoder().decode(m.subarray(p, p + len));
      } else {
        len = v.getUint16(p, true); p += 2;
        for (var j = 0; j < len; j++) s += String.fromCharCode(v.getUint16(p + j * 2, true));
      }
      if (Object.prototype.hasOwnProperty.call(swap, s)) s = swap[s];
      var out = [u16(s.length)]; for (var q = 0; q < s.length; q++) out.push(u16(s.charCodeAt(q))); out.push(u16(0));
      offs.push(u32(at)); var b = cat(out); strs.push(b); at += b.length;
    }
    var data = cat(strs.concat([new Uint8Array((4 - (at % 4)) % 4)])), start = 28 + count * 4;
    var pool = cat([u16(1), u16(28), u32(start + data.length), u32(count), u32(0), u32(0), u32(start), u32(0)].concat(offs, [data]));
    var all = cat([m.subarray(0, 8), pool, m.subarray(8 + size)]); all.set(u32(all.length), 4);
    return all;
  }

  /* string pool (manifest, XML, resources.arsc): read all strings, or swap some and keep the rest byte for byte */
  function pool(m, at, swap) {
    var v = new DataView(m.buffer, m.byteOffset + at), size = v.getUint32(4, true), count = v.getUint32(8, true), styles = v.getUint32(12, true);
    var flags = v.getUint32(16, true), utf8 = flags & 256, base = v.getUint32(20, true), sty = v.getUint32(24, true);
    var list = [], offs = [], out = [], pos = 0, changed = false;
    for (var i = 0; i < count; i++) {
      var s0 = base + v.getUint32(28 + i * 4, true), p = s0, len, s = "";
      if (utf8) {
        p += v.getUint8(p) & 128 ? 2 : 1; len = v.getUint8(p++); if (len & 128) len = ((len & 127) << 8) | v.getUint8(p++);
        s = new TextDecoder().decode(m.subarray(at + p, at + p + len)); p += len + 1;
      } else {
        len = v.getUint16(p, true); p += 2; if (len & 0x8000) { len = ((len & 0x7fff) << 16) | v.getUint16(p, true); p += 2; }
        for (var j = 0; j < len; j++) s += String.fromCharCode(v.getUint16(p + j * 2, true));
        p += len * 2 + 2;
      }
      list.push(s);
      var raw = m.subarray(at + s0, at + p);
      if (swap && Object.prototype.hasOwnProperty.call(swap, s)) {
        var t = swap[s], w = []; changed = true;
        if (utf8) {
          var bytesT = enc.encode(t), l = function (n) { return new Uint8Array(n > 127 ? [128 | (n >> 8), n & 255] : [n]); };
          raw = cat([l(t.length), l(bytesT.length), bytesT, new Uint8Array(1)]);
        } else {
          w.push(u16(t.length)); for (var q = 0; q < t.length; q++) w.push(u16(t.charCodeAt(q))); w.push(u16(0)); raw = cat(w);
        }
      }
      offs.push(u32(pos)); out.push(raw); pos += raw.length;
    }
    if (!swap) return list;
    if (!changed) return m;
    var data = cat(out.concat([new Uint8Array((4 - (pos % 4)) % 4)])), start = 28 + (count + styles) * 4;
    var styleData = styles ? m.subarray(at + sty, at + size) : new Uint8Array(0);
    var chunk = cat([u16(1), u16(28), u32(start + data.length + styleData.length), u32(count), u32(styles), u32(flags & ~1), u32(start), u32(styles ? start + data.length : 0)]
      .concat(offs, [m.subarray(at + 28 + count * 4, at + 28 + (count + styles) * 4), data, styleData]));
    var all = cat([m.subarray(0, at), chunk, m.subarray(at + size)]); all.set(u32(all.length), 4);
    return all;
  }
  async function strings(apk) {
    var f = open(apk).get("resources.arsc");
    return f ? pool(await bytes(f), 12) : [];
  }

  /* new app from web files */
  async function build(template, files, bins, name) {
    var all = Object.assign({}, bins || {}, files), html = Object.keys(files).filter(function (p) { return /\.html?$/i.test(p) && !/^(attached|apk)\//.test(p); });
    html.sort(function (a, b) { return (/(^|\/)index\.html$/i.test(b) - /(^|\/)index\.html$/i.test(a)) || a.split("/").length - b.split("/").length; });
    if (!html.length) throw new Error("index.html file ekak oni.");
    var main = html[0], base = main.slice(0, main.lastIndexOf("/") + 1), map = open(template), h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    put(map, "AndroidManifest.xml", patchManifest(await bytes(map.get("AndroidManifest.xml")), { "com.pasiya.tpl": "com.pasiya.app" + h.toString(36), "PASIYA_APP_NAME": name }));
    Object.keys(all).forEach(function (p) {
      if (p.indexOf(base) === 0 && !/^(attached|apk)\//.test(p)) put(map, "assets/www/" + (p === main ? "index.html" : p.slice(base.length)), all[p]);
    });
    if (all["icon.png"] && typeof all["icon.png"] !== "string") put(map, "res/drawable/icon.png", all["icon.png"]);
    return sign(map);
  }
  async function bytes(f) {
    if (!f.method) return f.data;
    return new Uint8Array(await new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }
  /* edit an uploaded APK: changes = { "assets/...": content } */
  async function edit(apk, changes, dels, swap) {
    var map = open(apk);
    if (swap && Object.keys(swap).length) {
      for (var name of Array.from(map.keys())) {
        var at = name === "resources.arsc" ? 12 : name === "AndroidManifest.xml" || /^res\/.*\.xml$/.test(name) ? 8 : 0;
        if (!at) continue;
        var old = await bytes(map.get(name));
        if (at === 8 && !(old[0] === 3 && old[1] === 0)) continue;
        var next = pool(old, at, swap);
        if (next !== old) put(map, name, next);
      }
    }
    (dels || []).forEach(function (p) { map.delete(p); });
    Object.keys(changes).forEach(function (p) { put(map, p, changes[p]); });
    return sign(map);
  }
  function editZip(zip, changes, dels) {
    var map = open(zip);
    (dels || []).forEach(function (p) { map.delete(p); });
    Object.keys(changes).forEach(function (p) { put(map, p, changes[p]); });
    var z = zipParts(map);
    return new Blob([z.body, z.cd, z.end], { type: "application/zip" });
  }
  root.PApkKit = { build: build, edit: edit, editZip: editZip, strings: strings };
})(typeof window !== "undefined" ? window : globalThis);
