pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

const A4_W = 595.276, A4_H = 841.89;

// ---------------- タブ切り替え ----------------
document.querySelectorAll('.tabs button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('section.tab').forEach(s => s.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});

// ---------------- 共通: アップローダー ----------------
function createUploader({ prefix, pdfPreview, reorder }) {
  const drop = document.getElementById(prefix + '-drop');
  const input = document.getElementById(prefix + '-input');
  const listEl = document.getElementById(prefix + '-list');
  const settings = document.getElementById(prefix + '-settings');
  const statusEl = document.getElementById(prefix + '-status');
  let entries = [];

  drop.addEventListener('click', () => input.click());
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('hover'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('hover'));
  drop.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('hover');
    addFiles(e.dataTransfer.files);
  });
  input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });

  function addFiles(files) {
    for (const file of files) {
      if (entries.some(e => e.file.name === file.name && e.file.size === file.size)) continue;
      const entry = { file, info: null, thumbUrl: null };
      entries.push(entry);
      if (pdfPreview) {
        loadPreview(entry);
      } else {
        entry.thumbUrl = URL.createObjectURL(file);
        entry.info = (file.size / 1024).toFixed(0) + ' KB';
      }
    }
    render();
  }

  async function loadPreview(entry) {
    try {
      const pdf = await loadPdfDoc(entry.file);
      entry.info = pdf.numPages + ' ページ';
      const page = await pdf.getPage(1);
      const vp1 = page.getViewport({ scale: 1 });
      const canvas = await renderPageToCanvas(page, 80 / vp1.width, false);
      entry.thumbUrl = canvas.toDataURL('image/png');
      pdf.destroy();
      render();
    } catch (err) {
      remove(entry);
      setStatus(statusEl, `${entry.file.name}: 開けませんでした（${err.message}）`, 'error');
    }
  }

  function remove(entry) {
    if (entry.thumbUrl && entry.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(entry.thumbUrl);
    entries = entries.filter(e => e !== entry);
    render();
  }

  function move(entry, delta) {
    const i = entries.indexOf(entry);
    const j = i + delta;
    if (j < 0 || j >= entries.length) return;
    [entries[i], entries[j]] = [entries[j], entries[i]];
    render();
  }

  function render() {
    listEl.innerHTML = '';
    for (const entry of entries) {
      const item = document.createElement('div');
      item.className = 'file-item';

      const img = document.createElement('img');
      if (entry.thumbUrl) img.src = entry.thumbUrl;
      img.alt = '';

      const meta = document.createElement('div');
      meta.className = 'file-meta';
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = entry.file.name;
      const info = document.createElement('div');
      info.className = 'info';
      info.textContent = entry.info || '読み込み中…';
      meta.append(name, info);
      item.append(img, meta);

      if (reorder) {
        item.append(iconBtn('↑', '上へ', () => move(entry, -1)));
        item.append(iconBtn('↓', '下へ', () => move(entry, 1)));
      }
      item.append(iconBtn('✕', '削除', () => remove(entry), 'rm'));
      listEl.appendChild(item);
    }
    settings.style.display = entries.length ? 'block' : 'none';
  }

  function iconBtn(text, title, onClick, extra = '') {
    const b = document.createElement('button');
    b.className = 'icon-btn ' + extra;
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }

  return { get entries() { return entries; }, statusEl };
}

function setStatus(el, msg, cls = '') {
  el.textContent = msg;
  el.className = 'status ' + cls;
}

// ---------------- 共通ヘルパー ----------------
async function loadPdfDoc(file) {
  const buf = await file.arrayBuffer();
  return pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise; // CVE-2024-4367 対策
}

function parsePageRange(spec, pageCount) {
  spec = (spec || '').trim();
  if (!spec) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const result = new Set();
  for (const part of spec.split(',')) {
    const p = part.trim();
    if (!p) continue;
    const m = p.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return [];
    const start = parseInt(m[1], 10);
    const end = m[2] ? parseInt(m[2], 10) : start;
    for (let n = start; n <= end; n++) result.add(n);
  }
  return [...result].filter(n => n >= 1 && n <= pageCount).sort((a, b) => a - b);
}

async function renderPageToCanvas(page, scale, transparent) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  await page.render({
    canvasContext: ctx,
    viewport,
    background: transparent ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,1)',
  }).promise;
  return canvas;
}

