(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const langs = Snap.languages, samples = Snap.letters;
  let lang;
  try { lang = localStorage.getItem('snap-language'); } catch {}
  const firstRun = !Object.hasOwn(langs, lang);
  if (firstRun) {
    const preferred = navigator.languages || [navigator.language];
    lang = preferred.map(code => {
      if (/^zh/i.test(code)) return /Hant|TW|HK|MO/i.test(code) ? 'zh-Hant' : 'zh-Hans';
      if (/^(tl|fil)\b/i.test(code)) return 'fil';
      return code.split('-')[0];
    }).find(code => Object.hasOwn(langs,code)) || 'en';
  }
  let chosen = !firstRun, closingGuard = false;
  let onlineTranslation = false, screen, returnTo = 'home', source = 'en', original = '', translated = '', sample = '',
      blob, photoURL = '', stream, job, note = '', part = 0, pasted = [], speaking = false, voiceRun = 0, recording;
  const flags = {fil:'ph',es:'mx','zh-Hans':'cn','zh-Hant':'tw',ru:'ru',hy:'am',vi:'vn',ko:'kr',en:'us'};
  const paths = {
    camera:'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    photo:'M3 4h18v16H3z M4 17l5-5 4 4 3-3 5 5 M16 9h.01',
    arrow:'m9 5 7 7-7 7',back:'m15 5-7 7 7 7',book:'M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2z M12 6v15',
    lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3', bill:'M12 2C10 6 5 10 5 15a7 7 0 0 0 14 0c0-5-5-9-7-13z',
    parking:'M7 21V3h6a5 5 0 0 1 0 10H7',clinic:'M8 3h8v5h5v8h-5v5H8v-5H3V8h5z',letter:'M2 5h20v15H2z m1 1 9 7 9-7',
    play:'m7 3 14 9-14 9z',stop:'M5 5h14v14H5z',external:'M13 3h8v8 M21 3 11 13 M9 5H4v15h15v-6',
    globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2q-10 10 0 20 10-10 0-20'
  };
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const w = key => Snap.words[lang][key];
  const target = key => w(key).replace('{lang}',langs[lang].name);
  const icon = key => '<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>';
  const btn = (id, label, cls='outline', glyph='') => '<button id="'+id+'" type="button" class="'+cls+'">'+(glyph?icon(glyph):'')+esc(label)+'</button>';
  const title = (key,hint) => '<h1 tabindex="-1">'+esc(w(key))+'</h1>'+(hint?'<p class="lead">'+esc(w(hint))+'</p>':'');
  const art = () => '<div class="art-column"><figure class="postcard"><img src="assets/coast.svg" alt=""></figure><p class="postmark">Daly City</p><p class="invitation">'+esc(w('invitation'))+'</p></div>';
  const stamp = key => '<span class="stamp-icon '+key+'">'+icon(key)+'</span>';
  const nav = () => '<div class="nav">'+btn('back',w('back'),'back','back')+(sample?'<span class="context">'+esc(w('oneSample'))+'</span>':'')+'</div>';
  const privacy = () => '<p class="privacy">'+icon('lock')+esc(w('privacy'))+'</p>';
  const inner = html => '<section class="inner screen">'+nav()+html+'</section>';
  const langOptions = () => Object.entries(langs).map(([id,l])=>'<option value="'+id+'" '+(source===id?'selected':'')+'>'+esc(l.name)+'</option>').join('');
  const sourceSelect = () => '<label class="source-select">'+esc(w('source'))+'<select id="source">'+langOptions()+'</select></label>';
  const notice = () => note?'<p class="callout" role="status">'+esc(w(note))+'</p>':'';
  const sampleText = (id,language) => samples[id][language].slice(0,3).join('\n\n');
  const isSample = () => sample && original.trim()===sampleText(sample,'en') && source==='en';
  function stopVoice() {
    voiceRun++; speaking = false;
    if(recording){recording.pause();recording=null;}
    window.speechSynthesis?.cancel();
  }
  function stopCamera() { stream?.getTracks().forEach(track=>track.stop()); stream = null; }
  function clearLetter() {
    if (photoURL) URL.revokeObjectURL(photoURL);
    blob = null; photoURL = ''; original = translated = sample = note = ''; source = 'en'; part = 0; pasted=[];
  }
  function chunks(text, max=1500) {
    const result = [];
    let rest = Array.from(text);
    while (rest.length > max) {
      let cut = max;
      while (cut > max/2 && !/\s/.test(rest[cut-1])) cut--;
      if (cut <= max/2) cut = max;
      result.push(rest.splice(0,cut).join(''));
    }
    result.push(rest.join(''));
    return result;
  }
  function externalLinks() {
    const pieces = chunks(original), piece = pieces[part];
    const partLabel = w('part').replace('{n}',part+1).replace('{total}',pieces.length);
    const navigation = pieces.length>1?'<div class="parts">'+btn('prev',w('prev'))+'<strong>'+partLabel+'</strong>'+btn('next',w('next'))+'</div><details><summary>'+esc(w('original'))+' · '+partLabel+'</summary><p class="letter-body" lang="'+source+'">'+esc(piece)+'</p></details>':'';
    function link(label,url) {
      return '<a class="link-row" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(w(label))+icon('external')+'</a>';
    }
    function chat(key) {
      const task = key==='mean'?'Explain what this letter means in simple words.':'List the actions requested in this letter, with the exact dates and amounts it gives.';
      return link(key,'https://chatgpt.com/?'+new URLSearchParams({model:'auto',q:task+' Answer in '+langs[lang].english+'. Use only information in the letter. '+(pieces.length>1?partLabel+'. ':'')+'Letter:\n\n'+piece}));
    }
    const google = link('external','https://translate.google.com/?'+new URLSearchParams({sl:langs[source].google,tl:langs[lang].google,text:piece,op:'translate'}));
    return navigation + (!translated?'<div class="help-box"><p>'+esc(w('externalHint'))+'</p>'+google+
      '<details class="paste-box"><summary>'+esc(w('pasteTitle'))+'</summary><p>'+esc(w('pasteHint'))+'</p><textarea id="paste" aria-label="'+esc(w('resultText'))+'">'+esc(pasted[part]||'')+'</textarea>'+btn('use',w('useText'))+'</details></div>':'')+
      '<section class="help-box"><h2>'+esc(w('help'))+'</h2><p>'+esc(w('aiNote'))+'</p>'+chat('mean')+chat('action')+'</section>';
  }
  function show(next) {
    if (screen==='camera' && next!=='camera') stopCamera();
    if (job) { job.abort(); job = null; }
    stopVoice(); screen = next;
    const nested = next!=='home' && (next!=='languages' || chosen);
    if(nested && !history.state?.snapStep) history.pushState({snapStep:true},'');
    if(!nested && history.state?.snapStep){closingGuard=true; history.back();}
    document.documentElement.lang=lang;
    $('brand').textContent=w('brand'); document.title=w('brand');
    const switcher=$('language-button');
    switcher.hidden=next==='languages'||next==='busy';
    switcher.innerHTML=icon('globe')+esc(langs[lang].name);
    switcher.setAttribute('aria-label', w('language')+' · '+langs[lang].name);
    let html;
    if (next==='languages') {
      html='<section class="hero-layout screen">'+art()+'<div>'+(chosen?btn('close',w('back'),'back','back'):'')+title('chooseLang','remember')+'<div class="lang-grid">'+Object.keys(flags).map(id=>'<button class="lang-choice" lang="'+id+'" data-lang="'+id+'"><img class="flag" alt="" src="assets/flags/'+flags[id]+'.svg">'+esc(langs[id].name)+'<span class="end">'+icon('arrow')+'</span></button>').join('')+'</div></div></section>';
    } else if (next==='home') {
      html='<section class="hero-layout screen">'+art()+'<div>'+title('home','homeHint')+'<div class="actions">'+btn('camera',w('take'),'primary','camera')+btn('upload',w('upload'),'outline','photo')+'</div><button id="practice" class="practice-tile">'+stamp('book')+'<span><strong>'+esc(w('practice'))+'</strong><small>'+esc(w('practiceHint'))+'</small></span><span class="end">'+icon('arrow')+'</span></button><details class="paper-language"><summary>'+esc(w('source'))+' · '+esc(langs[source].name)+'</summary>'+sourceSelect()+'</details>'+privacy()+'</div></section>';
    } else if (next==='samples') {
      html=inner(title('samples','fiction')+'<div class="sample-list">'+Object.keys(samples).map(id=>'<button class="sample-card" data-sample="'+id+'">'+stamp(id)+'<span><strong>'+esc(w(id))+'</strong><small class="sample-sender">'+esc(samples[id][lang][0])+'</small></span><span class="end">'+icon('arrow')+'</span></button>').join('')+'</div>');
    } else if (next==='camera') {
      html=inner(title('viewfinder')+'<div class="viewfinder"><video autoplay muted playsinline></video><div class="frame"></div></div><p id="cam-state" class="lead" role="status">'+esc(w('openingCamera'))+'</p><div class="actions">'+btn('shutter',w('take'),'primary','camera')+btn('native',w('nativeCamera'))+btn('upload',w('upload'))+'</div>'+privacy());
    } else if (next==='review') {
      html=inner(title('review','editHint')+notice()+'<div class="sheet"><label for="original" class="sheet-head">'+icon('letter')+esc(w('original'))+' · '+esc(langs[source].name)+'</label><textarea id="original" lang="'+source+'">'+esc(original)+'</textarea>'+(!sample?sourceSelect():'')+(photoURL?'<details><summary>'+esc(w('showPhoto'))+'</summary><img class="original-image" alt="'+esc(w('original'))+'" src="'+photoURL+'"></details>':'')+'</div><div class="actions">'+btn('translate',target('translate'),'primary','book')+(blob?btn('retry',w('tryAgain'))+btn('upload',w('newPhoto')):'')+'</div>');
    } else if (next==='result') {
      html=inner(title('result')+'<article class="sheet"><div class="sheet-head">'+icon('letter')+esc(translated?langs[lang].name:w('originalOnly'))+'</div>'+(translated?'<div class="reader-actions">'+btn('play',w('play'),'outline','play')+'</div><p id="voice-note" class="voice-note" role="status" hidden></p>':'')+'<p class="letter-body" lang="'+(translated?lang:source)+'">'+(isSample() ? '<strong class="sender">'+esc(samples[sample][lang][0])+'</strong>'+esc(samples[sample][lang].slice(1,3).join('\n\n')) : esc(translated||original))+'</p>'+(translated && onlineTranslation && !isSample()?'<p class="voice-note">'+esc(w('translateNote'))+'</p>':'')+(translated && source!==lang?'<details class="compare"><summary>'+esc(w('original'))+' · '+esc(langs[source].name)+'</summary><p class="letter-body" lang="'+source+'">'+esc(original)+'</p></details>':'')+'</article>'+(isSample()?'<div class="plain-box"><h2>'+esc(w('plain'))+'</h2><p>'+esc(samples[sample][lang][3])+'</p></div>':'')+externalLinks()+'<div class="small-actions">'+btn('another',w('another'),'text-button','letter')+'</div>');
    }
    if (html) $('app').innerHTML=html;
    const heading=$('app').querySelector('h1'); heading?.focus({preventScroll:true}); window.scrollTo(0,0);
    if ($('translate')) {
      $('translate').disabled=!original.trim();
      fitEditor();
    }
    if ($('prev')) { $('prev').disabled=part===0; $('next').disabled=part===chunks(original).length-1; }
    if ($('use')) $('use').disabled=!$('paste').value.trim();
  }
  function fitEditor(){
      const box=$('original'); if(!box) return; box.style.height='1px';
      box.style.height=Math.min(Math.max(box.scrollHeight+5,155),innerHeight*.55)+'px';
  }
  function busy(key,hint) {
    show('busy');
    const preview=key==='reading' && photoURL
      ? '<div class="scan-preview" aria-hidden="true"><div class="scan-paper"><img alt="" src="'+photoURL+'"><i></i></div></div>'
      : stamp('letter');
    $('app').innerHTML='<section class="busy screen">'+preview+title(key,hint)+'<progress id="progress" max="1" aria-label="'+esc(w(key))+'"></progress>'+btn('cancel',w('back'),'back','back')+'</section>';
    $('app').querySelector('h1').focus(); job=new AbortController(); return job.signal;
  }
  function back() {
    note='';
    if(screen==='languages') show(returnTo);
    else if(screen==='result') show('review');
    else if(screen==='review' && sample) {clearLetter(); show('samples');}
    else if(screen==='busy' && (blob||original)) show('review');
    else {clearLetter(); show('home');}
  }
  async function camera() {
    show('camera');
    const video=$('app').querySelector('video'); $('shutter').disabled=true;
    try {
      const feed=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2400},height:{ideal:3200}}});
      if (!video.isConnected) {feed.getTracks().forEach(t=>t.stop()); return;}
      stream=feed; video.srcObject=feed; await video.play();
      if(video.isConnected) { $('shutter').disabled=false; $('cam-state').hidden=true; $('native').hidden=true; }
    } catch {
      if(video.isConnected) {stopCamera(); video.parentElement.hidden=true; $('shutter').hidden=true; $('cam-state').textContent=w('noCamera'); $('native').className='primary';}
    }
  }
  async function readPhoto(file) {
    if(!file) return;
    if(blob!==file) {
      const savedSource=source; clearLetter(); source=savedSource;
      blob=file; photoURL=URL.createObjectURL(file);
    }
    const signal=busy('reading','firstLoad');
    let timer;
    function resetTimeout() {
      clearTimeout(timer);
      timer=setTimeout(()=>{if(!signal.aborted){note='ocrError';show('review');}},120000);
    }
    resetTimeout();
    signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    try {
      const result=await Snap.read(blob,source,p=>{
        resetTimeout();
        if($('progress') && typeof p==='number') $('progress').value=p;
      },signal);
      if(signal.aborted) return;
      original=result; note=result?'':'unreadable';
    } catch { if(signal.aborted) return; note='ocrError'; }
    show('review');
  }
  async function googleTranslate(text,from,to,signal) {
    const url='https://translate.googleapis.com/translate_a/single?'+new URLSearchParams({client:'gtx',sl:from,tl:to,dt:'t'});
    const stop=new AbortController(), timer=setTimeout(()=>stop.abort(),20000);
    signal.addEventListener('abort',()=>stop.abort(),{once:true});
    let res;
    try { res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:'q='+encodeURIComponent(text),signal:stop.signal}); }
    finally { clearTimeout(timer); }
    if(!res.ok) throw new Error('translate '+res.status);
    const data=await res.json();
    return (data[0]||[]).map(part=>part[0]||'').join('');
  }
  async function translate() {
    original=$('original').value.trim(); if(!original) return;
    translated=''; part=0; pasted=[];
    if(isSample() || source===lang) {
      translated=isSample()?sampleText(sample,lang):original; show('result'); return;
    }
    const signal=busy('translating');
    let translator;
    onlineTranslation=false;
    // Use Chrome's own translator only when its language pack is already on the device; a download can stall for minutes.
    // Otherwise (and on phones, which have no built-in translator) use Google Translate online.
    const within=(promise,ms)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error('timeout')),ms))]);
    if(window.Translator) try {
      const opts={sourceLanguage:langs[source].api,targetLanguage:langs[lang].api};
      if(await within(Translator.availability(opts),3000)==='available' && !signal.aborted) {
        translator=await within(Translator.create({...opts,signal}),5000);
        const output=[];
        for(const section of chunks(original)) output.push(await within(translator.translate(section,{signal}),15000));
        if(!signal.aborted) translated=output.join('\n');
      }
    } catch { /* Fall through to the online translation. */ }
    finally {translator?.destroy();}
    if(!translated && !signal.aborted && navigator.onLine!==false) try {
      const output=[];
      for(const section of chunks(original)) output.push(await googleTranslate(section,langs[source].google,langs[lang].google,signal));
      if(!signal.aborted && output.join('').trim()) {translated=output.join('\n'); onlineTranslation=true;}
    } catch { /* The result screen still offers Google Translate and the paste box. */ }
    if(!signal.aborted) show('result');
  }
  function readAloud(useRecording=true) {
    const synth=window.speechSynthesis, desired=langs[lang].voice;
    const voices=synth?.getVoices()||[];
    const voiceTag=v=>v.lang.replaceAll('_','-');
    const voice=voices.find(v=>voiceTag(v).toLowerCase()===desired.toLowerCase())||voices.find(v=>{
      if(lang.startsWith('zh')) return (lang==='zh-Hant'?/^zh[-_](TW|HK|Hant)/i:/^zh[-_](CN|SG|Hans)/i).test(voiceTag(v));
      return (lang==='fil'?/^(fil|tl)\b/i:new RegExp('^'+lang+'\\b','i')).test(voiceTag(v));
    });
    const control=$('play'), message=$('voice-note');
    function label(){control.innerHTML=icon(speaking?'stop':'play')+esc(w(speaking?'stop':'play'));}
    if(speaking){stopVoice();label();return;}
    if(useRecording && lang==='fil' && isSample()){
      const audio=new Audio('assets/audio/fil-'+sample+'.mp3');
      const run=++voiceRun; recording=audio; speaking=true; message.hidden=true;label();
      audio.onended=audio.onpause=()=>{
        if(run===voiceRun){recording=null;speaking=false;label();}
      };
      audio.onerror=()=>{if(run===voiceRun){voiceRun++;recording=null;speaking=false;label();readAloud(false);}};
      audio.play().catch(()=>audio.onerror());
      return;
    }
    if(!voice){message.textContent=target('noVoice');message.hidden=false;return;}
    message.hidden=true; speaking=true; label();
    const run=++voiceRun, lines=chunks(translated,175);
    function say(index) {
      if(run!==voiceRun) return;
      if(index===lines.length){speaking=false;label();return;}
      const utterance=new SpeechSynthesisUtterance(lines[index]); utterance.voice=voice; utterance.lang=voiceTag(voice); utterance.rate=.92;
      utterance.onend=()=>say(index+1);
      utterance.onerror=()=>{if(run!==voiceRun)return; speaking=false;label();message.textContent=w('voiceError');message.hidden=false;};
      synth.speak(utterance);
    }
    say(0);
  }
  $('language-button').onclick=()=>{returnTo=screen==='camera'?'home':screen;show('languages');};
  $('app').addEventListener('input',({target:t})=>{
    if(t.id==='original'){original=t.value; $('translate').disabled=!original.trim();}
    if(t.id==='paste'){pasted[part]=t.value; $('use').disabled=!t.value.trim();}
  });
  $('app').addEventListener('change',({target:t})=>{if(t.id==='source'){source=t.value;if(blob) readPhoto(blob);else if(screen==='home')show('home');}});
  $('app').addEventListener('click',async event=>{
    const el=event.target.closest('button,a'); if(!el)return;
    if(el.matches('a')&&!navigator.onLine){event.preventDefault();alert(w('offline'));return;}
    if(el.dataset.lang) {
      const changed=lang!==el.dataset.lang; lang=el.dataset.lang; chosen=true; try{localStorage.setItem('snap-language',lang);}catch{}
      if(changed && returnTo==='result'){
        pasted=[];part=0;
        translated=isSample()?sampleText(sample,lang):source===lang?original:'';
        show(translated?'result':'review');
      }else show(returnTo);
      return;
    }
    if(el.dataset.sample){clearLetter();sample=el.dataset.sample;original=sampleText(sample,'en');show('review');return;}
    switch(el.id) {
      case 'close':show(returnTo);break;
      case 'practice': show('samples');break;
      case 'back': case 'cancel': back();break;
      case 'camera': camera();break;
      case 'native': $('camera-file').click();break;
      case 'upload': $('library').click();break;
      case 'shutter': {
        const video=$('app').querySelector('video'),canvas=document.createElement('canvas');
        canvas.width=video.videoWidth;canvas.height=video.videoHeight;
        if(!canvas.width)return;
        canvas.getContext('2d').drawImage(video,0,0); canvas.toBlob(file=>{if(video.isConnected) readPhoto(file);},'image/jpeg',.94);break;
      }
      case 'retry':readPhoto(blob);break;
      case 'translate':translate();break;
      case 'prev':part--;show('result');break;
      case 'next':part++;show('result');break;
      case 'use': {
        pasted[part]=$('paste').value.trim();
        const missing=chunks(original).findIndex((_,i)=>!pasted[i]?.trim());
        if(missing<0) translated=pasted.map(text=>text.trim()).join('\n\n');
        else part=missing;
        show('result');break;
      }
      case 'play':readAloud();break;
      case 'another':clearLetter();show('home');break;
    }
  });
  for(const id of ['camera-file','library']) $(id).onchange=e=>{const file=e.target.files[0];e.target.value='';readPhoto(file);};
  window.addEventListener('popstate',()=>{if(closingGuard){closingGuard=false;return;}back();});
  window.addEventListener('resize',fitEditor);
  window.addEventListener('pagehide',()=>{stopCamera();stopVoice();job?.abort();});
  window.speechSynthesis?.getVoices();
  show(firstRun?'languages':'home');
  if('serviceWorker' in navigator && location.protocol!=='file:') navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
})();
