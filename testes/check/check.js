/* Hub check (item HUB-CHECK): runs the heavy jobs of the Hub apps on the device and prints a result to copy.
   Each step is saved in localStorage before it starts, so a tab that the system closes (out of memory) shows, when
   opened again, the step where it stopped. Steps use the apps' own workers: apps/gravador/som-worker.js (sound in
   pieces for the transcription), apps/video/cortar/cortar-worker.js (video export) and InkShell's inktools.js. */
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const CHAVE = 'inkdoshub-check';
  const R = [];
  let corrida = null;

  const salvar = (o) => { try { localStorage.setItem(CHAVE, JSON.stringify(o)); } catch (_) {} };
  const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (_) { return null; } };
  const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
  const seg = (ms) => (ms / 1000).toFixed(1) + ' s';

  function linha(nome) {
    const li = document.createElement('li');
    li.className = 'run';
    li.innerHTML = '<span class="s">…</span><span class="n"></span><span class="v"></span>';
    li.querySelector('.n').textContent = nome;
    $('passos').appendChild(li);
    return li;
  }
  async function passo(nome, fn) {
    corrida.passo = nome; salvar(corrida);
    const li = linha(nome), t0 = performance.now();
    try {
      const info = await fn();
      const ms = performance.now() - t0;
      li.className = 'ok'; li.querySelector('.s').textContent = '✓';
      li.querySelector('.v').textContent = seg(ms) + (info ? ' · ' + info : '');
      R.push('OK   ' + nome + ': ' + seg(ms) + (info ? ' · ' + info : ''));
    } catch (e) {
      const pula = e && e.pular;
      li.className = pula ? 'run' : 'fail'; li.querySelector('.s').textContent = pula ? '–' : '✗';
      const msg = String((e && e.message) || e).slice(0, 200);
      li.querySelector('.v').textContent = msg;
      R.push((pula ? 'SKIP ' : 'FAIL ') + nome + ': ' + msg);
    }
  }
  function chamar(url, msg, fim) { // one request to a module worker; ends it afterwards
    return new Promise((ok, erro) => {
      const w = new Worker(url, { type: 'module' }), t0 = performance.now();
      let fase = 'loading the worker';
      const onde = () => ' (phase: ' + fase + ', after ' + seg(performance.now() - t0) + ')';
      w.onmessage = (e) => {
        if (e.data && e.data.tipo === 'fase') { fase = e.data.fase; return; }
        if (e.data && e.data.tipo === 'progresso') fase = 'working';
        if (fim(e.data)) { w.terminate(); e.data.erro ? erro(new Error(e.data.erro + onde())) : e.data.tipo === 'erro' ? erro(new Error(e.data.texto + onde())) : ok(e.data); } };
      w.onerror = (e) => { w.terminate(); erro(new Error((e.message || ('worker stopped with no message' + (e.filename ? ' at ' + e.filename.split('/').pop() + ':' + e.lineno : ''))) + onde())); };
      w.postMessage(msg);
    });
  }
  const pular = (o, nome) => { if (!o) throw Object.assign(new Error('skipped: no ' + nome + ' (an earlier step failed)'), { pular: true }); };
  // a failed export is tried once more after 2 s: the result says how many needed it and the first error text
  const repetidos = [];
  async function deNovo(fn) {
    try { return await fn(); } catch (e) {
      repetidos.push(String(e.message || e).slice(0, 100));
      await new Promise((ok) => setTimeout(ok, 2000));
      return fn();
    }
  }
  const nota = (antes) => repetidos.length > antes ? (repetidos.length - antes) + ' retried (' + repetidos[antes] + ')' : '';
  const gerar = (args, out) => chamar('gerar-worker.js?v=2', { args, out }, () => true).then((r) => {
    if (r.ret !== 0 || !r.blob.size) throw new Error('ffmpeg ' + r.ret);
    return r.blob;
  });

  async function rodar() {
    $('ir').disabled = true; $('copiar').disabled = true; $('passos').innerHTML = ''; $('saida').value = ''; $('caiu').hidden = true;
    R.length = 0;
    corrida = { inicio: Date.now(), passo: '', fim: false }; salvar(corrida);
    const nav = navigator, est = nav.storage && nav.storage.estimate ? await nav.storage.estimate().catch(() => ({})) : {};
    R.push('HUB-CHECK v5 · ' + new Date().toISOString().slice(0, 16));
    R.push('device: ' + nav.userAgent);
    R.push('cores ' + (nav.hardwareConcurrency || '?') + ' · isolated ' + self.crossOriginIsolated + ' · storage free ' + (est.quota ? mb(est.quota - (est.usage || 0)) : '?'));
    let foto, fotoJpg, som, video;

    await passo('Photo: make a 12 MP JPEG', async () => {
      const c = document.createElement('canvas'); c.width = 4000; c.height = 3000;
      const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 4000, 3000);
      gr.addColorStop(0, '#1971c2'); gr.addColorStop(0.5, '#f08c00'); gr.addColorStop(1, '#2f9e44');
      g.fillStyle = gr; g.fillRect(0, 0, 4000, 3000);
      for (let i = 0; i < 4000; i++) { g.fillStyle = 'hsl(' + (i * 37 % 360) + ',70%,50%)'; g.fillRect((i * 997) % 4000, (i * 613) % 3000, 40, 40); }
      fotoJpg = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
      c.width = c.height = 1;
      foto = new File([fotoJpg], 'foto.jpg', { type: 'image/jpeg' });
      return mb(foto.size);
    });
    await passo('Photos: save an edited copy (full 12 MP, colors changed)', async () => {
      const img = await createImageBitmap(foto);
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0); img.close && img.close();
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
      for (let i = 0; i < p.length; i += 4) { p[i] = Math.min(255, p[i] * 1.1); p[i + 2] = p[i + 2] * 0.9; }
      g.putImageData(d, 0, 0);
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
      c.width = c.height = 1;
      return mb(b.size);
    });
    // iPhone runs (v2-v4): ffmpeg workers died with no message. Is it opening ffmpeg many times in a row?
    await passo('ffmpeg: open 6 times in a row (new worker each time)', async () => {
      for (let i = 1; i <= 6; i++) {
        try { await chamar('gerar-worker.js?v=2', { args: ['-hide_banner', '-version'], out: '' }, () => true); }
        catch (e) { throw new Error('opening ' + i + ' of 6: ' + e.message); }
      }
      return '6 of 6';
    });
    await passo('ffmpeg: 6 small jobs in one worker (opened once)', async () => {
      const w = new Worker('gerar-worker.js?v=2', { type: 'module' });
      try {
        for (let i = 1; i <= 6; i++) {
          const r = await new Promise((ok, erro) => {
            w.onmessage = (e) => { if (e.data.tipo !== 'fase') e.data.erro ? erro(new Error(e.data.erro)) : ok(e.data); };
            w.onerror = (e) => erro(new Error(e.message || 'worker stopped with no message'));
            w.postMessage({ args: ['-hide_banner', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30', '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-y', '/s.mp4'], out: '/s.mp4' });
          }).catch((e) => { throw new Error('job ' + i + ' of 6: ' + e.message); });
          if (r.ret) throw new Error('job ' + i + ': ffmpeg ' + r.ret);
        }
      } finally { w.terminate(); }
      return '6 of 6';
    });
    await passo('Make 20 min of sound (AAC, ffmpeg on this device)', async () => {
      som = new File([await gerar(['-hide_banner', '-f', 'lavfi', '-i', 'sine=f=440:d=1200', '-c:a', 'aac', '-b:a', '48k', '-y', '/a.m4a'], '/a.m4a')], 'som.m4a', { type: 'audio/mp4' });
      return mb(som.size);
    });
    await passo('Transcription: read the sound in 10-min pieces (16 kHz)', async () => {
      pular(som, 'sound');
      const w = new Worker('../../apps/gravador/som-worker.js?v=1', { type: 'module' });
      let total = 0, n = 0;
      try {
        for (;;) {
          const pcm = await new Promise((ok, erro) => { w.onmessage = (e) => e.data.erro ? erro(new Error(e.data.erro)) : ok(e.data.pcm); w.postMessage({ arquivo: som, ini: n * 600, dur: 600 }); });
          if (!pcm.length) break;
          total += pcm.length; n++;
        }
      } finally { w.terminate(); }
      const s = total / 16000;
      if (Math.abs(s - 1200) > 2) throw new Error('read ' + s.toFixed(1) + ' s of 1200');
      return n + ' pieces, ' + s.toFixed(1) + ' s of sound';
    });
    await passo('Make a 10 s 1080p video (H.264, ffmpeg on this device)', async () => {
      video = new File([await gerar(['-hide_banner', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=f=300', '-t', '10',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-y', '/v.mp4'], '/v.mp4')], 'video.mp4', { type: 'video/mp4' });
      return mb(video.size);
    });
    await passo('Edit video: export 10 s to 720p (single-thread, reads the file in place)', async () => {
      pular(video, 'video');
      const a = repetidos.length, r = await deNovo(() => chamar('../../apps/video/cortar/cortar-worker.js?v=7', { arquivo: video, ini: 0, fim: 10, som: true, soSom: false, altura: 720 }, (d) => d.tipo !== 'progresso'));
      return [mb(r.blob.size), nota(a)].filter(Boolean).join(' · ');
    });
    // HUB-CHECK v5: same export with all cores, still reading the file in place (multithread build, test only)
    let umNucleo = 0;
    await passo('Edit video, 1 core again (to compare): export 10 s to 720p', async () => {
      pular(video, 'video');
      const t0 = performance.now();
      await deNovo(() => chamar('../../apps/video/cortar/cortar-worker.js?v=7', { arquivo: video, ini: 0, fim: 10, som: true, soSom: false, altura: 720 }, (d) => d.tipo !== 'progresso'));
      umNucleo = performance.now() - t0;
    });
    for (const th of [2, 4]) {
      if (th > (nav.hardwareConcurrency || 1)) continue;
      await passo('Edit video, ' + th + ' cores (multithread, file read in place): export 10 s to 720p', async () => {
      pular(video, 'video');
        const t0 = performance.now();
        const r = await chamar('mt-worker.js?v=2', { arquivo: video, t: 10, altura: 720, threads: th }, () => true);
        if (r.ret !== 0 || !r.blob.size) throw new Error('ffmpeg ' + r.ret);
        return mb(r.blob.size) + (umNucleo ? ' · ' + (umNucleo / (performance.now() - t0)).toFixed(2) + 'x vs 1 core' : '');
      });
    }
    await passo('Video: extract the sound', async () => {
      pular(video, 'video');
      const a = repetidos.length, r = await deNovo(() => chamar('../../apps/video/cortar/cortar-worker.js?v=7', { arquivo: video, ini: 0, fim: 10, som: true, soSom: true, altura: 0 }, (d) => d.tipo !== 'progresso'));
      return [mb(r.blob.size), nota(a)].filter(Boolean).join(' · ');
    });
    const IT = window.InkTools;
    await passo('InkTools: ImageMagick, photo to 50% + to PDF', async () => {
      if (!IT) throw new Error('inktools.js did not load');
      const r = await IT.run('magick', ['foto.jpg', '-resize', '50%', 'meia.jpg'], { files: { 'foto.jpg': foto } });
      if (r.code) throw new Error(r.stderr.slice(0, 120));
      const p = await IT.run('magick', ['meia.jpg', 'foto.pdf'], { files: { 'meia.jpg': r.files['meia.jpg'] } });
      if (p.code) throw new Error(p.stderr.slice(0, 120));
      window.__pdf = p.files['foto.pdf'];
      return mb(r.files['meia.jpg'].size) + ' jpg, ' + mb(window.__pdf.size) + ' pdf';
    });
    await passo('InkTools: qpdf, merge the PDF 3 times', async () => {
      if (!IT || !window.__pdf) throw new Error('no PDF from the step before');
      const r = await IT.run('qpdf', ['--empty', '--pages', 'a.pdf', 'b.pdf', 'c.pdf', '--', 'm.pdf'], { files: { 'a.pdf': window.__pdf, 'b.pdf': window.__pdf, 'c.pdf': window.__pdf } });
      if (r.code) throw new Error(r.stderr.slice(0, 120));
      return mb(r.files['m.pdf'].size);
    });
    await passo('InkTools: 7-Zip, zip the photo, sound and video', async () => {
      pular(video, 'video'); pular(som, 'sound');
      if (!IT) throw new Error('inktools.js did not load');
      const r = await IT.run('7zz', ['a', '-tzip', 't.zip', 'foto.jpg', 'som.m4a', 'video.mp4'], { files: { 'foto.jpg': foto, 'som.m4a': som, 'video.mp4': video } });
      if (r.code) throw new Error(r.stderr.slice(0, 120));
      return mb(r.files['t.zip'].size);
    });
    // CORES: the same jobs one at a time, then several at the same time. Each job has its own single-thread worker
    // that reads the file in place and is ended right after (memory back), like the terminal does with its programs.
    const cortar = () => deNovo(() => chamar('../../apps/video/cortar/cortar-worker.js?v=7', { arquivo: video, ini: 0, fim: 5, som: true, soSom: false, altura: 720 }, (d) => d.tipo !== 'progresso'));
    async function lote(juntos, jobs) { // runs the jobs, at most `juntos` at the same time
      let i = 0;
      const fila = async () => { while (i < jobs.length) { const j = jobs[i++]; await j(); } };
      await Promise.all(Array.from({ length: juntos }, fila));
    }
    const nucleos = Math.max(1, Math.min(4, nav.hardwareConcurrency || 1)), tempos = {};
    for (const n of [1, 2, 4]) {
      if (n > 1 && n > nucleos) continue;
      await passo('Cores: 4 video exports (5 s to 720p), ' + n + ' at a time', async () => {
        pular(video, 'video');
        const t0 = performance.now(), a = repetidos.length;
        await lote(n, [cortar, cortar, cortar, cortar]);
        tempos[n] = performance.now() - t0;
        return [n > 1 && tempos[1] ? (tempos[1] / tempos[n]).toFixed(2) + 'x vs 1 at a time' : '', nota(a)].filter(Boolean).join(' · ');
      });
    }
    const mix = [cortar,
      () => chamar('../../apps/gravador/som-worker.js?v=1', { arquivo: som, ini: 0, dur: 600 }, () => true),
      () => IT ? IT.run('7zz', ['a', '-tzip', 't.zip', 'video.mp4', 'som.m4a'], { files: { 'video.mp4': video, 'som.m4a': som } }) : Promise.reject(new Error('no InkTools'))];
    let soma = 0;
    await passo('Mixed jobs one at a time (export + sound piece + zip)', async () => { pular(video, 'video'); pular(som, 'sound'); const t0 = performance.now(), a = repetidos.length; await lote(1, mix); soma = performance.now() - t0; return nota(a); });
    if (nucleos > 1) await passo('Mixed jobs at the same time, one core each', async () => {
      pular(video, 'video'); pular(som, 'sound');
      const t0 = performance.now(), a = repetidos.length; await lote(3, mix);
      return [soma ? (soma / (performance.now() - t0)).toFixed(2) + 'x vs one at a time' : '', nota(a)].filter(Boolean).join(' · ');
    });
    if (IT && IT.clear) IT.clear();

    const total = (Date.now() - corrida.inicio) / 1000;
    if (repetidos.length) R.push('exports retried: ' + repetidos.length + ' · errors: ' + [...new Set(repetidos)].join(' | '));
    R.push('RESULT ' + (R.some((l) => l.startsWith('FAIL')) ? 'FAIL' : 'OK') + ' · ' + total.toFixed(0) + ' s in all (time: smaller is better)');
    corrida.fim = true; salvar(corrida);
    $('saida').value = R.join('\n');
    $('ir').disabled = false; $('copiar').disabled = false;
  }

  $('ir').onclick = () => { rodar(); };
  $('copiar').onclick = () => {
    const txt = $('saida').value;
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).catch(() => { $('saida').select(); document.execCommand && document.execCommand('copy'); });
    $('copiar').textContent = 'Copied';
    setTimeout(() => { $('copiar').textContent = 'Copy result'; }, 1500);
  };
  // the tab was closed in the middle of a run (out of memory or killed): say where
  const ant = ler();
  if (ant && !ant.fim && ant.passo) {
    $('caiu').hidden = false;
    $('caiu').textContent = 'The last run stopped at: "' + ant.passo + '" (the tab was closed, probably out of memory).';
    $('saida').value = 'HUB-CHECK v5 · TAB CLOSED during: ' + ant.passo + ' · ' + navigator.userAgent;
    $('copiar').disabled = false;
  }
})();