function applyColorMode(canvas, color) {
  if (color === 'color') return;
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    let g = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    if (color === 'mono') g = g > 128 ? 255 : 0;
    px[i] = px[i + 1] = px[i + 2] = g;
  }
  ctx.putImageData(data, 0, 0);
}

function trimCanvas(canvas, transparent, padding) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const px = ctx.getImageData(0, 0, width, height).data;
  const tol = 12;
  // 透過は不透明ピクセル、それ以外は左上隅の色と異なるピクセルを内容とみなす
  const bg = [px[0], px[1], px[2]];
  const isContent = transparent
    ? i => px[i + 3] > tol
    : i => Math.abs(px[i] - bg[0]) > tol || Math.abs(px[i + 1] - bg[1]) > tol || Math.abs(px[i + 2] - bg[2]) > tol;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isContent((y * width + x) * 4)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return canvas;  // 内容なし
  const left = Math.max(minX - padding, 0);
  const top = Math.max(minY - padding, 0);
  const w = Math.min(maxX + padding, width - 1) - left + 1;
  const h = Math.min(maxY + padding, height - 1) - top + 1;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(canvas, left, top, w, h, 0, 0, w, h);
  return out;
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) return reject(new Error('画像の生成に失敗しました'));
      if (blob.type !== mime) return reject(new Error(`このブラウザは${mime}の出力に対応していません`));
      resolve(blob);
    }, mime, quality);
  });
}

