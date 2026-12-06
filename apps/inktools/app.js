/* InkTools app (items TOOLS-APP1, TOOLS-APP4): every PDF, image, archive and security tool of the Hub in one app.
   Tools marked "run" work here with InkShell's InkTools (../../InkShell/inktools/inktools.js: qpdf, ImageMagick and 7-Zip
   in WebAssembly, one Worker per run). Tools marked "frame" are Hub pages shown inside the app (?embed=1 hides their bar):
   the BentoPDF tools, the archive browser, the PDF check and the folder scans. Routes live in the hash:
   "" = home, "#merge" = a tool, "#pdf/sign-pdf" = a BentoPDF tool. */
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const PDF = window.InkToolsPdf || { TAGS: [], CATS: [], ICONS: {}, ALL: [] };
  // no ".html": hub.inkdos.workers.dev answers *.html with a 307 to the bare name, and iPhone Safari left the frame blank
  const BENTO = (id) => '../../visualizadores/bentopdf/' + id + '?embed=1';

  // stroke icons (24 px grid)
  const IC = {
    merge: 'M8 4h7l4 4v9M5 7h7l4 4v9H5z', split: 'M4 4h6.5v16H4zM13.5 4H20v16h-6.5', pages: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
    rotate: 'M20 12a8 8 0 11-2.34-5.66M20 4v5h-5', smaller: 'M4 14h6v6M20 10h-6V4M10 14l-6 6M14 10l6-6',
    info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 7.6v.4', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9h.01',
    img2pdf: 'M3 6h11v9H3zM3 12.5l3-3 3.5 3.5M14 10h3.5L21 13.5V21h-9v-3', convert: 'M4 8h13l-3-3M20 16H7l3 3',
    resize: 'M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7', box: 'M3.5 7.5L12 3.5l8.5 4v9L12 20.5l-8.5-4zM3.5 7.5l8.5 4 8.5-4M12 11.5v9',
    zip: 'M4 4h16v4H4zM5 8v12h14V8M10 12h4', z7: 'M4 4h16v4H4zM5 8v12h14V8M9.5 12h5l-3 5', extract: 'M4 4h16v4H4zM5 8v12h14V8M12 11v6M9.5 14.5L12 17l2.5-2.5',
    list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5',
    sanitize: 'M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z',
    lock: 'M5.5 11h13v10h-13zM8.5 11V7.5a3.5 3.5 0 017 0V11', unlock: 'M5.5 11h13v10h-13zM8.5 11V7.5a3.5 3.5 0 016.8-1.2',
    key: 'M8 13a4 4 0 110 8 4 4 0 010-8zM11 15.5l8.5-8.5M16.5 10l2 2M14.5 12l1.5 1.5', tag: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01',
    sliders: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4', scan: 'M3 6h6l2 2h10v4M3 6v13h8M16.5 20a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM21 22l-2-2',
    term: 'M4 5h16v14H4zM7.5 10l2.5 2-2.5 2M12.5 14.5h4', grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
    home: 'M4 11l8-7 8 7M6 9.5V20h4.5v-5h3v5H18V9.5', doc: 'M6 3h8l4 4v14H6zM14 3v4h4',
  };
  const svg = (k) => IC[k] ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + IC[k] + '"/></svg>'
    : '<svg class="ph" viewBox="0 0 256 256" aria-hidden="true">' + (PDF.ICONS[k] || '') + '</svg>';

  const KINDS = { pdf: 'PDF', img: 'Images', zip: 'Archives', sec: 'Security', cmd: 'Advanced' };
  // run = works here; frame = a Hub page shown inside the app; accept = file picker filter
  const TOOLS = [
    { id: 'merge', k: 'pdf', ic: 'merge', name: 'Merge', tip: 'Join PDFs into one', sub: 'Join PDFs into one, in the order of the list.', accept: '.pdf', what: 'PDF files', kw: 'combine join' },
    { id: 'split', k: 'pdf', ic: 'split', name: 'Split into pages', tip: 'One PDF per page', sub: 'One PDF per page.', accept: '.pdf', what: 'a PDF', kw: 'separate' },
    { id: 'pages', k: 'pdf', ic: 'pages', name: 'Pick pages', tip: 'Keep or reorder pages', sub: 'Keep only some pages, in the order you type (1-3,5,8-z; z is the last page).', accept: '.pdf', what: 'a PDF', kw: 'extract delete reorder' },
    { id: 'rotate', k: 'pdf', ic: 'rotate', name: 'Rotate', tip: 'Turn every page', sub: 'Turn every page of the PDFs.', accept: '.pdf', what: 'PDF files', kw: 'turn' },
    { id: 'smaller', k: 'pdf', ic: 'smaller', name: 'Make smaller', tip: 'Lossless, keeps quality', sub: 'Rewrite the PDFs with compressed objects (lossless). For scanned pages, use Compress PDF.', accept: '.pdf', what: 'PDF files', kw: 'compress optimize size' },
    { id: 'info', k: 'pdf', ic: 'info', name: 'Info', tip: 'Pages and structure check', sub: 'Pages and a structure check of each PDF.', accept: '.pdf', what: 'PDF files', kw: 'pages check' },
    { id: 'img2pdf', k: 'img', ic: 'img2pdf', name: 'Images to PDF', tip: 'One image per page', sub: 'One PDF with one image per page, in the order of the list.', accept: 'image/*', what: 'images', kw: 'jpg png heic photo' },
    { id: 'convert', k: 'img', ic: 'convert', name: 'Convert', tip: 'JPG, PNG, WebP or PDF', sub: 'Images to JPG, PNG, WebP or PDF.', accept: 'image/*', what: 'images', kw: 'jpg png webp heic format' },
    { id: 'resize', k: 'img', ic: 'resize', name: 'Resize', tip: 'Smaller images', sub: 'Smaller images (the proportions are kept).', accept: 'image/*', what: 'images', kw: 'scale shrink' },
    { id: 'browse', k: 'zip', ic: 'box', name: 'Open an archive', tip: 'Browse and take files out', sub: '', frame: '../zip/?embed=1', kw: 'zip rar 7z tar unzip browse' },
    { id: 'zip', k: 'zip', ic: 'zip', name: 'Make .zip', tip: 'Optional password', sub: 'One .zip with every file in the list. A password is optional (anyone with it can open the .zip).', what: 'files', kw: 'compress archive' },
    { id: '7z', k: 'zip', ic: 'z7', name: 'Make .7z', tip: 'Smaller, hidden names', sub: 'One .7z with every file in the list (smaller than .zip). With a password the file names are hidden too.', what: 'files', kw: 'compress archive 7zip' },
    { id: 'extract', k: 'zip', ic: 'extract', name: 'Extract', tip: '.zip .7z .rar .tar and more', sub: 'Unpack .zip, .7z, .rar, .tar, .gz, .xz and more into a folder "extracted". Type the password if the archive has one.', what: 'archives', kw: 'unzip unpack rar' },
    { id: 'list', k: 'zip', ic: 'list', name: 'List contents', tip: 'Without unpacking', sub: 'What is inside each archive, without unpacking it.', what: 'archives', kw: 'view' },
    { id: 'check', k: 'sec', ic: 'shield', name: 'Check a PDF', tip: 'Antivirus-style report', sub: '', frame: '../seguranca/pdf?embed=1', kw: 'antivirus malware scan javascript security' },
    { id: 'sanitize', k: 'sec', ic: 'sanitize', name: 'Sanitize a PDF', tip: 'Remove scripts and actions', sub: '', frame: BENTO('sanitize-pdf'), kw: 'clean javascript attachments' },
    { id: 'lock', k: 'sec', ic: 'lock', name: 'Add a password', tip: 'AES-256', sub: 'The PDF asks for this password to open (AES-256).', accept: '.pdf', what: 'PDF files', kw: 'encrypt protect' },
    { id: 'unlock', k: 'sec', ic: 'unlock', name: 'Remove a password', tip: 'You type the password', sub: 'Type the PDF password; the copy opens without it.', accept: '.pdf', what: 'PDF files', kw: 'decrypt' },
    { id: 'unrestrict', k: 'sec', ic: 'key', name: 'Remove restrictions', tip: 'Printing, copying, editing', sub: 'Remove printing, copying and editing limits (owner password only).', accept: '.pdf', what: 'PDF files', kw: 'permissions owner' },
    { id: 'perms', k: 'sec', ic: 'sliders', name: 'Change permissions', tip: 'Allow or block printing, copying', sub: '', frame: BENTO('change-permissions'), kw: 'restrictions owner' },
    { id: 'nometa', k: 'sec', ic: 'tag', name: 'Remove metadata', tip: 'Author, software, dates', sub: '', frame: BENTO('remove-metadata'), kw: 'privacy author' },
    { id: 'scans', k: 'sec', ic: 'scan', name: 'Folder and drive scans', tip: 'Windows, Linux, macOS', sub: '', frame: '../seguranca/?embed=1', kw: 'office macro archive risky powershell clean folder drive' },
    { id: 'cmd', k: 'cmd', ic: 'term', name: 'Command', tip: 'qpdf, magick, 7zz', sub: 'Run qpdf, magick or 7zz with the files above as they are named in the list.', what: 'files', kw: 'terminal advanced' },
  ];
  const BY = Object.fromEntries(TOOLS.map((t) => [t.id, t]));
  // BentoPDF tools that the app already has: open the app's own tool instead
  const SAME = { 'merge-pdf': 'merge', 'split-pdf': 'split', 'rotate-pdf': 'rotate', 'extract-pages': 'pages', 'image-to-pdf': 'img2pdf',
    'encrypt-pdf': 'lock', 'decrypt-pdf': 'unlock', 'remove-restrictions': 'unrestrict', 'check-security': 'check', 'sanitize-pdf': 'sanitize',
    'remove-metadata': 'nometa', 'change-permissions': 'perms' };
  const NAME = Object.fromEntries(PDF.ALL);
  const CAT = {}; PDF.CATS.forEach(([, en, ids]) => ids.forEach((id) => { CAT[id] = en; }));
  const POPULAR = ['merge', 'pdf/compress-pdf', 'pdf/edit-pdf', 'pdf/sign-pdf', 'pdf/pdf-to-docx', 'img2pdf', 'browse', 'check'];

  const GROUPS = [['pdf', ['merge', 'split', 'pages', 'rotate', 'smaller', 'info', '*pdf']], ['img', ['img2pdf', 'convert', 'resize']],
    ['zip', ['browse', 'zip', '7z', 'extract', 'list']], ['sec', ['check', 'sanitize', 'lock', 'unlock', 'unrestrict', 'perms', 'nometa', 'scans']], ['cmd', ['cmd']]];
  const pdfRoute = (id) => (SAME[id] ? SAME[id] : 'pdf/' + id);
  // one color per tool (Hub icon style: rounded square, light-to-deep gradient, white symbol), like Apple Settings
  const C = { blue: ['#5aa9ff', '#0a64d8'], indigo: ['#7d7aff', '#4b44d6'], teal: ['#3fd0c9', '#0f8f8a'], orange: ['#ffad4d', '#f07400'],
    green: ['#5fd37a', '#25a244'], gray: ['#a7adb7', '#6b7280'], red: ['#ff7a7e', '#d92d33'], pink: ['#ff7fae', '#e0336f'],
    purple: ['#c08cff', '#8b3fe0'], cyan: ['#5cd3f5', '#0a93c4'], amber: ['#ffd25a', '#e59a00'], brown: ['#c9a17a', '#8c6239'],
    slate: ['#8ea2bd', '#4a5b74'], sec: ['#4fbf84', '#2f8f5b'], navy: ['#4f7cff', '#1e3fae'], yellow: ['#ffe066', '#e0b000'], black: ['#4a4f57', '#16181c'] };
  const COL = { '': 'blue', merge: 'blue', split: 'indigo', pages: 'teal', rotate: 'orange', smaller: 'green', info: 'gray', '*pdf': 'red',
    img2pdf: 'pink', convert: 'purple', resize: 'cyan', browse: 'amber', zip: 'brown', '7z': 'slate', extract: 'green', list: 'gray',
    check: 'sec', sanitize: 'purple', lock: 'navy', unlock: 'orange', unrestrict: 'yellow', perms: 'gray', nometa: 'pink', scans: 'teal', cmd: 'black' };
  const CATCOL = ['indigo', 'red', 'orange', 'purple', 'blue', 'sec', 'cyan', 'green']; // BentoPDF tools: by category (PDF.CATS order)
  const CATI = {}; PDF.CATS.forEach(([, , ids], i) => ids.forEach((id) => { CATI[id] = i; }));
  function color(route) {
    const n = COL[route] || (route.startsWith('pdf/') ? (CATI[route.slice(4)] != null ? CATCOL[CATI[route.slice(4)] % CATCOL.length] : 'red') : 'blue');
    return '--c1:' + C[n][0] + ';--k:' + C[n][1];
  }
  function info(route) {
    if (route === '*pdf') return { k: 'pdf', ic: 'grid', name: 'All PDF tools', tip: PDF.ALL.length + ' tools' };
    if (route === '') return { k: 'top', ic: 'home', name: 'Start', tip: '' };
    if (route.startsWith('pdf/')) { const id = route.slice(4); return { k: 'pdf', ic: PDF.ICONS[id] ? id : 'doc', name: NAME[id] || id, tip: CAT[id] || 'PDF' }; }
    return BY[route];
  }

  // ---------- center ----------
  function buildCenter() {
    $('popular').appendChild(group('Most used', POPULAR));
    $('c-ic').innerHTML = svg('grid'); $('c-ic').parentNode.style.cssText = color('*pdf');
    $('c-sub').textContent = PDF.ALL.length + ' tools by category: sign, compress, convert, OCR, forms and more.';
    PDF.CATS.forEach(([, en, ids]) => $('boxes').appendChild(group(en, ids.map(pdfRoute))));
  }

  // ---------- left: the tool list (search filters it, and finds the BentoPDF tools too) ----------
  function item(route) {
    const t = info(route), a = document.createElement('a');
    a.className = 'xt-item'; a.style.cssText = color(route); a.href = '#' + (route === '*pdf' ? 'pdf' : route); a.dataset.r = route;
    a.innerHTML = '<span class="xt-ico">' + svg(t.ic) + '</span><span class="xt-nm"></span><svg class="xt-gt" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    a.querySelector('.xt-nm').textContent = t.name;
    return a;
  }
  function group(title, routes) {
    const g = document.createElement('div'); g.className = 'xt-group';
    if (title) { const h = document.createElement('div'); h.className = 'xt-gh'; h.textContent = title; g.appendChild(h); }
    const box = document.createElement('div'); box.className = 'xt-list'; routes.forEach((r) => box.appendChild(item(r))); g.appendChild(box);
    return g;
  }
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const PT = Object.fromEntries(PDF.TAGS.map(([id, pt]) => [id, pt]));
  function side() {
    const L = $('side-list'); L.textContent = '';
    const q = norm($('q').value.trim());
    if (!q) {
      L.appendChild(group('', ['']));
      GROUPS.forEach(([k, routes]) => L.appendChild(group(KINDS[k], routes)));
    } else {
      const words = q.split(/\s+/), hit = (s) => words.every((w) => norm(s).includes(w));
      const r = TOOLS.filter((t) => hit(t.name + ' ' + t.tip + ' ' + t.sub + ' ' + (t.kw || '') + ' ' + KINDS[t.k])).map((t) => t.id);
      PDF.ALL.forEach(([id, n]) => { if (!SAME[id] && hit(n + ' ' + id + ' ' + (PT[id] || '') + ' ' + (CAT[id] || ''))) r.push('pdf/' + id); });
      if (r.length) L.appendChild(group(r.length + ' found', r.slice(0, 80)));
      else { const p = document.createElement('p'); p.className = 'xt-empty'; p.textContent = 'No tool matches.'; L.appendChild(p); }
    }
    mark();
  }
  let cur = '';
  function mark() {
    const items = $('side-list').querySelectorAll('.xt-item');
    let on = Array.prototype.find.call(items, (a) => a.dataset.r === cur);
    if (!on && cur.startsWith('pdf/')) on = Array.prototype.find.call(items, (a) => a.dataset.r === '*pdf');
    for (const a of items) a.classList.toggle('on', a === on);
    if (on && on.scrollIntoView && !narrow()) { const r = on.getBoundingClientRect(), s = $('side').getBoundingClientRect(); if (r.top < s.top || r.bottom > s.bottom) on.scrollIntoView({ block: 'nearest' }); }
  }

  // ---------- bar: on a phone the list is the first screen and a tool opens over it ("‹ InkTools" goes back) ----------
  const homeA = document.querySelector('.ink-home'), titleEl = document.querySelector('.ink-title');
  const mq = window.matchMedia('(max-width: 700px)'), narrow = () => mq.matches;
  function bar(title) {
    const inTool = narrow() && !!cur;
    homeA.setAttribute('href', inTool ? '#' : '../../');
    let tn = Array.prototype.find.call(homeA.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim());
    if (!tn) { tn = document.createTextNode(''); homeA.appendChild(tn); }
    tn.nodeValue = inTool ? 'InkTools' : 'InkDOS Hub';
    titleEl.textContent = (cur && title) || 'InkTools';
    document.title = (cur && title ? title + ' · ' : '') + 'InkTools · InkDOS Hub';
  }

  // ---------- routes: "" start, "#merge" a tool, "#pdf" all PDF tools, "#pdf/sign-pdf" a BentoPDF tool ----------
  let op = null;
  function view(which) {
    for (const v of ['home', 'catalog', 'tool', 'framewrap']) $(v).hidden = v !== which;
    $('main').classList.toggle('framed', which === 'framewrap');
    $('main').classList.toggle('open', !!cur);
    if (which !== 'framewrap' && $('frame').getAttribute('src')) { $('frame').removeAttribute('src'); $('frame').src = 'about:blank'; } // frees the page's memory
    $('pane').scrollTop = 0;
  }
  // a Hub page inside the app: the same header as the app's own tools; BentoPDF pages get the tool's color (&ac=)
  // and hide their own title (bento-carry.js); their subtitle is copied into the header
  function frame(src, route, t) {
    view('framewrap'); bar(t.name);
    $('f-head').style.cssText = color(route); $('f-ic').innerHTML = svg(t.ic); $('f-title').textContent = t.name; $('f-sub').textContent = t.sub || t.tip || '';
    if (route.startsWith('pdf/') || /bentopdf/.test(src)) src += '&ac=' + color(route).split('--k:#')[1];
    const f = $('frame');
    if (f.dataset.src !== src) {
      // location.replace: a tool change adds no history entry inside the frame, so Safari's Back leaves the tool in one tap;
      // hidden until loaded, so the tool's page does not flash before it takes the app's look
      f.dataset.src = src; f.style.visibility = 'hidden';
      try { f.contentWindow.location.replace(new URL(src, location.href).href); } catch (_) { f.src = src; }
    } else sub();
  }
  function sub() {
    try { const p = $('frame').contentDocument.querySelector('#back-to-tools ~ h1 + p'); if (p && p.textContent.trim()) $('f-sub').textContent = p.textContent.trim(); } catch (_) {}
  }
  $('frame').addEventListener('load', () => { sub(); setTimeout(() => { sub(); $('frame').style.visibility = ''; }, 250); setTimeout(sub, 600); });
  function route() {
    let h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    if (h.startsWith('pdf/') && SAME[h.slice(4)]) h = SAME[h.slice(4)];
    op = null;
    if (h === 'pdf') { cur = '*pdf'; view('catalog'); bar('All PDF tools'); return mark(); }
    if (h.startsWith('pdf/') && NAME[h.slice(4)]) { cur = h; frame(BENTO(h.slice(4)), h, info(h)); return mark(); }
    const t = BY[h];
    if (!t) { cur = ''; view('home'); bar(); return mark(); }
    cur = h; mark();
    if (t.frame) return frame(t.frame, h, t);
    op = t.id; view('tool'); bar(t.name);
    $('tool').className = 'xt-tool'; $('tool').style.cssText = color(t.id);
    $('t-ic').innerHTML = svg(t.ic); $('t-title').textContent = t.name; $('t-sub').textContent = t.sub;
    $('drop-what').textContent = op === 'cmd' ? 'Drop the files the command uses' : 'Drop ' + t.what + ' here';
    $('fi').accept = t.accept || '';
    for (const f of document.querySelectorAll('.xt-field')) f.hidden = !f.dataset.for.split(' ').includes(op);
    $('o-pass').placeholder = /^(zip|7z|extract)$/.test(op) ? 'optional' : 'required';
    $('o-pass-l').textContent = op === 'unlock' ? 'PDF password' : 'Password';
    $('res').hidden = true;
    show();
  }

  // ---------- files ----------
  let files = [], urls = [];
  const isArc = (n) => /\.(zip|7z|rar|tar|gz|tgz|xz|txz|bz2|tbz2|zst|lz|lzma|cab|iso|wim|cpio|arj|lzh)$/i.test(n);
  const fmt = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const isPdf = (n) => /\.pdf$/i.test(n), isImg = (n) => /\.(jpe?g|png|gif|webp|bmp|tiff?|heic|heif|avif)$/i.test(n);
  const base = (n) => n.replace(/\.[^.]*$/, '');
  const ext = (n) => (isPdf(n) ? 'pdf' : isImg(n) ? 'img' : isArc(n) ? 'zip' : 'doc');
  function add(list) {
    for (const f of list) {
      let n = f.name.replace(/[\/\\]/g, '_'), i = 1;
      while (files.some((g) => g.name === n)) n = f.name.replace(/(\.[^.]*)?$/, '-' + (++i) + '$1');
      files.push(new File([f], n, { type: f.type }));
    }
    show();
  }
  function row(name, size, kind) {
    const li = document.createElement('li');
    const b = document.createElement('span'); b.className = 'xt-badge b-' + kind; b.textContent = (name.match(/\.([^.\/]{1,4})$/) || ['', 'file'])[1].toUpperCase();
    const n = document.createElement('span'); n.className = 'n'; n.textContent = name;
    const s = document.createElement('span'); s.className = 'sz'; s.textContent = fmt(size);
    li.append(b, n, s); return li;
  }
  function show() {
    const ul = $('in'); ul.textContent = '';
    files.forEach((f, i) => {
      const li = row(f.name, f.size, ext(f.name));
      if (i > 0) { const up = document.createElement('button'); up.type = 'button'; up.className = 'xt-mini'; up.textContent = '↑'; up.title = 'Move up'; up.onclick = () => { [files[i - 1], files[i]] = [files[i], files[i - 1]]; show(); }; li.append(up); }
      const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'xt-mini'; rm.textContent = '✕'; rm.title = 'Remove'; rm.onclick = () => { files.splice(i, 1); show(); }; li.append(rm);
      ul.appendChild(li);
    });
    $('drop').classList.toggle('has', files.length > 0);
    $('go').disabled = !files.length && op !== 'cmd';
  }
  const seg = (id) => ($(id).querySelector('.on') || $(id).firstElementChild).dataset.v;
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
      case 'rotate': return need(pdf, 'a PDF').map((p) => ['qpdf', [p, base(p) + '-rotated.pdf', '--rotate=' + seg('o-rot')]]);
      case 'smaller': return need(pdf, 'a PDF').map((p) => ['qpdf', ['--object-streams=generate', '--compression-level=9', '--recompress-flate', p, base(p) + '-smaller.pdf']]);
      case 'info': return need(pdf, 'a PDF').flatMap((p) => [['qpdf', ['--show-npages', p], p + ': pages'], ['qpdf', ['--check', p], p + ': check']]);
      case 'img2pdf': return [['magick', [...need(img, 'images'), 'images.pdf']]];
      case 'convert': { const x = seg('o-fmt'); return need(img, 'images').map((p) => ['magick', [p, ...(x === 'jpg' || x === 'webp' ? ['-quality', '85'] : []), base(p) + '.' + x]]); }
      case 'resize': return need(img, 'images').map((p) => ['magick', [p, '-resize', seg('o-size'), base(p) + '-small' + (p.match(/\.[^.]*$/) || ['.jpg'])[0]]]);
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
    const li = row(name, blob.size, ext(name));
    const a = document.createElement('a'); a.className = 'xt-mini acc'; a.href = u; a.download = name.split('/').pop(); a.textContent = 'Save';
    li.append(a);
    if (/\.(pdf|jpe?g|png|webp|gif)$/i.test(name)) { const o = document.createElement('a'); o.className = 'xt-mini'; o.href = u; o.target = '_blank'; o.rel = 'noopener'; o.textContent = 'Open'; li.append(o); }
    const f = new File([blob], name.split('/').pop(), { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { const b = document.createElement('button'); b.type = 'button'; b.className = 'xt-mini'; b.textContent = 'Share'; b.onclick = () => navigator.share({ files: [f] }).catch(() => {}); li.append(b); }
    $('out').appendChild(li);
  }
  async function run() {
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    $('res').hidden = false; $('out').textContent = ''; $('log').textContent = ''; $('log').hidden = true;
    $('st').className = 'xt-st'; $('st').textContent = 'Working…'; $('go').disabled = true;
    $('res').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const t0 = performance.now(); let bad = 0, made = 0;
    // INKTOOLS-PROGRESS: % of the input read, MB written and seconds, refreshed every second, so a long run never looks stuck
    let pg = null, step = '', dl = false;
    const mb = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : Math.round(n / 1048576) + ' MB';
    const show = () => {
      if (dl) return;
      const sec = Math.round((performance.now() - t0) / 1000);
      $('st').textContent = 'Working' + step + '…' + (pg && pg[1] ? ' ' + Math.round(100 * pg[0] / pg[1]) + '%' : '') + (pg && pg[2] >= 1048576 ? ' · ' + mb(pg[2]) + ' written' : '') + ' · ' + sec + ' s';
    };
    const tick = setInterval(show, 1000);
    try {
      const input = {}; for (const f of files) input[f.name] = f;
      const list = jobs();
      for (let i = 0; i < list.length; i++) {
        const [prog, args, label] = list[i];
        $('bar').hidden = false; $('bar').firstChild.style.width = Math.round(100 * i / list.length) + '%';
        pg = null; step = list.length > 1 ? ' ' + (i + 1) + '/' + list.length : ''; show();
        const r = await InkTools.run(prog, args, { files: input,
          onProgress: (g, t) => { dl = g < t; $('st').textContent = 'Downloading ' + prog + ' (once) ' + Math.round(100 * g / t) + '%'; },
          onRun: (d, t, o) => { pg = [d, t, o || 0]; show(); if (t) $('bar').firstChild.style.width = Math.round(100 * (i + d / t) / list.length) + '%'; } });
        const text = (r.stdout + r.stderr).trim();
        if (label || op === 'cmd' || r.code) { $('log').hidden = false; $('log').textContent += (label ? label + ': ' : '$ ' + prog + ' ' + args.map((a) => a.replace(/^(-p|--(?:user-|owner-)?password=).+/, '$1***')).join(' ') + '\n') + (text || (r.code ? '' : 'ok')) + (r.code ? ' [error ' + r.code + ']' : '') + '\n'; }
        if (r.code && !(op === 'info' && r.code === 3)) bad++; // qpdf --check: 3 = warnings only
        for (const [n, b] of Object.entries(r.files)) if (!(n in input)) { result(n, b); made++; }
      }
      $('bar').firstChild.style.width = '100%';
      $('st').textContent = (bad ? 'Finished with errors' : 'Done') + (made ? ' · ' + made + ' file' + (made > 1 ? 's' : '') : '') + ' · ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s';
      $('st').classList.add(bad ? 'bad' : 'ok');
    } catch (e) {
      $('st').textContent = String(e && e.message || e); $('st').classList.add('bad');
    } finally { clearInterval(tick); $('go').disabled = !files.length && op !== 'cmd'; setTimeout(() => { $('bar').hidden = true; }, 600); }
  }

  // ---------- events ----------
  buildCenter(); side();
  $('q').addEventListener('input', side);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const a = $('side-list').querySelector('.xt-item'); if (a) location.hash = a.getAttribute('href'); } });
  mq.addEventListener ? mq.addEventListener('change', route) : mq.addListener(route);
  for (const s of document.querySelectorAll('.xt-seg')) s.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; for (const x of s.children) x.classList.toggle('on', x === b); });
  $('pick').onclick = (e) => { e.stopPropagation(); $('fi').click(); };
  $('drop').addEventListener('click', (e) => { if (!files.length && !e.target.closest('button')) $('fi').click(); });
  $('fi').onchange = () => { add($('fi').files); $('fi').value = ''; };
  const dz = $('drop');
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('on'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('on'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('on'); add(e.dataTransfer.files); });
  $('clear').onclick = () => { files = []; show(); $('res').hidden = true; };
  $('go').onclick = run;
  window.addEventListener('hashchange', route);
  // ?op=merge|check|extract|... (Hub tiles and launcher) opens a tool; files handed over by the Hub arrive as "inkos:file"
  const q = new URLSearchParams(location.search).get('op');
  if (q && (BY[q] || SAME[q]) && !location.hash) history.replaceState(null, '', location.pathname + '#' + (BY[q] ? q : SAME[q]));
  route();
  window.addEventListener('inkos:file', (e) => { const f = e.detail && (e.detail.file || e.detail); if (f instanceof Blob) add([f]); });
  if (!window.InkTools) { $('st').textContent = 'InkTools did not load (InkShell/inktools). Check the connection and reload.'; $('res').hidden = false; $('st').classList.add('bad'); }
})();
