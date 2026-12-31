/* PASIYA AI - read any attached file into something the AI can use */
(function (root) {
  "use strict";
  var MAX_FILE = 15 * 1024 * 1024, MAX_MEDIA = 2.5 * 1024 * 1024, MAX_TEXT = 100000, MAX_ENTRIES = 300;
  var MEDIA = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", heic: "image/heic", heif: "image/heif",
    pdf: "application/pdf", mp3: "audio/mp3", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", flac: "audio/flac",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", "3gp": "video/3gpp" };

  function ext(n) { return (String(n).split(".").pop() || "").toLowerCase(); }
  function isText(u8) { for (var i = 0; i < Math.min(u8.length, 8000); i++) if (u8[i] === 0) return false; return true; }
  function decode(u8) { return new TextDecoder("utf-8").decode(u8); }
  function clip(s) { return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + "\n...(cut: file too long)" : s; }
  function dataUrl(blob) {
    return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(String(r.result)); }; r.onerror = function () { no(new Error("Could not read that file.")); }; r.readAsDataURL(blob); });
  }
  /* large photos are scaled down so they fit in one request */
  function shrink(file) {
    return new Promise(function (ok, no) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(u); ok(cv.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(u); no(new Error("Could not read that image.")); };
      img.src = u;
    });
  }
  function xmlText(u8) {
    return decode(u8).replace(/<\/(w:p|a:p|row|si)>/g, "\n").replace(/<\/(w:tc|c)>/g, "\t").replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
  }

  function read(file) {
    var name = file.name || "file", e = ext(name), out = { name: name, files: [], bins: {}, media: null, note: "" };
    if (file.size > (e === "apk" ? 4 * MAX_FILE : MAX_FILE)) return Promise.reject(new Error(name + " is too big."));

    if (/^image\/(png|jpe?g|webp|gif|bmp)$/.test(file.type)) {
      return shrink(file).then(function (d) { out.media = { name: name, mime: "image/jpeg", data: d.split(",")[1] }; return out; });
    }
    if (MEDIA[e]) {
      if (file.size > MAX_MEDIA) return Promise.reject(new Error(name + " is too big. PDF, audio and video files can be up to 2.5 MB."));
      return dataUrl(file).then(function (d) { out.media = { name: name, mime: MEDIA[e], data: d.slice(d.indexOf(",") + 1) }; return out; });
    }
    if (/^(docx|xlsx|pptx)$/.test(e)) {
      return root.PZip.read(file).then(function (list) {
        var want = /^(word\/document\.xml|xl\/sharedStrings\.xml|xl\/worksheets\/[^/]+\.xml|ppt\/slides\/slide\d+\.xml)$/;
        var t = list.filter(function (x) { return want.test(x.path); }).map(function (x) { return xmlText(x.bytes); }).join("\n\n");
        out.files.push({ path: "attached/" + name + ".txt", content: clip(t) }); return out;
      });
    }
    if (e === "apk") {
      return file.arrayBuffer().then(function (b) {
        out.apk = { name: name, bytes: new Uint8Array(b) };
        return Promise.all([root.PZip.read(b), root.PApkKit.strings(out.apk.bytes).catch(function () { return []; })]).then(function (both) {
          var list = both[0], left = 200000;
          out.files.push({ path: "attached/" + name + ".strings.txt", content: clip(both[1].join("\n")) });
          out.files.push({ path: "attached/" + name + ".contents.txt", content: clip("Files inside " + name + ":\n" + list.map(function (x) { return x.path + " (" + x.bytes.length + " bytes)"; }).join("\n")) });
          list.forEach(function (x) {
            if (/^(assets|res)\/.*\.(html?|js|css|json|txt|xml|svg|md|lua|ini|properties)$/i.test(x.path) && x.bytes.length <= left && isText(x.bytes)) {
              out.files.push({ path: "apk/" + x.path, content: decode(x.bytes) }); left -= x.bytes.length;
            }
          });
          return out;
        });
      });
    }
    if (/^(zip|jar|aar|xpi|epub)$/.test(e)) {
      return root.PZip.read(file).then(function (list) {
        if (e !== "zip") {
          out.files.push({ path: "attached/" + name + ".contents.txt", content: clip("Files inside " + name + ":\n" + list.map(function (x) { return x.path + " (" + x.bytes.length + " bytes)"; }).join("\n")) });
          out.note = "only the file list can be read"; return out;
        }
        list = list.filter(function (x) { return !/(^|\/)(node_modules|\.git)\//.test(x.path); });
        list.slice(0, MAX_ENTRIES).forEach(function (x) {
          if (x.bytes.length <= MAX_TEXT && isText(x.bytes)) out.files.push({ path: x.path, content: decode(x.bytes) });
          else out.bins[x.path] = x.bytes;
        });
        if (list.length > MAX_ENTRIES) out.note = "only the first " + MAX_ENTRIES + " files were read";
        return out;
      });
    }
    return file.arrayBuffer().then(function (b) {
      var u8 = new Uint8Array(b);
      if (isText(u8)) out.files.push({ path: name, content: clip(decode(u8)) });
      else {
        out.files.push({ path: "attached/" + name + ".info.txt", content: "Binary file " + name + ", " + file.size + " bytes. Its contents cannot be read." });
        out.note = "the AI cannot read inside this file type";
      }
      return out;
    });
  }
  root.PAttach = { read: read };
})(window);
