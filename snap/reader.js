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
      const create = Tesseract.createWorker(Snap.languages[source].ocr, 1, {
        workerPath: new URL('worker.min.js',base).href, corePath:base.href,
        langPath:new URL('lang/', base).href, workerBlobURL:false,
        logger: msg => { if (!signal.aborted) onProgress(msg.status === 'recognizing text' ? msg.progress : undefined); },
        errorHandler: err => rejectWorker(new Error(String(err)))
      }).then(created => {
        if (signal.aborted) { created.terminate(); signal.throwIfAborted(); }
        return created;
      });
      worker = await Promise.race([create, failure]);
      const result = await Promise.race([worker.recognize(canvas,{rotateAuto:true}),failure]);
      return result.data.text.trim();
    } finally {
      signal.removeEventListener('abort', abort);
      if (worker) await worker.terminate();
      canvas.width = canvas.height = 1;
    }
  };
})();