// PNGにpHYsチャンク（DPI情報）を挿入する
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(bytes) {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function pngWithDpi(bytes, dpi) {
  const ppm = Math.round(dpi * 10000 / 254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1; // 単位: メートル
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  let off = 8;
  while (off < bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + off, 4).getUint32(0);
    const type = String.fromCharCode(...bytes.subarray(off + 4, off + 8));
    if (type === 'IDAT') break;
    off += 12 + len;
  }
  const out = new Uint8Array(bytes.length + 21);
  out.set(bytes.subarray(0, off));
  out.set(chunk, off);
  out.set(bytes.subarray(off), off + 21);
  return out;
}

function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

// 1件ならそのまま、複数ならZIPでダウンロード
function deliver(items, zipName) {
  if (items.length === 1) {
    downloadBlob(items[0].blob, items[0].name);
    return;
  }
  const entriesObj = {};
  const seen = new Set();
  const promises = items.map(async item => {
    let name = item.name;
    while (seen.has(name)) name = name.replace(/(\.[^.]+)$/, '_$1');
    seen.add(name);
    entriesObj[name] = new Uint8Array(await item.blob.arrayBuffer());
  });
  return Promise.all(promises).then(() => {
    const zipped = fflate.zipSync(entriesObj);
    downloadBlob(new Blob([zipped], { type: 'application/zip' }), zipName);
  });
}

function stem(filename) {
  return filename.replace(/\.[^.]+$/, '');
}

async function runTask(btn, statusEl, fn) {
  btn.disabled = true;
  setStatus(statusEl, '処理中…（内容によっては時間がかかります）');
  try {
    await fn();
    setStatus(statusEl, '完了！ダウンロードが開始されました', 'ok');
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

// ---------------- タブ1: PDF → 画像 ----------------
const toimg = createUploader({ prefix: 'toimg', pdfPreview: true, reorder: false });

const fmtSel = document.getElementById('fmt');
const colorSel = document.getElementById('color');
const transparentCheck = document.getElementById('transparent');

function updateTransparentState() {
  const disabled = fmtSel.value === 'jpg' || colorSel.value === 'mono';
  transparentCheck.disabled = disabled;
  if (disabled) transparentCheck.checked = false;
}
fmtSel.addEventListener('change', updateTransparentState);
colorSel.addEventListener('change', updateTransparentState);

document.querySelectorAll('input[name=size_mode]').forEach(r => {
  r.addEventListener('change', () => {
    const px = document.querySelector('input[name=size_mode]:checked').value === 'px';
    document.getElementById('dpi-box').style.display = px ? 'none' : 'block';
    document.getElementById('px-box').style.display = px ? 'block' : 'none';
  });
});

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

document.getElementById('toimg-btn').addEventListener('click', () => {
  if (!toimg.entries.length) return;
  runTask(document.getElementById('toimg-btn'), toimg.statusEl, async () => {
    const fmt = fmtSel.value;
    const color = colorSel.value;
    const transparent = transparentCheck.checked;
    const doTrim = document.getElementById('trim').checked;
    const sizeMode = document.querySelector('input[name=size_mode]:checked').value;
    const dpi = parseInt(document.getElementById('dpi').value, 10);
    const pxTarget = parseInt(document.getElementById('px').value, 10) || 2000;
    const pagesSpec = document.getElementById('toimg-pages').value;
    const tag = sizeMode === 'dpi' ? `${dpi}dpi` : `${pxTarget}px`;

    const items = [];
    for (const entry of toimg.entries) {
      const pdf = await loadPdfDoc(entry.file);
      const nums = parsePageRange(pagesSpec, pdf.numPages);
      if (!nums.length) {
        pdf.destroy();
        throw new Error(`${entry.file.name}: ページ指定が不正です（1〜${pdf.numPages}）`);
      }
      for (const num of nums) {
        const page = await pdf.getPage(num);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = sizeMode === 'dpi'
          ? dpi / 72
          : pxTarget / Math.max(vp1.width, vp1.height);
        const dpiMeta = sizeMode === 'dpi' ? dpi : Math.max(1, Math.round(72 * scale));

        let canvas = await renderPageToCanvas(page, scale, transparent);
        applyColorMode(canvas, color);
        if (doTrim) canvas = trimCanvas(canvas, transparent, Math.max(8, Math.floor(dpiMeta / 25)));

        let blob = await canvasToBlob(canvas, MIME[fmt], fmt === 'png' ? undefined : 0.92);
        if (fmt === 'png') {
          const withDpi = pngWithDpi(new Uint8Array(await blob.arrayBuffer()), dpiMeta);
          blob = new Blob([withDpi], { type: 'image/png' });
        }
        const numStr = String(num).padStart(3, '0');
        items.push({ name: `${stem(entry.file.name)}_p${numStr}_${tag}.${fmt}`, blob });
      }
      pdf.destroy();
    }
    await deliver(items, `converted_${tag}.zip`);
  });
});

// ---------------- タブ2: 画像 → PDF ----------------
const topdf = createUploader({ prefix: 'topdf', pdfPreview: false, reorder: true });

document.getElementById('topdf-btn').addEventListener('click', () => {
  if (!topdf.entries.length) return;
  runTask(document.getElementById('topdf-btn'), topdf.statusEl, async () => {
    const pageSize = document.getElementById('page-size').value;
    const pdfDoc = await PDFLib.PDFDocument.create();

    for (const entry of topdf.entries) {
      const isJpg = /\.jpe?g$/i.test(entry.file.name);
      // EXIFの回転を反映してキャンバスに描画
      let bmp;
      try {
        bmp = await createImageBitmap(entry.file, { imageOrientation: 'from-image' });
      } catch {
        bmp = await createImageBitmap(entry.file);
      }
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close();

      const mime = isJpg ? 'image/jpeg' : 'image/png';
      const blob = await canvasToBlob(canvas, mime, isJpg ? 0.92 : undefined);
      const bytes = await blob.arrayBuffer();
      const image = isJpg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);

      // ブラウザの96dpi基準でポイントに換算
      const wPt = canvas.width * 72 / 96;
      const hPt = canvas.height * 72 / 96;
      if (pageSize === 'a4') {
        const page = pdfDoc.addPage([A4_W, A4_H]);
        const margin = 24;
        const s = Math.min((A4_W - 2 * margin) / wPt, (A4_H - 2 * margin) / hPt);
        const w = wPt * s, h = hPt * s;
        page.drawImage(image, { x: (A4_W - w) / 2, y: (A4_H - h) / 2, width: w, height: h });
      } else {
        const page = pdfDoc.addPage([wPt, hPt]);
        page.drawImage(image, { x: 0, y: 0, width: wPt, height: hPt });
      }
    }

    const out = await pdfDoc.save();
    const name = topdf.entries.length === 1 ? stem(topdf.entries[0].file.name) + '.pdf' : 'images.pdf';
    downloadBlob(new Blob([out], { type: 'application/pdf' }), name);
  });
});

// ---------------- タブ3: PDF結合・分割 ----------------
const ops = createUploader({ prefix: 'ops', pdfPreview: true, reorder: true });

const opsHints = {
  merge: '結合: ↑↓ボタンで並べた順に1つのPDFへまとめます',
  extract: 'ページ抽出: 指定ページだけの新しいPDFを作ります（複数ファイルは各ファイルに適用しZIPで返却）',
  split: '分割: 各ページを個別のPDFにしてZIPでまとめます',
};
document.querySelectorAll('input[name=ops_mode]').forEach(r => {
  r.addEventListener('change', () => {
    const mode = document.querySelector('input[name=ops_mode]:checked').value;
    document.getElementById('ops-pages-box').style.display = mode === 'extract' ? 'block' : 'none';
    document.getElementById('ops-hint').textContent = opsHints[mode];
  });
});

async function loadPdfLib(file) {
  try {
    return await PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  } catch (err) {
    throw new Error(`${file.name} を開けませんでした（${err.message}）`);
  }
}

document.getElementById('ops-btn').addEventListener('click', () => {
  if (!ops.entries.length) return;
  runTask(document.getElementById('ops-btn'), ops.statusEl, async () => {
    const mode = document.querySelector('input[name=ops_mode]:checked').value;

    if (mode === 'merge') {
      if (ops.entries.length < 2) throw new Error('結合には2つ以上のファイルが必要です');
      const merged = await PDFLib.PDFDocument.create();
      for (const entry of ops.entries) {
        const src = await loadPdfLib(entry.file);
        const pages = await merged.copyPages(src, src.getPageIndices());
        pages.forEach(p => merged.addPage(p));
      }
      const out = await merged.save();
      downloadBlob(new Blob([out], { type: 'application/pdf' }), 'merged.pdf');
      return;
    }

    if (mode === 'extract') {
      const spec = document.getElementById('ops-pages').value;
      if (!spec.trim()) throw new Error('抽出するページを指定してください（例: 1-3,5）');
      const items = [];
      for (const entry of ops.entries) {
        const src = await loadPdfLib(entry.file);
        const nums = parsePageRange(spec, src.getPageCount());
        if (!nums.length) throw new Error(`${entry.file.name}: ページ指定が不正です（1〜${src.getPageCount()}）`);
        const outDoc = await PDFLib.PDFDocument.create();
        const pages = await outDoc.copyPages(src, nums.map(n => n - 1));
        pages.forEach(p => outDoc.addPage(p));
        const out = await outDoc.save();
        items.push({ name: `${stem(entry.file.name)}_extracted.pdf`, blob: new Blob([out], { type: 'application/pdf' }) });
      }
      await deliver(items, 'extracted.zip');
      return;
    }

    // split: 1ページずつ分割
    const items = [];
    for (const entry of ops.entries) {
      const src = await loadPdfLib(entry.file);
      for (let i = 0; i < src.getPageCount(); i++) {
        const outDoc = await PDFLib.PDFDocument.create();
        const [page] = await outDoc.copyPages(src, [i]);
        outDoc.addPage(page);
        const out = await outDoc.save();
        const numStr = String(i + 1).padStart(3, '0');
        items.push({ name: `${stem(entry.file.name)}_p${numStr}.pdf`, blob: new Blob([out], { type: 'application/pdf' }) });
      }
    }
    await deliver(items, 'split.zip');
  });
});

// ---------------- タブ4: テキスト抽出 ----------------
const text = createUploader({ prefix: 'text', pdfPreview: true, reorder: false });

document.getElementById('text-btn').addEventListener('click', () => {
  if (!text.entries.length) return;
  runTask(document.getElementById('text-btn'), text.statusEl, async () => {
    const spec = document.getElementById('text-pages').value;
    const items = [];
    for (const entry of text.entries) {
      const pdf = await loadPdfDoc(entry.file);
      const nums = parsePageRange(spec, pdf.numPages);
      if (!nums.length) {
        pdf.destroy();
        throw new Error(`${entry.file.name}: ページ指定が不正です（1〜${pdf.numPages}）`);
      }
      const parts = [];
      for (const num of nums) {
        const page = await pdf.getPage(num);
        const content = await page.getTextContent();
        const pageText = content.items
          .map(item => item.str + (item.hasEOL ? '\n' : ''))
          .join('')
          .trim();
        parts.push(pageText);
      }
      pdf.destroy();
      items.push({
        name: `${stem(entry.file.name)}.txt`,
        blob: new Blob([parts.join('\n\n')], { type: 'text/plain;charset=utf-8' }),
      });
    }
    await deliver(items, 'text.zip');
  });
});
