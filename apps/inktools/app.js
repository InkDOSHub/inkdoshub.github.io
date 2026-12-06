/* InkTools app (item TOOLS-APP1): PDF and image tools on this device, with InkShell's InkTools
   (../../InkShell/inktools/inktools.js: qpdf, ImageMagick, 7-Zip in WebAssembly, one Worker per run). */
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const OPS = {
    merge: ['Merge', 'Join PDFs into one, in the order of the list.'],
    split: ['Split into pages', 'One PDF per page.'],
    pages: ['Pick pages', 'Keep only some pages, in the order you type (1-3,5,8-z; z is the last page).'],
    rotate: ['Rotate', 'Turn every page of the PDFs.'],
    smaller: ['Make smaller', 'Rewrite the PDFs with compressed objects. Scanned pages keep their images as they are.'],
    info: ['Info', 'Pages and a structure check of each PDF.'],
    img2pdf: ['Images to PDF', 'One PDF with one image per page, in the order of the list.'],
    convert: ['Convert', 'Images to JPG, PNG, WebP or PDF.'],
    resize: ['Resize', 'Smaller images (the proportions are kept).'],
    zip: ['Make .zip', 'One .zip with every file in the list. A password is optional (anyone with it can open the .zip).'],
    '7z': ['Make .7z', 'One .7z with every file in the list (smaller than .zip). With a password the file names are hidden too.'],
    extract: ['Extract', 'Unpack .zip, .7z, .rar, .tar, .gz, .xz and more into a folder "extracted". Type the password if the archive has one.'],
    list: ['List contents', 'What is inside each archive, without unpacking it.'],
    check: ['Check a PDF', 'An antivirus-style report for one PDF: scripts, auto-run actions, launches, attachments.'],
    sanitize: ['Sanitize a PDF', 'Remove scripts, actions and attachments from a PDF.'],
    lock: ['Add a password', 'The PDF asks for this password to open (AES-256).'],
    unlock: ['Remove a password', 'Type the PDF password; the copy opens without it.'],
    unrestrict: ['Remove restrictions', 'Remove printing, copying and editing limits (owner password only).'],
    nometa: ['Remove metadata', 'Remove the author, software and dates stored in the PDF.'],
    cmd: ['Command', 'Run qpdf, magick or 7zz with the files above as they are named in the list.'],
  };
  const FRAMES = { check: '../seguranca/pdf.html', sanitize: '../../visualizadores/bentopdf/sanitize-pdf.html', nometa: '../../visualizadores/bentopdf/remove-metadata.html' };
  let op = 'merge', files = [], urls = [];
  const isArc = (n) => /\.(zip|7z|rar|tar|gz|tgz|xz|txz|bz2|tbz2|zst|lz|lzma|cab|iso|wim|cpio|arj|lzh)$/i.test(n);
  const fmt = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const isPdf = (n) => /\.pdf$/i.test(n), isImg = (n) => /\.(jpe?g|png|gif|webp|bmp|tiff?|heic|heif|avif)$/i.test(n);
  const base = (n) => n.replace(/\.[^.]*$/, '');

  function choose(o) {
    op = o;
    for (const b of $('side').querySelectorAll('button')) b.classList.toggle('on', b.dataset.op === o);
    $('op-title').textContent = OPS[o][0]; $('op-sub').textContent = OPS[o][1];
    for (const f of document.querySelectorAll('.xt-field')) f.hidden = !f.dataset.for.split(' ').includes(o);
    const fr = FRAMES[o]; $('frame').hidden = !fr; $('drop').hidden = $('opts').hidden = !!fr; if (fr) $('res').hidden = true;
    if (fr && $('frame').getAttribute('src') !== fr) $('frame').setAttribute('src', fr);
    show();
  }
  function add(list) {
    for (const f of list) {
      let n = f.name.replace(/[\/\\]/g, '_'), i = 1;
      while (files.some((g) => g.name === n)) n = f.name.replace(/(\.[^.]*)?$/, '-' + (++i) + '$1');
      files.push(new File([f], n, { type: f.type }));
    }
    show();
  }
  function show() {
    const ul = $('in'); ul.textContent = '';
    files.forEach((f, i) => {
      const li = document.createElement('li');
      const n = document.createElement('span'); n.className = 'n'; n.textContent = f.name;
      const s = document.createElement('span'); s.className = 'sz'; s.textContent = fmt(f.size);
      li.append(n, s);
      if (i > 0) { const up = document.createElement('button'); up.type = 'button'; up.textContent = '↑'; up.title = 'Move up'; up.onclick = () => { [files[i - 1], files[i]] = [files[i], files[i - 1]]; show(); }; li.append(up); }
      const rm = document.createElement('button'); rm.type = 'button'; rm.textContent = 'Remove'; rm.onclick = () => { files.splice(i, 1); show(); }; li.append(rm);
      ul.appendChild(li);
    });
    $('go').disabled = !files.length && op !== 'cmd';
  }
  function words(s) { const r = []; let m; const re = /"([^"]*)"|'([^']*)'|(\S+)/g; while ((m = re.exec(s))) r.push(m[1] ?? m[2] ?? m[3]); return r; }
  function jobs() {
    const names = files.map((f) => f.name), pdf = names.filter(isPdf), img = names.filter(isImg);
    const need = (l, what) => { if (!l.length) throw new Error('Add ' + what + ' first.'); return l; };
    switch (op) {
      case 'merge': return [['qpdf', ['--empty', '--pages', ...need(pdf, 'PDF files'), '--', 'merged.pdf']]];
      case 'split': return need(pdf, 'a PDF').map((p) => ['qpdf', [p, '--split-pages', base(p) + '-page.pdf']]);
      case 'pages': {
        const r = $('o-pages').value.replace(/\s+/g, ''); if (!/^[0-9zr,-]+$/i.test(r)) throw new Error('Type the pages, e.g. 1-3,5,8-z.');
        return need(pdf, 'a PDF').map((p) => ['qpdf', ['--empty', '--pages', p, r, '--', base(p) + '-pages.pdf']]);
      }
      case 'rotate': return need(pdf, 'a PDF').map((p) => ['qpdf', [p, base(p) + '-rotated.pdf', '--rotate=' + $('o-rot').value]]);
      case 'smaller': return need(pdf, 'a PDF').map((p) => ['qpdf', ['--object-streams=generate', '--compression-level=9', '--recompress-flate', p, base(p) + '-smaller.pdf']]);
      case 'info': return need(pdf, 'a PDF').flatMap((p) => [['qpdf', ['--show-npages', p], p + ': pages'], ['qpdf', ['--check', p], p + ': check']]);
      case 'img2pdf': return [['magick', [...need(img, 'images'), 'images.pdf']]];
      case 'convert': { const x = $('o-fmt').value; return need(img, 'images').map((p) => ['magick', [p, ...(x === 'jpg' || x === 'webp' ? ['-quality', '85'] : []), base(p) + '.' + x]]); }
      case 'resize': return need(img, 'images').map((p) => ['magick', [p, '-resize', $('o-size').value, base(p) + '-small' + (p.match(/\.[^.]*$/) || ['.jpg'])[0]]]);
      case 'zip': case '7z': { const pw = $('o-pass').value; return [['7zz', ['a', '-t' + op, ...(pw ? ['-p' + pw] : []), ...(pw && op === '7z' ? ['-mhe=on'] : []), 'files.' + op, ...need(names, 'files')]]]; }
      case 'extract': { const pw = $('o-pass').value; return need(names.filter(isArc), 'an archive').map((p) => ['7zz', ['x', '-y', '-p' + pw, '-oextracted/' + base(p), p]]); }
      case 'list': return need(names.filter(isArc), 'an archive').map((p) => ['7zz', ['l', p], p]);
      case 'lock': { const pw = $('o-pass').value; if (!pw) throw new Error('Type the password first.'); return need(pdf, 'a PDF').map((p) => ['qpdf', ['--encrypt', '--user-password=' + pw, '--owner-password=' + pw, '--bits=256', '--', p, base(p) + '-locked.pdf']]); }
      case 'unlock': { const pw = $('o-pass').value; if (!pw) throw new Error('Type the PDF password first.'); return need(pdf, 'a PDF').map((p) => ['qpdf', ['--password=' + pw, '--decrypt', p, base(p) + '-unlocked.pdf']]); }
      case 'unrestrict': return need(pdf, 'a PDF').map((p) => ['qpdf', ['--decrypt', p, base(p) + '-unrestricted.pdf']]);
      default: { const w = words($('o-cmd').value); if (!w.length) throw new Error('Type a command.'); return [[w[0], w.slice(1)]]; }
    }
  }
  function result(name, blob) {
    const u = URL.createObjectURL(blob); urls.push(u);
    const li = document.createElement('li');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = name;
    const s = document.createElement('span'); s.className = 'sz'; s.textContent = fmt(blob.size);
    const a = document.createElement('a'); a.href = u; a.download = name.split('/').pop(); a.textContent = 'Save';
    li.append(n, s, a);
    if (/\.(pdf|jpe?g|png|webp|gif)$/i.test(name)) { const o = document.createElement('a'); o.href = u; o.target = '_blank'; o.rel = 'noopener'; o.textContent = 'Open'; li.append(o); }
    const f = new File([blob], name.split('/').pop(), { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Share'; b.onclick = () => navigator.share({ files: [f] }).catch(() => {}); li.append(b); }
    $('out').appendChild(li);
  }
  async function run() {
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    $('res').hidden = false; $('out').textContent = ''; $('log').textContent = ''; $('st').className = 'xt-st'; $('st').textContent = 'Working…'; $('go').disabled = true;
    const t0 = performance.now(); let bad = 0, made = 0;
    try {
      const input = {}; for (const f of files) input[f.name] = f;
      const list = jobs();
      for (let i = 0; i < list.length; i++) {
        const [prog, args, label] = list[i];
        $('bar').hidden = false; $('bar').firstChild.style.width = Math.round(100 * i / list.length) + '%';
        const r = await InkTools.run(prog, args, { files: input, onProgress: (g, t) => { $('st').textContent = 'Downloading ' + prog + ' (once) ' + Math.round(100 * g / t) + '%'; } });
        $('st').textContent = 'Working…';
        const text = (r.stdout + r.stderr).trim();
        if (label || op === 'cmd' || r.code) $('log').textContent += (label ? label + ': ' : '$ ' + prog + ' ' + args.map((a) => a.replace(/^(-p|--(?:user-|owner-)?password=).+/, '$1***')).join(' ') + '\n') + (text || (r.code ? '' : 'ok')) + (r.code ? ' [error ' + r.code + ']' : '') + '\n';
        if (r.code && !(op === 'info' && r.code === 3)) bad++; // qpdf --check: 3 = warnings only
        for (const [n, b] of Object.entries(r.files)) if (!(n in input)) { result(n, b); made++; }
      }
      $('bar').firstChild.style.width = '100%';
      $('st').textContent = (bad ? 'Finished with errors' : 'Done') + (made ? ' · ' + made + ' file' + (made > 1 ? 's' : '') : '') + ' · ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s';
      $('st').classList.add(bad ? 'bad' : 'ok');
    } catch (e) {
      $('st').textContent = String(e && e.message || e); $('st').classList.add('bad');
    } finally { $('go').disabled = !files.length && op !== 'cmd'; setTimeout(() => { $('bar').hidden = true; }, 600); }
  }

  $('side').addEventListener('click', (e) => { const b = e.target.closest('button[data-op]'); if (b) choose(b.dataset.op); });
  $('pick').onclick = () => $('fi').click();
  $('fi').onchange = () => { add($('fi').files); $('fi').value = ''; };
  const dz = $('drop');
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('on'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('on'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('on'); add(e.dataTransfer.files); });
  $('clear').onclick = () => { files = []; show(); $('res').hidden = true; };
  $('go').onclick = run;
  // ?op=merge|split|... opens a tool; files handed over by the Hub launcher arrive as "ink-arquivos" (same as the other apps)
  const q = new URLSearchParams(location.search).get('op'); choose(OPS[q] ? q : 'merge');
  window.addEventListener('inkos:file', (e) => { const f = e.detail && (e.detail.file || e.detail); if (f instanceof Blob) add([f]); });
  if (!window.InkTools) { $('st').textContent = 'InkTools did not load (InkShell/inktools). Check the connection and reload.'; $('res').hidden = false; $('st').classList.add('bad'); }
})();
