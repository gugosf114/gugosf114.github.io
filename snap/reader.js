/* OCR runs in a local worker. Only the language data is retained. */
(() => {
  let library;
  function loadLibrary() {
    if (window.Tesseract) return Promise.resolve();
    if (!library) library = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'ocr/tesseract.min.js';
      script.onload = resolve;
      script.onerror = () => { library = null; reject(new Error('OCR loader')); };
      document.head.append(script);
    });
    return library;
  }

  // Deskew small camera tilts by finding the angle that aligns ink into text rows.
  function straighten(canvas) {
    const preview = document.createElement('canvas');
    const scale = Math.min(1, 650 / Math.max(canvas.width, canvas.height));
    preview.width = Math.max(1, Math.round(scale * canvas.width));
    preview.height = Math.max(1, Math.round(scale * canvas.height));
    const ctx = preview.getContext('2d', {willReadFrequently:true});
    ctx.drawImage(canvas, 0, 0, preview.width, preview.height);
    const pixels = ctx.getImageData(0, 0, preview.width, preview.height).data;
    const xs = [], ys = [];
    for (let y = 2; y < preview.height-2; y += 2) {
      for (let x = 2; x < preview.width-2; x += 2) {
        if (pixels[(y*preview.width+x)*4] < 128) { xs.push(x); ys.push(y); }
      }
    }
    if(xs.length < 55 || xs.length > preview.width*preview.height*.12) return canvas;
    function score(degrees) {
      const slope = Math.tan(degrees * Math.PI / 180);
      const padding = Math.ceil(preview.width*.15);
      const rows = new Uint32Array(preview.height+padding*2+2);
      for(let i=0; i<xs.length; i++) rows[Math.round(ys[i]-xs[i]*slope)+padding]++;
      let sum=0;
      for(const n of rows) sum+=n*n;
      return sum;
    }
    const baseline=score(0);
    let best=baseline, angle=0;
    for(let tilt=-7; tilt<=7; tilt+=.5){
      const value=score(tilt);
      if(value>best){best=value; angle=tilt;}
    }
    if(!angle || best<baseline*1.12) return canvas;
    const rad=-angle*Math.PI/180;
    const rotated=document.createElement('canvas');
    rotated.width=Math.ceil(canvas.width*Math.cos(rad)+canvas.height*Math.abs(Math.sin(rad)));
    rotated.height=Math.ceil(canvas.height*Math.cos(rad)+canvas.width*Math.abs(Math.sin(rad)));
    const out=rotated.getContext('2d');
    out.fillStyle='white'; out.fillRect(0,0,rotated.width,rotated.height);
    out.translate(rotated.width/2,rotated.height/2); out.rotate(rad);
    out.drawImage(canvas,-canvas.width/2,-canvas.height/2);
    return rotated;
  }

  // Even out shadows and uneven light: compare each pixel with its neighborhood, then drop lone specks.
  function binarize(data, w, h) {
    const r = Math.max(8, Math.round(Math.max(w, h) / 60)), W = w + 1;
    const sums = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += data[(y*w+x)*4]; sums[(y+1)*W+x+1] = sums[y*W+x+1] + row; }
    }
    const ink = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y-r), y1 = Math.min(h, y+r+1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x-r), x1 = Math.min(w, x+r+1);
        const mean = (sums[y1*W+x1] - sums[y0*W+x1] - sums[y1*W+x0] + sums[y0*W+x0]) / ((y1-y0)*(x1-x0));
        ink[y*w+x] = data[(y*w+x)*4] < mean*.86 - 4 ? 1 : 0;
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y*w+x;
      let dark = ink[i];
      if (dark && x > 0 && y > 0 && x < w-1 && y < h-1) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && ink[i+dy*w+dx]) n++;
        if (n < 2) dark = 0;
      }
      data[i*4] = data[i*4+1] = data[i*4+2] = dark ? 0 : 255;
    }
  }

  // Keep the words the reader is sure of; drop stamp edges, margin numbers and specks.
  function cleanText(blocks) {
    const paragraphs = [];
    for (const block of blocks || []) for (const paragraph of block.paragraphs || []) {
      const lines = [];
      for (const line of paragraph.lines || []) {
        const words = (line.words || []).filter(word => {
          const text = word.text.trim(), marks = (text.match(/[\p{L}\p{N}]/gu) || []).length;
          if (!marks) return false;
          if (word.confidence >= 60) return true;
          return word.confidence >= 35 && marks >= 2 && marks / text.length >= .6;
        });
        let text = words.map(word => word.text).join(' ').replace(/[|‖¦]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
        text = text.replace(/^(\d{1,2}|[_\-~.]+)\s+(?=\S)/, '');
        if ((text.match(/\p{L}/gu) || []).length >= 3) lines.push(text);
      }
      if (lines.length) paragraphs.push(lines.join('\n'));
    }
    return paragraphs.join('\n\n');
  }

  async function prepare(blob) {
    const url = URL.createObjectURL(blob);
    let img;
    try {
      if (typeof createImageBitmap === 'function') {
        try { img = await createImageBitmap(blob); } catch { /* Try the browser image decoder. */ }
      }
      if (!img) {
        img = new Image();
        img.src = url;
        await img.decode();
      }
      const scale = Math.min(1.6, 2600 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = pixels.data, hist = new Uint32Array(256);
      for (let i = 0; i < data.length; i += 4) {
        const gray = Math.round(.299 * data[i] + .587 * data[i+1] + .114 * data[i+2]);
        data[i] = gray;
        hist[gray]++;
      }
      const count = data.length / 4;
      let low = 0, high = 255, total = 0;
      while (low < 254 && (total += hist[low]) < count * .015) low++;
      total = 0;
      while (high > low && (total += hist[high]) < count * .015) high--;
      const span = Math.max(32, high - low);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = data[i+1] = data[i+2] = (data[i] - low) * 255 / span;
      }
      binarize(data, canvas.width, canvas.height);
      ctx.putImageData(pixels, 0, 0);
      return straighten(canvas);
    } finally { img?.close?.(); URL.revokeObjectURL(url); }
  }

  Snap.read = async (blob, source, onProgress, signal) => {
    const canvas = await prepare(blob);
    await loadLibrary();
    signal.throwIfAborted();
    const base = new URL('ocr/', document.baseURI);
    let worker, rejectWorker;
    const failure = new Promise((_, reject) => { rejectWorker = reject; });
    const abort = () => { rejectWorker(new DOMException('Cancelled','AbortError')); };
    signal.addEventListener('abort', abort, {once:true});
    try {
      const code = Snap.languages[source].ocr;
      // Most letters here are in English, so English is always read too.
      const create = Tesseract.createWorker(code === 'eng' ? 'eng' : code + '+eng', 1, {
        workerPath: new URL('worker.min.js',base).href, corePath:base.href,
        langPath:new URL('lang/', base).href, workerBlobURL:false,
        logger: msg => { if (!signal.aborted) onProgress(msg.status === 'recognizing text' ? msg.progress : undefined); },
        errorHandler: err => rejectWorker(new Error(String(err)))
      }).then(created => {
        if (signal.aborted) { created.terminate(); signal.throwIfAborted(); }
        return created;
      });
      worker = await Promise.race([create, failure]);
      await worker.setParameters({user_defined_dpi:'300'});
      const result = await Promise.race([worker.recognize(canvas,{rotateAuto:true},{text:true,blocks:true}),failure]);
      return cleanText(result.data.blocks) || result.data.text.trim();
    } finally {
      signal.removeEventListener('abort', abort);
      if (worker) await worker.terminate();
      canvas.width = canvas.height = 1;
    }
  };
})();
