// ...existing code...

/**
 * ==============================================================================
 * RASH CORE SYSTEMS - LOCAL COGNITIVE ARCHITECTURE
 * MODULE: Main Application Logic (app.js)
 * VERSION: 4.0.0 (Local workspace interface)
 * ==============================================================================
 */

// ==============================================================================
// 0. CINEMATIC BOOT LOADER & INITIALIZATION
// Replace this one value with the published Chrome Web Store listing URL.
const CHROME_EXTENSION_STORE_URL = 'https://chromewebstore.google.com/detail/rash-ambient-capture/REPLACE_WITH_PUBLISHED_EXTENSION_ID';
// ==============================================================================
window.addEventListener('load', () => {
  setTimeout(() => {
    const loader = document.getElementById('startup-loader');
    if (loader) {
      loader.classList.add('fade-out');
      setTimeout(() => {
        loader.remove();
      }, 1000);
    }
  }, 1200);
});

// ==============================================================================
// 1. DYNAMIC SEMANTIC CANVAS (Intelligent Flocking & Spatial Tethers)
// ==============================================================================
const canvas = document.getElementById('neural-canvas');
const ctx = canvas.getContext('2d', { alpha: false });

let particles = [];
let mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let targetMouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let hoveredCardRect = null;

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

window.addEventListener('resize', resizeCanvas, { passive: true });
resizeCanvas();

class Particle {
  constructor(x, y, explosive = false) {
    this.x = x || Math.random() * canvas.width;
    this.y = y || Math.random() * canvas.height;
    this.baseRadius = Math.random() * 1.5 + 0.8;

    if (explosive) {
      this.vx = (Math.random() - 0.5) * 8;
      this.vy = (Math.random() - 0.5) * 8;
      this.radius = Math.random() * 2.2 + 1.5;
      this.life = 70;
    } else {
      this.vx = (Math.random() - 0.5) * 1.0;
      this.vy = (Math.random() - 0.5) * 1.0;
      this.radius = this.baseRadius;
      this.life = Infinity;
    }
  }

  update() {
    this.x += this.vx;
    this.y += this.vy;

    if (this.x < 0 || this.x > canvas.width) {
      this.vx *= -1;
    }
    if (this.y < 0 || this.y > canvas.height) {
      this.vy *= -1;
    }

    if (this.life !== Infinity) {
      this.life--;
      this.radius = Math.max(0.1, this.radius * 0.95);
    }
  }

  draw() {
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${this.life === Infinity ? 0.35 : this.life / 70})`;
    ctx.fill();
  }
}

// Initialize ambient particle field
for (let i = 0; i < 75; i++) {
  particles.push(new Particle());
}

window.addEventListener('click', (e) => {
  if (!e.target.closest('.memory-node') && !e.target.closest('.magnetic-btn')) {
    for (let i = 0; i < 12; i++) {
      particles.push(new Particle(e.clientX, e.clientY, true));
    }
  }
});

function animateParticles() {
  mouse.x += (targetMouse.x - mouse.x) * 0.08;
  mouse.y += (targetMouse.y - mouse.y) * 0.08;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = particles.length - 1; i >= 0; i--) {
    particles[i].update();
    particles[i].draw();

    if (particles[i].life <= 0) {
      particles.splice(i, 1);
      continue;
    }

    // Standard Inter-Particle Neural Net
    for (let j = i + 1; j < particles.length; j++) {
      const dx = particles[i].x - particles[j].x;
      const dy = particles[i].y - particles[j].y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 130) {
        ctx.beginPath();
        ctx.moveTo(particles[i].x, particles[i].y);
        ctx.lineTo(particles[j].x, particles[j].y);
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.12 * (1 - dist / 130)})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Dynamic Semantic Tethers
    if (hoveredCardRect) {
      const cx = hoveredCardRect.left + hoveredCardRect.width / 2;
      const cy = hoveredCardRect.top + hoveredCardRect.height / 2;
      const cdx = particles[i].x - cx;
      const cdy = particles[i].y - cy;
      const cdist = Math.sqrt(cdx * cdx + cdy * cdy);

      if (cdist < 400) {
        particles[i].vx -= cdx * 0.00002;
        particles[i].vy -= cdy * 0.00002;

        ctx.beginPath();
        ctx.moveTo(particles[i].x, particles[i].y);
        ctx.lineTo(cx, cy);
        ctx.strokeStyle = `rgba(6, 182, 212, ${0.25 * (1 - cdist / 400)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    } else {
      const mdx = particles[i].x - mouse.x;
      const mdy = particles[i].y - mouse.y;
      const mdist = Math.sqrt(mdx * mdx + mdy * mdy);

      if (mdist < 200) {
        ctx.beginPath();
        ctx.moveTo(particles[i].x, particles[i].y);
        ctx.lineTo(mouse.x, mouse.y);
        ctx.strokeStyle = `rgba(99, 102, 241, ${0.3 * (1 - mdist / 200)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }

  requestAnimationFrame(animateParticles);
}

animateParticles();

// Global Hover Detection for Semantic Tethers
document.addEventListener(
  'mousemove',
  (e) => {
    const card = e.target.closest('.memory-node');
    if (card && !card.classList.contains('morph-hidden')) {
      hoveredCardRect = card.getBoundingClientRect();
    } else {
      hoveredCardRect = null;
    }
  },
  { passive: true }
);

// ==============================================================================
// 2. PARALLAX, HERO TRACKING & X-RAY HUD
// ==============================================================================
const parallaxLayer = document.getElementById('parallax-shards');
const heroStage = document.getElementById('hero-3d-stage');
const heroCard = document.getElementById('hero-3d-card');
let isTicking = false;

window.addEventListener(
  'mousemove',
  (e) => {
    targetMouse.x = e.clientX;
    targetMouse.y = e.clientY;

    if (!isTicking) {
      requestAnimationFrame(() => {
        if (parallaxLayer) {
          const px = (targetMouse.x / window.innerWidth - 0.5) * 40;
          const py = (targetMouse.y / window.innerHeight - 0.5) * 40;
          parallaxLayer.style.transform = `rotateX(${-py}deg) rotateY(${px}deg)`;
        }

        if (heroStage && heroCard && e.target.closest('#hero-3d-stage')) {
          const rect = heroStage.getBoundingClientRect();
          const rotX =
            (((targetMouse.y - rect.top) - rect.height / 2) / (rect.height / 2)) * -15 + 12;
          const rotY =
            (((targetMouse.x - rect.left) - rect.width / 2) / (rect.width / 2)) * 15;
          heroCard.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) scale3d(1.02, 1.02, 1.02)`;
        }

        isTicking = false;
      });

      isTicking = true;
    }
  },
  { passive: true }
);

if (heroStage && heroCard) {
  heroStage.addEventListener('mouseleave', () => {
    heroCard.style.transform = 'rotateX(12deg) rotateY(0deg) scale3d(1, 1, 1)';
  });
}

document.querySelectorAll('.magnetic-btn').forEach((btn) => {
  let rafId = null;

  btn.addEventListener(
    'mousemove',
    (e) => {
      const mx = e.clientX;
      const my = e.clientY;
      if (rafId) cancelAnimationFrame(rafId);

      rafId = requestAnimationFrame(() => {
        const rect = btn.getBoundingClientRect();
        const x = (mx - rect.left - rect.width / 2) * 0.3;
        const y = (my - rect.top - rect.height / 2) * 0.3;
        btn.style.transform = `translate(${x}px, ${y}px) scale(1.04)`;
      });
    },
    { passive: true }
  );

  btn.addEventListener('mouseleave', () => {
    if (rafId) cancelAnimationFrame(rafId);
    btn.style.transform = 'translate(0px, 0px) scale(1)';
  });
});

const observerOptions = { root: null, rootMargin: '0px', threshold: 0.1 };
const observer = new IntersectionObserver((entries, obs) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      obs.unobserve(entry.target);
    }
  });
}, observerOptions);

document.querySelectorAll('.scroll-reveal').forEach((el) => observer.observe(el));

document.querySelectorAll('.faq-question').forEach((btn) => {
  btn.addEventListener('click', () => {
    const parent = btn.parentElement;
    const isActive = parent.classList.contains('active');
    document.querySelectorAll('.faq-item').forEach((item) => item.classList.remove('active'));
    if (!isActive) parent.classList.add('active');
  });
});

const btnXray = document.getElementById('btn-xray-toggle');
if (btnXray) {
  btnXray.addEventListener('click', () => {
    document.body.classList.toggle('xray-active');
    const hud = document.getElementById('xray-hud');
    if (document.body.classList.contains('xray-active')) {
      hud.classList.remove('hidden');
      btnXray.style.background = 'rgba(6, 182, 212, 0.3)';
    } else {
      hud.classList.add('hidden');
      btnXray.style.background = '';
    }
  });
}

// ==============================================================================
// 3. CONTEXTUAL AI WHISPERS & HERO TYPEWRITER
// ==============================================================================
const inputAsk = document.getElementById('input-ask');
const searchShortcut = document.querySelector('#global-search-zone .key-indicator');
if (searchShortcut) searchShortcut.textContent = /Mac/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

const typeText = 'What was the roll number and batch from my college doc?';
const typeElement = document.getElementById('typewriter-text');
const synthNode = document.getElementById('hero-synthesis');
const ansElement = document.getElementById('hero-answer-text');

let typeIndex = 0;

function typeWriterPrompt() {
  if (typeElement && typeIndex < typeText.length) {
    typeElement.innerHTML += typeText.charAt(typeIndex);
    typeIndex++;
    setTimeout(typeWriterPrompt, 35);
  } else if (synthNode) {
    document.getElementById('prompt-cursor').classList.add('hidden');
    setTimeout(() => {
      synthNode.classList.add('show');
      document.getElementById('answer-cursor').classList.remove('hidden');
      setTimeout(typeWriterAnswer, 400);
    }, 500);
  }
}

const ansHTML =
  'Your college record specifies <strong>Roll Number: 26CS108</strong> and <strong>Lab Batch: B3</strong>, parsed from <code>College/roll.txt</code>.';
let ansIndex = 0;
let textStr = '';
let isTag = false;

function typeWriterAnswer() {
  if (ansElement && ansIndex < ansHTML.length) {
    const char = ansHTML.charAt(ansIndex);

    if (char === '<') {
      isTag = true;
    }

    textStr += char;
    ansIndex++;

    if (isTag) {
      while (ansHTML.charAt(ansIndex - 1) !== '>' && ansIndex < ansHTML.length) {
        textStr += ansHTML.charAt(ansIndex);
        ansIndex++;
      }
      isTag = false;
    }

    ansElement.innerHTML = textStr;
    setTimeout(typeWriterAnswer, 18);
  } else if (document.getElementById('answer-cursor')) {
    document.getElementById('answer-cursor').classList.add('hidden');
  }
}

setTimeout(typeWriterPrompt, 1500);

// ==============================================================================
// 4. RAYCAST-STYLE COMMAND PALETTE
// ==============================================================================
const cmdPaletteBackdrop = document.getElementById('cmd-palette-backdrop');
const cmdPaletteInput = document.getElementById('cmd-palette-input');
const cmdPaletteSkeleton = document.getElementById('cmd-palette-skeleton');
const cmdPaletteResults = document.getElementById('cmd-palette-results');

let paletteSelectedIndex = -1;
let paletteItems = [];
let paletteDebounceTimer = null;

function openCommandPalette() {
  if (cmdPaletteBackdrop) {
    cmdPaletteBackdrop.classList.remove('hidden');
    void cmdPaletteBackdrop.offsetWidth;
    cmdPaletteBackdrop.classList.add('visible');
  }

  if (cmdPaletteInput) {
    cmdPaletteInput.value = '';
    cmdPaletteInput.focus();
  }

  paletteSelectedIndex = -1;
  showPaletteSkeleton();
  setTimeout(() => renderPaletteResults(''), 200);
}

function closeCommandPalette() {
  if (cmdPaletteBackdrop) {
    cmdPaletteBackdrop.classList.remove('visible');
    setTimeout(() => cmdPaletteBackdrop.classList.add('hidden'), 250);
  }
}

function showPaletteSkeleton() {
  if (cmdPaletteSkeleton) cmdPaletteSkeleton.classList.remove('hidden');
  if (cmdPaletteResults) cmdPaletteResults.classList.add('hidden');
}

function renderPaletteResults(query) {
  if (cmdPaletteSkeleton) cmdPaletteSkeleton.classList.add('hidden');
  if (cmdPaletteResults) cmdPaletteResults.classList.remove('hidden');

  paletteSelectedIndex = -1;
  const q = query.toLowerCase().trim();

  const filtered = allRecords
    .filter((r) => {
      if (!q) return true;
      return (
        (r.form_name && r.form_name.toLowerCase().includes(q)) ||
        (r.content && r.content.toLowerCase().includes(q)) ||
        (r.category && r.category.toLowerCase().includes(q)) ||
        (r.tags && r.tags.toLowerCase().includes(q))
      );
    })
    .slice(0, 10);

  if (filtered.length === 0) {
    if (cmdPaletteResults) {
      cmdPaletteResults.innerHTML = `<div class="cmd-palette-empty">No memories match "${escapeHTML(query)}"</div>`;
    }
    paletteItems = [];
    return;
  }

  paletteItems = filtered;
  let html = '<div class="cmd-palette-group-label">Indexed Memories</div>';

  html += filtered
    .map((item, i) => {
      const isLocked = item.is_sensitive && !isVaultUnlocked;
      const icon = isLocked ? '🔒' : getCategoryIcon(item.category);
      const preview = item.content
        ? `${item.content.replace(/\s+/g, ' ').substring(0, 65)}…`
        : '';

      return `
        <div class="cmd-palette-item" data-index="${i}" data-id="${item.id}" style="animation-delay:${i * 30}ms">
          <div class="cmd-palette-item-icon">${icon}</div>
          <div class="cmd-palette-item-body">
            <div class="cmd-palette-item-title">${escapeHTML(item.form_name)}</div>
            <div class="cmd-palette-item-sub">${isLocked ? '🔒 Vault-protected payload' : escapeHTML(preview)}</div>
          </div>
          <div class="cmd-palette-item-badge">${escapeHTML(item.category || 'General')}</div>
        </div>
      `;
    })
    .join('');

  if (cmdPaletteResults) {
    cmdPaletteResults.innerHTML = html;

    cmdPaletteResults.querySelectorAll('.cmd-palette-item').forEach((el) => {
      el.addEventListener('click', () => {
        const id = Number.parseInt(el.dataset.id, 10);
        const target = allRecords.find((r) => r.id === id);

        if (target) {
          closeCommandPalette();
          if (target.is_sensitive && !isVaultUnlocked) {
            tempUnlockedRecord = target;
            tempUnlockedRecord.sourceElement = document.getElementById(`card-${target.id}`) || null;

            openPinDialog();
          } else {
            const sourceCard = document.getElementById(`card-${target.id}`);
            openInspector(target, sourceCard, false);
          }
        }
      });
    });
  }
}

function movePaletteSelection(dir) {
  if (!cmdPaletteResults) return;

  const items = cmdPaletteResults.querySelectorAll('.cmd-palette-item');
  if (!items.length) return;

  if (paletteSelectedIndex >= 0 && items[paletteSelectedIndex]) {
    items[paletteSelectedIndex].classList.remove('selected');
  }

  paletteSelectedIndex = (paletteSelectedIndex + dir + items.length) % items.length;
  const selected = items[paletteSelectedIndex];
  selected.classList.add('selected');
  selected.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function confirmPaletteSelection() {
  if (!cmdPaletteResults) return;

  const items = cmdPaletteResults.querySelectorAll('.cmd-palette-item');
  if (paletteSelectedIndex >= 0 && items[paletteSelectedIndex]) {
    items[paletteSelectedIndex].click();
  }
}

function getCategoryIcon(category) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('code') || cat.includes('dev')) return '⌨️';
  if (cat.includes('note') || cat.includes('doc')) return '📄';
  if (cat.includes('finance') || cat.includes('money')) return '💰';
  if (cat.includes('medical') || cat.includes('health')) return '🩺';
  if (cat.includes('design') || cat.includes('art')) return '🎨';
  return '✦';
}

if (cmdPaletteBackdrop) {
  cmdPaletteBackdrop.addEventListener('click', (e) => {
    if (e.target === cmdPaletteBackdrop) closeCommandPalette();
  });
}

if (cmdPaletteInput) {
  cmdPaletteInput.addEventListener('input', () => {
    showPaletteSkeleton();
    clearTimeout(paletteDebounceTimer);
    paletteDebounceTimer = setTimeout(() => renderPaletteResults(cmdPaletteInput.value), 150);
  });

  cmdPaletteInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      movePaletteSelection(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      movePaletteSelection(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      confirmPaletteSelection();
    } else if (e.key === 'Escape') {
      closeCommandPalette();
    }
  });
}

// ==============================================================================
// 5. GLOBAL DRAG-AND-DROP INGESTION ENGINE
// ==============================================================================
const dropzoneOverlay = document.getElementById('dropzone-overlay');
let dragDepth = 0;

window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;

  if (dragDepth === 1 && dropzoneOverlay) {
    dropzoneOverlay.classList.remove('hidden');
    requestAnimationFrame(() => dropzoneOverlay.classList.add('visible'));
  }
});

window.addEventListener('dragleave', (e) => {
  dragDepth--;

  if (dragDepth <= 0 && dropzoneOverlay) {
    dragDepth = 0;
    dropzoneOverlay.classList.remove('visible');
    setTimeout(() => {
      dropzoneOverlay.classList.add('hidden');
    }, 250);
  }
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});

window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;

  if (dropzoneOverlay) {
    dropzoneOverlay.classList.remove('visible');
    setTimeout(() => {
      dropzoneOverlay.classList.add('hidden');
    }, 250);
  }

  const files = Array.from(e.dataTransfer.files);
  if (!files.length) return;

  const supported = files.filter(
    (f) =>
      f.type === 'text/plain' ||
      f.type === 'application/json' ||
      f.name.endsWith('.md') ||
      f.name.endsWith('.txt') ||
      f.name.endsWith('.pdf') ||
      f.name.endsWith('.json')
  );

  if (!supported.length) {
    showToast('Unsupported file type — drop TXT, MD, JSON or PDF');
    return;
  }

  showToast(`Ingesting ${supported.length} file${supported.length > 1 ? 's' : ''} to local DB…`);

  for (const file of supported) {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    try {
      if (isPdf) {
        const buf = await file.arrayBuffer();
        const res = await fetch('/api/attachments', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name),
            'X-Is-Sensitive': 'false'
          },
          body: buf
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Upload failed');
        }
      } else {
        const text = await readFileAsText(file);
        const payload = {
          form_name: file.name,
          category: 'Dropped File',
          tags: 'drag-drop, auto-indexed',
          content: text.substring(0, 50000),
          is_sensitive: 0
        };

        await fetch('/api/records', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }
    } catch (err) {
      console.error(err);
      showToast(`Failed to parse: ${file.name}`);
    }
  }
  showToast(`✦ Indexed ${supported.length} file${supported.length > 1 ? 's' : ''} completely offline.`);
  if (isAuthenticated) fetchRecords();
});

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

// ==============================================================================
// 6. VOICE RECOGNITION (MIC) & TELEMETRY MODULE
// ==============================================================================
function createLocalSpeechRecognition(transcribe) {
  return class LocalSpeechRecognition {
    static localOnly = true;
    static wav(chunks, rate) {
      const input = new Float32Array(chunks.reduce((n,c)=>n+c.length,0));
      let offset=0;for(const chunk of chunks){input.set(chunk,offset);offset+=chunk.length;}
      const count=Math.floor(input.length*16000/rate), buffer=new ArrayBuffer(44+count*2), view=new DataView(buffer);
      const text=(at,value)=>[...value].forEach((c,i)=>view.setUint8(at+i,c.charCodeAt(0)));
      text(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');
      view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);
      view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,count*2,true);
      for(let i=0;i<count;i++){
        const from=Math.floor(i*rate/16000),to=Math.max(from+1,Math.floor((i+1)*rate/16000));
        let value=0;for(let j=from;j<to&&j<input.length;j++)value+=input[j];
        value=Math.max(-1,Math.min(1,value/(to-from)));view.setInt16(44+i*2,value<0?value*32768:value*32767,true);
      }
      return buffer;
    }
    async start() {
      if(this.active)return;
      this.controller?.abort();
      this.active=true;const turn=this.turn=(this.turn||0)+1;this.chunks=[];
      try {
        const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true},video:false});
        if(!this.active||turn!==this.turn){stream.getTracks().forEach(t=>t.stop());return;}
        this.stream=stream;this.context=new (window.AudioContext||window.webkitAudioContext)();
        this.source=this.context.createMediaStreamSource(stream);this.processor=this.context.createScriptProcessor(4096,1,1);
        const silent=this.context.createGain();silent.gain.value=0;this.silent=silent;
        this.processor.onaudioprocess=event=>{if(this.active)this.chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));};
        this.source.connect(this.processor);this.processor.connect(silent);silent.connect(this.context.destination);
        await this.context.resume();this.onstart?.();this.timer=setTimeout(()=>this.stop(),45000);
      }catch(error){this.onerror?.({error:'Local microphone unavailable: '+error.message});this.abort();}
    }
    release() {
      clearTimeout(this.timer);this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;
      this.source?.disconnect();this.processor?.disconnect();this.silent?.disconnect();this.context?.close().catch(()=>{});
    }
    async stop() {
      if(!this.active)return;
      this.active=false;const turn=this.turn,rate=this.context?.sampleRate||16000;
      this.release();this.onstop?.();this.processing=true;this.controller=new AbortController();
      try {
        if(!this.chunks.length)throw Error('No speech was recorded.');
        const wav=this.constructor.wav(this.chunks,rate);this.chunks=[];
        const transcript=await transcribe(wav,this.controller.signal);
        if(turn===this.turn)this.onresult?.({resultIndex:0,results:[[{transcript}]]});
      }catch(error){if(turn===this.turn&&error.name!=='AbortError')this.onerror?.({error:error.message});}
      finally{if(turn===this.turn){this.processing=false;this.onend?.();}}
    }
    abort(){this.turn=(this.turn||0)+1;this.active=false;this.processing=false;this.chunks=[];this.controller?.abort();this.release();this.onend?.();}
  };
}
const SpeechRecognition = createLocalSpeechRecognition(async (wav, signal) => {
  const response=await fetch('/api/file-text',{method:'POST',headers:{'Content-Type':'audio/wav','x-file-name':'speech.wav'},body:wav,signal});
  const data=await response.json();if(!response.ok)throw Error(data.error||'Local transcription failed.');return data.text;
});
let recognition = null;
let isListening = false;
const btnMic = document.getElementById('btn-mic');

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = true;

  recognition.onstart = () => {
    isListening = true;
    if (btnMic) btnMic.classList.add('listening');
    if (inputAsk) inputAsk.placeholder = 'Listening locally (Whisper). Click again to transcribe…';
  };
  recognition.onstop=()=>{isListening=false;btnMic?.classList.remove('listening');if(inputAsk)inputAsk.placeholder='Transcribing locally…';};

  recognition.onresult = (event) => {
    let transcript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    if (inputAsk) inputAsk.value = transcript;
  };

  recognition.onerror = (event) => {
    showToast('Voice interface error: ' + event.error);
    stopListening();
  };

  recognition.onend = () => stopListening();
} else if (btnMic) {
  btnMic.style.display = 'none';
}

function stopListening() {
  isListening = false;
  if (btnMic) btnMic.classList.remove('listening');
  if (inputAsk && !inputAsk.value) inputAsk.placeholder = 'Ask RaSh anything...';
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)recognition?.abort();});

if (btnMic) {
  btnMic.addEventListener('click', async () => {
    if (!recognition) return;
    if (isListening) recognition.stop();
    else {
      if (inputAsk) inputAsk.value = '';
      if (!(await readPrivacySettings()).voiceEnabled) { showToast('Voice is off. Enable it in Privacy settings first.'); return; }
      recognition.start();
    }
  });
}

// ==============================================================================
// 7. MAXIMUM INTELLIGENCE PROCEDURAL ROLE SIMULATOR
// ==============================================================================
const roleInput = document.getElementById('role-input');
const btnSimulate = document.getElementById('btn-simulate-role');
const roleTerminal = document.getElementById('role-terminal');
const roleCotSteps = document.getElementById('role-cot-steps');
const roleFinalOutput = document.getElementById('role-final-output');
const roleOutputText = document.getElementById('role-output-text');

if (btnSimulate) {
  btnSimulate.addEventListener('click', () => {
    const roleRaw = roleInput.value.trim();
    if (!roleRaw) return;

    if (roleTerminal) roleTerminal.classList.remove('hidden');
    if (roleCotSteps) roleCotSteps.innerHTML = '';
    if (roleFinalOutput) roleFinalOutput.classList.add('hidden');
    if (roleOutputText) roleOutputText.innerHTML = '';

    btnSimulate.disabled = true;

    const role = roleRaw.toLowerCase();
    let domain = 'proprietary workflows and critical assets';
    let painPoint = 'keeping captured text on your laptop by default';
    let action = 'instantly cross-reference insights and generate high-level strategy';

    if (role.match(/ca|chartered|account|tax|audit|finance|bank|wealth/)) {
      domain = 'tax returns, audit workpapers, and fiscal models';
      painPoint = 'keeping captured text on this laptop by default';
      action = 'cross-reference multi-year fiscal statements to identify compliance discrepancies';
    } else if (role.match(/doctor|physician|surgeon|clinic|nurse|medical/)) {
      domain = 'diagnostic histories and patient consultation notes';
      painPoint = 'searching saved text locally; no compliance certification is claimed';
      action = 'reconstruct complex patient symptom timelines securely';
    } else if (role.match(/dev|engineer|program|coder|tech|software/)) {
      domain = 'terminal outputs, stack traces, and architecture RFCs';
      painPoint = 'keeping captured code and debug context local by default';
      action = 'recall exact commands and debug tracebacks with semantic accuracy';
    } else if (role.match(/law|attorney|legal|advocate/)) {
      domain = 'case-law precedents and confidential client affidavits';
      painPoint = 'searching your saved references locally';
      action = 'pull exact clauses and precedent citations instantly';
    } else if (role.match(/founder|ceo|exec|manage|director/)) {
      domain = 'strategic KPIs, 1:1 notes, and board meeting transcripts';
      painPoint = 'without losing context across dozens of fragmented SaaS dashboards';
      action = 'synthesize operational blockers and pull metrics dynamically';
    }

    const capRole = roleRaw
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');

    const cotSteps = [
      `> Parsing structural constraints for: ${capRole}...`,
      '> Selecting an example local workflow...',
      '> Generating isolated memory routing strategy...'
    ];

    let stepIdx = 0;

    function streamCot() {
      if (stepIdx < cotSteps.length) {
        const p = document.createElement('div');
        p.className = 'cot-step-item';
        p.textContent = cotSteps[stepIdx];

        if (roleCotSteps) roleCotSteps.appendChild(p);
        stepIdx++;
        setTimeout(streamCot, 500);
      } else {
        setTimeout(() => {
          if (roleFinalOutput) roleFinalOutput.classList.remove('hidden');

          const finalAnswer = `As a ${capRole}, RaSh operates as your private memory assistant. By indexing your ${domain} on your local SSD by default, you can ${action} — ${painPoint}.`;

          let charIdx = 0;

          function typeFinal() {
            if (charIdx < finalAnswer.length) {
              if (roleOutputText) {
                roleOutputText.textContent += finalAnswer.charAt(charIdx);
              }
              charIdx++;
              setTimeout(typeFinal, 18);
            } else {
              btnSimulate.disabled = false;
            }
          }

          typeFinal();
        }, 600);
      }
    }

    streamCot();
  });
}

// ==============================================================================
// 8. APP STATE, AUTH, & SECURE VAULT LOGIC
// ==============================================================================
// UI-only desktop routing. This flag is NOT an authentication or capture permission boundary.
const isDesktopWorkspace = new URLSearchParams(window.location.search).get('desktop') === '1';
let isAuthenticated = isDesktopWorkspace || localStorage.getItem('rash_user_authenticated') === 'true';
let currentUser = localStorage.getItem('rash_user_name') || 'Member';
let allRecords = [];
let activeCategory = 'All';
let isVaultUnlocked = false;
let vaultToken = null; // from POST /api/vault/unlock, sent as x-vault-token while the vault is unlocked
let tempUnlockedRecord = null;
let activeInspectedNode = null;
let isSignUpMode = false;

const viewLanding = document.getElementById('view-landing');
const viewApp = document.getElementById('view-app');
const modalAuth = document.getElementById('modal-auth');
const authEmail = document.getElementById('auth-email');
const userWelcomeLabel = document.getElementById('user-welcome-label');
const cardsGrid = document.getElementById('cards-grid');
const emptyState = document.getElementById('empty-state');
const memoryCounter = document.getElementById('memory-count');
const categoryPillsContainer = document.getElementById('category-pills');
const inputSearch = document.getElementById('input-search');

const pinModal = document.getElementById('pin-modal');
const inputPin = document.getElementById('input-pin');
const pinError = document.getElementById('pin-error');
const inspectorDrawer = document.getElementById('inspector-drawer');
const inspectContent = document.getElementById('inspect-content');

const memoryModal = document.getElementById('memory-modal');
const memoryForm = document.getElementById('memory-form');
const askResponseBox = document.getElementById('ask-response-box');
const askAnswerText = document.getElementById('ask-answer-text');
const toastContainer = document.getElementById('toast-container');

const onboardingCard = document.getElementById('onboarding-card');
const onboardingExtensionStatus = document.getElementById('onboarding-extension-status');
const onboardingConfirmStatus = document.getElementById('onboarding-confirm-status');
const onboardingServerStatus = document.getElementById('onboarding-server-status');
const onboardingServerMessage = document.getElementById('onboarding-server-message');

function setOnboardingStatus(element, text, state) {
  if (!element) return;
  element.textContent = text;
  element.dataset.state = state || '';
}

async function refreshExtensionStatus() {
  const retry = document.getElementById('btn-retry-extension');
  if (retry.disabled) return;
  retry.disabled = true;
  setOnboardingStatus(onboardingConfirmStatus, 'Retrying…', 'checking');
  try {
    const response = await fetch('/api/version?extension=check', {
      cache: 'no-store', signal: AbortSignal.timeout(45000)
    });
    if (!response.ok || (await response.json()).extensionConnected !== true) throw new Error('Unavailable');
    setOnboardingStatus(onboardingConfirmStatus, 'Connected', 'ok');
  } catch {
    setOnboardingStatus(onboardingConfirmStatus, 'Unavailable', 'error');
  } finally {
    retry.disabled = false;
  }
}

async function checkOnboardingServer() {
  setOnboardingStatus(onboardingServerStatus, 'Checking', 'checking');
  if (onboardingServerMessage) onboardingServerMessage.textContent = 'Checking the local server…';
  try {
    const response = await fetch('/api/version', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    setOnboardingStatus(onboardingServerStatus, 'Connected', 'ok');
    if (onboardingServerMessage) onboardingServerMessage.textContent = `Local RaSh server ${data.version || ''} is responding.`.trim();
  } catch (error) {
    setOnboardingStatus(onboardingServerStatus, 'Unavailable', 'error');
    if (onboardingServerMessage) onboardingServerMessage.textContent = 'RaSh could not reach the local server. Start the desktop app, then retry.';
  }
}

function setupOnboarding() {
  if (!onboardingCard) return;
  if (localStorage.getItem('rash_onboarding_dismissed') === 'true') onboardingCard.classList.add('hidden');
  if (!onboardingCard.classList.contains('hidden')) refreshExtensionStatus();
  checkOnboardingServer();
  const install = document.getElementById('btn-install-extension');
  const published = /^https:\/\/chromewebstore\.google\.com\/detail\/(?:[a-z0-9-]+\/)?[a-p]{32}\/?$/.test(CHROME_EXTENSION_STORE_URL);
  install.disabled = !published;
  setOnboardingStatus(onboardingExtensionStatus, published ? 'Store listing available' : 'Store listing pending', published ? 'ok' : 'waiting');
  if (published) install.addEventListener('click', () => window.open(CHROME_EXTENSION_STORE_URL, '_blank', 'noopener,noreferrer'));
  document.getElementById('btn-extension-help')?.addEventListener('click', () => document.getElementById('onboarding-extension-help')?.classList.toggle('hidden'));
  document.getElementById('btn-retry-extension')?.addEventListener('click', refreshExtensionStatus);
  document.getElementById('btn-retry-server')?.addEventListener('click', checkOnboardingServer);
  document.getElementById('btn-dismiss-onboarding')?.addEventListener('click', () => { localStorage.setItem('rash_onboarding_dismissed', 'true'); onboardingCard.classList.add('hidden'); });
  setupLocalAiCheck();
}

let RASH_REQUIRED_MODELS = ['nomic-embed-text'];
let setupPullController = null;
function setupLocalAiCheck() {
  const box = document.getElementById('setup-ollama');
  const status = document.getElementById('setup-ollama-status');
  const models = document.getElementById('setup-ollama-models');
  const install = document.getElementById('setup-ollama-install');
  const retry = document.getElementById('setup-ollama-retry');
  const cancel = document.getElementById('setup-ollama-cancel');
  if (!box || !status || !models) return;
  const render = (text, state) => { status.textContent = text; status.dataset.state = state || ''; };
  async function check() {
    render('Checking Ollama…', 'checking'); models.textContent = '';
    if (install) install.hidden = true;
    try {
      const configResponse = await fetch('/api/version');
      if (configResponse.ok) {
        const config = (await configResponse.json()).localModels;
        if (config) RASH_REQUIRED_MODELS = [...new Set([config.answer, config.embedding, config.fileAnswer].filter(Boolean))];
      }
      const response = await fetch('http://127.0.0.1:11434/api/tags', { cache: 'no-store' });
      if (!response.ok) throw new Error('Ollama is not responding. Install Ollama, start it, then check again.');
      const data = await response.json();
      const ready=new Set();
      const estimates={'llama3.2:3b':2.0,'llama3.1:8b':4.9,'nomic-embed-text':.27,'qwen3:4b':2.5,'qwen3-embedding:0.6b':.64};
      for(const model of RASH_REQUIRED_MODELS){
        const entry=(data.models||[]).find(m=>m.name===model||m.name===model+':latest');let local=false;
        if(entry&&!/cloud/i.test(model))try{
          const r=await fetch('http://127.0.0.1:11434/api/show',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model})});
          const info=await r.json();local=r.ok&&!!info.model_info&&!info.remote_model&&!info.remote_host;
        }catch(_){}
        if(local)ready.add(model);
        const size=entry?.size?entry.size/1e9:estimates[model],row=document.createElement('p');
        row.textContent=model+(size?' · approximately '+size.toFixed(2)+' GB':' · size shown during download')+': '+(local?'ready locally':entry?'needs repair or is not a local model':'missing');
        row.dataset.state=local?'ok':'error';models.appendChild(row);
      }
      const missing = RASH_REQUIRED_MODELS.filter(model => !ready.has(model));
      if (missing.length) { render('Ollama is running, but required models are missing. Approve installation to download them locally.', 'error'); if (install) { install.hidden = false; install.textContent = `Install ${missing.length} local model${missing.length === 1 ? '' : 's'}`; install.onclick = () => pullModels(missing); } }
      else render('Local AI is ready. RaSh can answer locally and search by meaning.', 'ok');
    } catch (error) {
      let installed=false;try{installed=(await (await fetch('/api/system')).json()).ollama?.cliInstalled===true;}catch(_){}
      render(installed?'Ollama is installed but is not responding. Start Ollama, then check again.':error.message||'Ollama is unavailable. Install and start Ollama, then check again.','error');
    }
  }
  async function pullModels(missing) {
    if(setupPullController)return;
    if(missing.some(model=>/cloud/i.test(model))){render('A cloud model cannot be installed for private local answers.','error');return;}
    if (!window.confirm(`Download ${missing.join(' and ')} from Ollama on this computer? RaSh will not send your memories.`)) return;
    setupPullController = new AbortController(); if (cancel) cancel.hidden = false; if (install) install.hidden = true;
    try {
      for (const model of missing) {
        render(`Downloading ${model}…`, 'checking');
        const response = await fetch('http://127.0.0.1:11434/api/pull', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({model, stream:true}), signal: setupPullController.signal });
        if (!response.ok || !response.body) throw new Error(`Ollama could not download ${model}.`);
        const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
        const progress=line=>{let item;try{item=JSON.parse(line);}catch(_){return;}if(item.error)throw Error(item.error);if(item.total&&Number.isFinite(item.completed))render(`Downloading ${model}: ${Math.round(item.completed/item.total*100)}%`,'checking');else if(item.status)render(`Downloading ${model}: ${item.status}`,'checking');};
        for (;;) { const part = await reader.read(); if (part.done) break; buffer += decoder.decode(part.value, {stream:true}); const lines=buffer.split('\n');buffer=lines.pop()||'';for(const line of lines)progress(line); }
        if(buffer.trim())progress(buffer);
      }
      render('Local AI setup completed.', 'ok'); await check();
    } catch (error) { render(error.name === 'AbortError' ? 'Download cancelled.' : (error.message || 'Download failed. Try again.'), 'error'); if (install) install.hidden = false; }
    finally { setupPullController = null; if (cancel) cancel.hidden = true; }
  }
  if (retry) retry.onclick = check;
  if (cancel) cancel.onclick = () => setupPullController?.abort();
  check();
}

setupOnboarding();

// Setup stores navigation and motion preferences only; no records or credentials.
function initializeSetupJourney() {
  const journey = document.getElementById('onboarding-journey');
  if (!journey || !journey.querySelectorAll) return;
  const panels = Array.from(journey.querySelectorAll('[data-setup-step]'));
  let state = { step: 0, complete: false, reducedMotion: false };
  try {
    const saved = JSON.parse(localStorage.getItem('rash_setup_v1') || 'null');
    if (saved && Number.isInteger(saved.step) && saved.step >= 0 && saved.step < panels.length) {
      state = { step: saved.step, complete: saved.complete === true, reducedMotion: saved.reducedMotion === true };
    }
  } catch (_) { /* Corrupt or unavailable storage starts a fresh local setup. */ }
  const get = id => document.getElementById(id);
  function persist() {
    try { localStorage.setItem('rash_setup_v1', JSON.stringify(state)); }
    catch (_) { get('setup-storage-status').textContent = 'Setup works for this session, but this browser could not save your progress.'; }
  }
  function render(focus = false) {
    document.documentElement?.setAttribute('data-rash-motion',state.reducedMotion?'off':'on');
    onboardingCard.classList.toggle('hidden', state.complete);
    journey.classList.toggle('reduce-motion', state.reducedMotion);
    panels.forEach((panel, index) => { panel.hidden = index !== state.step; });
    get('setup-capture-preferences').hidden = state.step !== 4;
    get('setup-progress').textContent = `Step ${state.step + 1} of ${panels.length}`;
    get('setup-back').disabled = state.step === 0;
    get('setup-next').textContent = state.step === panels.length - 1 ? 'Start using RaSh' : 'Continue';
    get('setup-reduced-motion').checked = state.reducedMotion;
    if (focus && !state.complete) panels[state.step].querySelector('h2')?.focus();
  }
  get('setup-next').addEventListener('click', () => { if (state.step === panels.length - 1) state.complete = true; else state.step++; persist(); render(true); });
  get('setup-back').addEventListener('click', () => { state.step = Math.max(0, state.step - 1); persist(); render(true); });
  get('setup-private').addEventListener('click', () => { state.step = 3; persist(); render(true); });
  const skip = () => { state.complete = true; persist(); render(); };
  get('setup-skip').addEventListener('click', skip);
  get('btn-dismiss-onboarding')?.addEventListener('click', skip);
  get('setup-reset').addEventListener('click', () => { state.step = 0; state.complete = false; persist(); render(true); });
  get('setup-reduced-motion').addEventListener('change', event => { state.reducedMotion = event.target.checked; persist(); render(); });
  render();
}
initializeSetupJourney();

async function initializeCapturePreferences() {
  const button = document.getElementById('setup-save-preferences');
  if (!button) return;
  const status = document.getElementById('setup-preferences-status');
  const fields = { captureSites: 'setup-sites', excludedSites: 'setup-excluded-sites', excludedFolders: 'setup-excluded-folders' };
  button.disabled = true;
  try {
    const response = await fetch('/api/digest/settings');
    if (!response.ok) throw Error('Unavailable');
    const settings = await response.json();
    for (const [key, id] of Object.entries(fields)) document.getElementById(id).value = (settings[key] || []).join('\n');
    document.getElementById('setup-autofill').checked = settings.autofillEnabled === true;
    button.disabled = false;
  } catch (_) { status.textContent = 'Could not load preferences. Reload when the local server is connected.'; }
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const settings = { confirmed: true, autofillEnabled: document.getElementById('setup-autofill').checked };
      for (const [key, id] of Object.entries(fields)) settings[key] = document.getElementById(id).value.split('\n').map(value => value.trim()).filter(Boolean);
      const response = await fetch('/api/digest/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
      if (!response.ok) throw Error('Check hostnames and absolute folder paths.');
      status.textContent = 'Preferences saved on this device.';
    } catch (_) { status.textContent = 'Could not save. Check website hostnames, absolute folder paths, and the local server connection.'; }
    finally { button.disabled = false; }
  });
}
initializeCapturePreferences();

function syncView() {
  if (isAuthenticated || isDesktopWorkspace) {
    if (viewLanding) viewLanding.classList.add('hidden');
    if (viewApp) viewApp.classList.remove('hidden');
    if (userWelcomeLabel) {
      const displayName = currentUser.includes('@') ? '' : currentUser.trim();
      userWelcomeLabel.textContent = displayName ? `Welcome back, ${displayName}` : 'Welcome back';
    }
    fetchRecords();
  } else {
    if (viewLanding) viewLanding.classList.remove('hidden');
    if (viewApp) viewApp.classList.add('hidden');
  }
}

function openAuthModal(signup = false) {
  isSignUpMode = signup;

  const titleEl = document.getElementById('auth-modal-title');
  const submitEl = document.getElementById('btn-auth-submit');
  const switchEl = document.getElementById('btn-switch-auth-mode');

  if (titleEl) titleEl.innerText = 'Open local workspace';
  if (submitEl) submitEl.innerText = isSignUpMode ? 'Deploy Workspace →' : 'Enter Workspace →';
  if (switchEl) switchEl.hidden = true;

  if (modalAuth) modalAuth.classList.remove('hidden');
  if (authEmail) authEmail.focus();
}

if (document.getElementById('btn-open-login')) {
  document.getElementById('btn-open-login').addEventListener('click', () => openAuthModal(false));
}
if (document.getElementById('btn-open-signup')) {
  document.getElementById('btn-open-signup').addEventListener('click', () => openAuthModal(true));
}
if (document.getElementById('btn-hero-cta')) {
  document.getElementById('btn-hero-cta').addEventListener('click', () => {
    if (isAuthenticated) {
      syncView();
    } else {
      openAuthModal(false);
    }
  });
}
if (document.getElementById('btn-close-auth')) {
  document.getElementById('btn-close-auth').addEventListener('click', () => {
    if (modalAuth) modalAuth.classList.add('hidden');
  });
}
if (document.getElementById('btn-switch-auth-mode')) {
  document.getElementById('btn-switch-auth-mode').addEventListener('click', () => {
    openAuthModal(!isSignUpMode);
  });
}

if (document.getElementById('form-auth')) {
  document.getElementById('form-auth').addEventListener('submit', (e) => {
    e.preventDefault();
    const user = authEmail ? authEmail.value.trim() : '';
    if (!user) return;

    currentUser = user;
    isAuthenticated = true;
    localStorage.setItem('rash_user_authenticated', 'true');
    localStorage.setItem('rash_user_name', currentUser);

    if (modalAuth) modalAuth.classList.add('hidden');
    syncView();
    showToast(`Local workspace opened for ${currentUser}`);
  });
}

if (document.getElementById('btn-signout')) {
  document.getElementById('btn-signout').addEventListener('click', () => {
    isAuthenticated = isDesktopWorkspace;
    isVaultUnlocked = false;
    releaseVaultToken();
    document.getElementById('autofill-card').open = false;
    document.getElementById('digest-card').open = false;
    document.querySelector('.delivery-settings').open = false;
    resetDigestPanel();
    localStorage.removeItem('rash_user_authenticated');
    showToast('Workspace view closed. This is not a security lock.');
    syncView();
  });
}

let vaultTimeout;

function releaseVaultToken() {
  askHistory = [];
  askContextToken = '';
  revokeVaultToken(vaultToken);
  vaultToken = null;
  loadAutofillProfile();
}

function revokeVaultToken(token) {
  if (token) fetch('/api/vault/lock', {
    method: 'POST', headers: { 'x-vault-token': token }
  }).catch(() => showToast('Could not confirm the Vault lock with the local server.'));
}

function resetVaultTimer() {
  if (!isVaultUnlocked) return;

  clearTimeout(vaultTimeout);

  vaultTimeout = setTimeout(() => {
    isVaultUnlocked = false;
    releaseVaultToken();

    const vaultIcon = document.getElementById('vault-icon');
    const vaultLabel = document.getElementById('vault-label');
    const vaultToggle = document.getElementById('btn-vault-toggle');

    if (vaultIcon) vaultIcon.innerText = '🔒';
    if (vaultLabel) vaultLabel.innerText = 'Secret Vault';
    if (vaultToggle) vaultToggle.classList.remove('unlocked');

    showToast('Vault auto-locked for strict privacy.');
    fetchRecords();
  }, 5 * 60 * 1000);
}

['mousemove', 'keydown', 'scroll', 'click'].forEach((evt) => {
  document.addEventListener(evt, resetVaultTimer, { passive: true });
});

// ==============================================================================
// 9. CORE MEMORY DB: FETCH, RENDER, SEARCH
// ==============================================================================
async function fetchRecords() {
  try {
    const res = await fetch('/api/records', {
      headers: isVaultUnlocked && vaultToken ? { 'x-vault-token': vaultToken } : {}
    });

    if (!res.ok) {
      throw new Error('Network response was not ok');
    }

    allRecords = await res.json();

    if (memoryCounter) {
      memoryCounter.innerText = allRecords.length;
    }

    renderCategories();
    renderCards();

    if (activeInspectedNode && !activeInspectedNode.is_sensitive) {
      const refreshed = allRecords.find((r) => r.id === activeInspectedNode.id);
      if (refreshed) {
        openInspector(refreshed, null, false);
      }
    }
  } catch (err) {
    console.warn('Backend connection failed, using local state.', err);
  }
}

function renderCategories() {
  if (!categoryPillsContainer) return;

  const categories = ['All', ...new Set(allRecords.map((r) => r.category || 'General'))];

  categoryPillsContainer.innerHTML = categories
    .map((cat) => {
      const count =
        cat === 'All'
          ? allRecords.length
          : allRecords.filter((r) => (r.category || 'General') === cat).length;
      const isActive = activeCategory === cat ? 'active' : '';
      const displayLabel = cat === 'All' ? 'All Memories' : cat;

      return `<button class="pill ${isActive}" data-category="${cat}">${displayLabel} (${count})</button>`;
    })
    .join('');

  categoryPillsContainer.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.category;
      renderCategories();
      renderCards();
    });
  });
}

function renderCards() {
  if (!cardsGrid) return;

  const query = inputSearch ? inputSearch.value.trim().toLowerCase() : '';

  const filtered = allRecords.filter((record) => {
    const matchesCategory = activeCategory === 'All' || (record.category || 'General') === activeCategory;
    const matchesSearch =
      !query ||
      (record.form_name && record.form_name.toLowerCase().includes(query)) ||
      (record.content && record.content.toLowerCase().includes(query)) ||
      (record.tags && record.tags.toLowerCase().includes(query));

    return matchesCategory && matchesSearch;
  });

  if (filtered.length === 0) {
    cardsGrid.innerHTML = '';
    if (emptyState) emptyState.classList.remove('hidden');
    return;
  }

  if (emptyState) {
    emptyState.classList.add('hidden');
  }

  cardsGrid.innerHTML = filtered
    .map((item) => {
      const isLocked = item.is_sensitive && !isVaultUnlocked;
      const tagsArray = item.tags ? item.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];

      return `
        <div class="memory-node ${isLocked ? 'is-vault-locked' : ''}" data-id="${item.id}" id="card-${item.id}">
          <div>
            <div class="node-top">
              <div class="node-title">${escapeHTML(item.form_name)}</div>
              <span class="node-badge">${escapeHTML(item.category || 'General')}</span>
            </div>
            <div class="node-preview">
              ${isLocked ? '🔒 HIGHLY CLASSIFIED — PIN required to view this record; not encrypted on disk.' : escapeHTML(item.content)}
            </div>
            ${
              tagsArray.length > 0
                ? `<div class="node-tags">${tagsArray
                    .map((t) => `<span class="tag-pill">#${escapeHTML(t)}</span>`)
                    .join('')}</div>`
                : ''
            }
          </div>
          <div class="node-footer">
            <span>${formatDate(item.last_updated)}</span>
            <div class="node-actions" onclick="event.stopPropagation()">
              ${
                !isLocked
                  ? `<button class="btn-card-action btn-copy-card" data-content="${encodeURIComponent(item.content)}">Copy</button>`
                  : ''
              }
              ${
                !isLocked
                  ? `<button class="btn-card-action btn-edit-card" data-id="${item.id}">Edit</button>`
                  : ''
              }
              <button class="btn-card-action btn-delete-card" data-id="${item.id}">Delete</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  cardsGrid.querySelectorAll('.memory-node').forEach((node) => {
    let cardRaf = null;

    node.addEventListener(
      'mousemove',
      (e) => {
        const mx = e.clientX;
        const my = e.clientY;

        if (cardRaf) {
          cancelAnimationFrame(cardRaf);
        }

        cardRaf = requestAnimationFrame(() => {
          const rect = node.getBoundingClientRect();
          node.style.setProperty('--mouse-x', `${mx - rect.left}px`);
          node.style.setProperty('--mouse-y', `${my - rect.top}px`);
        });
      },
      { passive: true }
    );

    node.addEventListener('click', () => {
      const target = allRecords.find((r) => r.id === Number.parseInt(node.dataset.id, 10));

      if (target) {
        if (target.is_sensitive && !isVaultUnlocked) {
          tempUnlockedRecord = target;
          tempUnlockedRecord.sourceElement = node;

          openPinDialog();
        } else {
          openInspector(target, node, false);
        }
      }
    });
  });

  cardsGrid.querySelectorAll('.btn-copy-card').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      navigator.clipboard.writeText(decodeURIComponent(e.target.dataset.content));
      showToast('Payload Copied');
    });
  });

  cardsGrid.querySelectorAll('.btn-edit-card').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const target = allRecords.find((r) => r.id === Number.parseInt(e.target.dataset.id, 10));
      if (target) {
        openInspector(target, document.getElementById(`card-${target.id}`), false);
        enableEditMode();
      }
    });
  });

  cardsGrid.querySelectorAll('.btn-delete-card').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      if (confirm('Delete this memory definitively?')) {
        try {
          await fetch(`/api/records/${e.target.dataset.id}`, { method: 'DELETE' });
          showToast('Memory purged');
          fetchRecords();
        } catch (err) {
          showToast('Error purging memory');
        }
      }
    });
  });
}

if (inputSearch) {
  inputSearch.addEventListener('input', renderCards);
}

// ==============================================================================
// 10. LUXURIOUS 2-STEP CINEMATIC FLIP MORPHING & CRYPTOGRAPHIC UNVEIL
// ==============================================================================
function ensureBackdrop() {
  let bd = document.getElementById('morph-backdrop');
  if (!bd) {
    bd = document.createElement('div');
    bd.id = 'morph-backdrop';
    bd.className = 'morph-backdrop hidden';
    document.body.appendChild(bd);
  }
  return bd;
}

// THE BILLION DOLLAR 2-STEP ANIMATION
function morphCardToCenterModal(sourceElement, onComplete) {
  if (!sourceElement) return onComplete();

  const rect = sourceElement.getBoundingClientRect();
  const clone = sourceElement.cloneNode(true);

  // Set clone to match exact physical position of the grid card
  clone.style.position = 'fixed';
  clone.style.top = rect.top + 'px';
  clone.style.left = rect.left + 'px';
  clone.style.width = rect.width + 'px';
  clone.style.height = rect.height + 'px';
  clone.style.margin = '0';
  clone.style.zIndex = '99998';
  clone.style.borderRadius = '20px';
  clone.classList.remove('memory-node');

  // .memory-node supplied the border and shadow, and just got stripped off with the class above -
  // set both explicitly so the clone stays lit the instant it appears, then transition them
  // smoothly to the glow state instead of leaving a borderless gap during the flight.
  clone.style.border = '1px solid rgba(99, 102, 241, 0.4)';
  clone.style.boxShadow = '0 12px 40px rgba(0, 0, 0, 0.6), inset 0 1px 1px rgba(255, 255, 255, 0.05)';

  // Step 1: fast, snappy launch off the card into the center - an iOS sheet's initial presentation
  const FLIGHT_MS = 450;
  const EXPAND_MS = 550;
  clone.style.transition = `top ${FLIGHT_MS}ms cubic-bezier(0.16, 1, 0.3, 1), left ${FLIGHT_MS}ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow ${FLIGHT_MS}ms cubic-bezier(0.16, 1, 0.3, 1)`;

  document.body.appendChild(clone);
  sourceElement.style.opacity = '0';
  sourceElement.classList.add('morph-hidden');

  const backdrop = ensureBackdrop();
  backdrop.classList.remove('hidden');

  clone.getBoundingClientRect();

  requestAnimationFrame(() => {
    backdrop.classList.add('visible');
  });

  if (inspectorDrawer) {
    inspectorDrawer.classList.remove('hidden');
    inspectorDrawer.style.opacity = '0';
    inspectorDrawer.style.pointerEvents = 'none';
  }

  const centerLeft = (window.innerWidth - rect.width) / 2;
  const centerTop = (window.innerHeight - rect.height) / 2;

  requestAnimationFrame(() => {
    clone.style.top = centerTop + 'px';
    clone.style.left = centerLeft + 'px';
    clone.style.boxShadow = '0 0 80px rgba(99, 102, 241, 0.5)';
  });

  // Starts the instant the flight transition's own duration elapses, so there's no held-still
  // gap between arriving at center and beginning the expand - one continuous path, not two hops.
  setTimeout(() => {
    // Border is intentionally left out of this transition list - it stays fixed at
    // rgba(99, 102, 241, 0.4) for the whole animation instead of shifting again here.
    clone.style.transition = `top ${EXPAND_MS}ms cubic-bezier(0.32, 0.72, 0, 1), left ${EXPAND_MS}ms cubic-bezier(0.32, 0.72, 0, 1), width ${EXPAND_MS}ms cubic-bezier(0.32, 0.72, 0, 1), height ${EXPAND_MS}ms cubic-bezier(0.32, 0.72, 0, 1), opacity ${EXPAND_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`;

    const targetWidth = 660;
    const targetHeight = Math.min(window.innerHeight * 0.85, 800);
    const finalLeft = (window.innerWidth - targetWidth) / 2;
    const finalTop = (window.innerHeight - targetHeight) / 2;

    clone.style.top = finalTop + 'px';
    clone.style.left = finalLeft + 'px';
    clone.style.width = targetWidth + 'px';
    clone.style.height = targetHeight + 'px';
    clone.style.opacity = '0';

    if (inspectorDrawer) {
      inspectorDrawer.style.top = finalTop + 'px';
      inspectorDrawer.style.left = finalLeft + 'px';
      inspectorDrawer.style.width = targetWidth + 'px';
      inspectorDrawer.style.height = targetHeight + 'px';
      inspectorDrawer.style.transform = 'none';

      inspectorDrawer.style.transition = `all ${EXPAND_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`;
      inspectorDrawer.style.opacity = '1';
      inspectorDrawer.classList.add('visible');
    }
  }, FLIGHT_MS);

  setTimeout(() => {
    clone.remove();
    sourceElement.style.opacity = '1';
    sourceElement.classList.remove('morph-hidden');
    if (inspectorDrawer) inspectorDrawer.style.pointerEvents = 'auto';
    onComplete();
  }, FLIGHT_MS + EXPAND_MS);
}

function runCryptoScramble(element, finalStr) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@#$%&*';
  let iteration = 0;

  element.classList.add('decrypt-anim');

  const scrambler = setInterval(() => {
    element.innerText = finalStr
      .split('')
      .map((letter, index) => {
        if (index < iteration) return letter;
        return chars[Math.floor(Math.random() * chars.length)];
      })
      .join('');

    if (iteration >= finalStr.length) {
      clearInterval(scrambler);
      element.innerText = finalStr;
      element.classList.remove('decrypt-anim');
    }

    iteration += Math.max(1, Math.floor(finalStr.length / 25));
  }, 32);
}

function openInspector(record, sourceElement = null, isLocalUnlock = false) {
  activeInspectedNode = record;
  disableEditMode();

  const inspectTitle = document.getElementById('inspect-title');
  const inspectCat = document.getElementById('inspect-category');
  const inspectMeta = document.getElementById('inspect-meta');
  const inspectSens = document.getElementById('inspect-sensitive');
  const inspectTagsEl = document.getElementById('inspect-tags');

  if (inspectTitle) inspectTitle.innerText = record.form_name;
  if (inspectCat) inspectCat.innerText = record.category || 'General';
  if (inspectMeta) inspectMeta.innerText = formatDate(record.last_updated);

  if (inspectSens) {
    if (record.is_sensitive) inspectSens.classList.remove('hidden');
    else inspectSens.classList.add('hidden');
  }

  if (inspectTagsEl) {
    const tagsArray = record.tags ? record.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
    inspectTagsEl.innerHTML = tagsArray
      .map((t) => `<span class="tag-pill">#${escapeHTML(t)}</span>`)
      .join('');
  }

  const launchDrawer = () => {
    if (inspectContent) {
      if (isLocalUnlock) {
        let finalContent = record.content;
        if (finalContent.includes('LOCKED CONTENT')) {
          finalContent = 'Record content:\n\n[Classified Data Block Unlocked]';
        }
        runCryptoScramble(inspectContent, finalContent);
      } else {
        inspectContent.classList.remove('decrypt-anim');
        inspectContent.innerText = record.content;
      }
    }
  };

  if (sourceElement) {
    morphCardToCenterModal(sourceElement, launchDrawer);
  } else {
    ensureBackdrop().classList.add('visible');
    if (inspectorDrawer) {
      inspectorDrawer.classList.remove('hidden');
      requestAnimationFrame(() => inspectorDrawer.classList.add('visible'));
    }
    launchDrawer();
  }
}

if (document.getElementById('btn-close-inspector')) {
  document.getElementById('btn-close-inspector').addEventListener('click', () => {
    if (inspectorDrawer) inspectorDrawer.classList.remove('visible');
    const backdrop = document.getElementById('morph-backdrop');
    if (backdrop) backdrop.classList.remove('visible');

    setTimeout(() => {
      if (inspectorDrawer) inspectorDrawer.classList.add('hidden');
      if (backdrop) backdrop.classList.add('hidden');
      tempUnlockedRecord = null;
    }, 700);

    disableEditMode();
  });
}

function enableEditMode() {
  if (!activeInspectedNode) return;

  const eTitle = document.getElementById('edit-title');
  const eCat = document.getElementById('edit-category');
  const eTags = document.getElementById('edit-tags');
  const eContent = document.getElementById('edit-content');
  const eSens = document.getElementById('edit-sensitive');

  if (eTitle) eTitle.value = activeInspectedNode.form_name;
  if (eCat) eCat.value = activeInspectedNode.category || '';
  if (eTags) eTags.value = activeInspectedNode.tags || '';
  if (eContent) eContent.value = activeInspectedNode.content;
  if (eSens) eSens.checked = activeInspectedNode.is_sensitive === 1;

  const viewMode = document.getElementById('inspect-view-mode');
  const editForm = document.getElementById('inspect-edit-form');
  const btnToggle = document.getElementById('btn-inspect-edit-toggle');
  const floatDock = document.querySelector('.inspector-floating-dock');

  if (viewMode) viewMode.classList.add('hidden');
  if (editForm) editForm.classList.remove('hidden');
  if (btnToggle) btnToggle.classList.add('hidden');
  if (floatDock) floatDock.classList.add('hidden');
  if (eContent) eContent.focus();
}

function disableEditMode() {
  const viewMode = document.getElementById('inspect-view-mode');
  const editForm = document.getElementById('inspect-edit-form');
  const btnToggle = document.getElementById('btn-inspect-edit-toggle');
  const floatDock = document.querySelector('.inspector-floating-dock');

  if (editForm) editForm.classList.add('hidden');
  if (viewMode) viewMode.classList.remove('hidden');
  if (btnToggle) btnToggle.classList.remove('hidden');
  if (floatDock) floatDock.classList.remove('hidden');
}

if (document.getElementById('btn-inspect-edit-toggle')) {
  document.getElementById('btn-inspect-edit-toggle').addEventListener('click', enableEditMode);
}
if (document.getElementById('btn-edit-cancel')) {
  document.getElementById('btn-edit-cancel').addEventListener('click', disableEditMode);
}

if (document.getElementById('inspect-edit-form')) {
  document.getElementById('inspect-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeInspectedNode) return;

    const eTitle = document.getElementById('edit-title');
    const eCat = document.getElementById('edit-category');
    const eTags = document.getElementById('edit-tags');
    const eContent = document.getElementById('edit-content');
    const eSens = document.getElementById('edit-sensitive');

    const payload = {
      form_name: eTitle ? eTitle.value.trim() : '',
      category: eCat ? eCat.value.trim() : '',
      tags: eTags ? eTags.value.trim() : '',
      content: eContent ? eContent.value.trim() : '',
      is_sensitive: eSens && eSens.checked ? 1 : 0
    };

    try {
      const res = await fetch('/api/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error();

      showToast('Memory updated successfully');
      disableEditMode();
      fetchRecords();
    } catch (err) {
      showToast('Failed to commit change');
    }
  });
}

if (document.getElementById('btn-inspect-copy')) {
  document.getElementById('btn-inspect-copy').addEventListener('click', () => {
    if (activeInspectedNode) {
      navigator.clipboard.writeText(activeInspectedNode.content);
      showToast('Payload copied to clipboard');
    }
  });
}

if (document.getElementById('btn-inspect-delete')) {
  document.getElementById('btn-inspect-delete').addEventListener('click', async () => {
    if (activeInspectedNode && confirm('Are you sure? This cannot be undone.')) {
      try {
        await fetch(`/api/records/${activeInspectedNode.id}`, { method: 'DELETE' });
        const closeBtn = document.getElementById('btn-close-inspector');
        if (closeBtn) closeBtn.click();
        showToast('Memory definitively purged');
        fetchRecords();
      } catch (err) {
        showToast('Error deleting memory');
      }
    }
  });
}

// ==============================================================================
// 11. ASK LOCAL AI, SECURE VAULT VALIDATION & EXPORT
// ==============================================================================
const btnAskSubmit = document.getElementById('btn-ask-submit');
let askHistory = [];
let askContextToken = '';

function renderAskResult(data) {
  document.documentElement?.setAttribute('data-rash-state',data.error||data.kind==='model-unavailable'||data.status==='search_error'?'error':data.kind==='clarification'||data.status==='no_match'||data.status==='no_permission'?'clarification':'success');
  const meta = document.getElementById('ask-source-meta');
  const unavailable = data.kind === 'model-unavailable' || /model-unavailable$/.test(data.route || '');
  if (meta) {
    meta.replaceChildren();
    meta.setAttribute('aria-live', 'polite');
    meta.textContent = data.error || data.status === 'search_error' ? 'Request failed' : data.status === 'no_permission' ? 'Folder access needed' : data.kind === 'clarification' ? 'More detail needed' : unavailable ? 'Answer unavailable' :
      data.source === 'general' ? 'General knowledge' : data.source === 'files' ? 'From your files' : data.source_label === 'From your Vault' ? data.source_label : data.found ? 'RaSh' : 'No matching memory found';
    for (const source of data.sources || []) {
      const card = document.createElement('article');
      card.className = 'recall-result';
      const title = document.createElement('h3');
      title.textContent = source.title || 'Saved memory';
      card.appendChild(title);
      const details = document.createElement('p');
      details.className = 'recall-result-meta';
      details.textContent = [source.type || 'Memory', source.when, source.site].filter(Boolean).join(' · ');
      card.appendChild(details);
      if (source.description) {
        const description = document.createElement('p');
        description.textContent = source.description;
        card.appendChild(description);
      }
      if (source.quote) {
        const quote = document.createElement('blockquote');
        quote.dataset.pdfQuote = 'true';
        quote.textContent = source.quote;
        card.appendChild(quote);
      }
      if (/^https?:\/\//i.test(source.urlOrPath || '')) {
        const open = document.createElement('a');
        open.textContent = 'Open';
        open.href = source.urlOrPath;
        open.target = '_blank';
        open.rel = 'noopener noreferrer';
        card.appendChild(open);
      } else if (source.site === 'Saved file' && source.urlOrPath) {
        for (const action of (source.canRead ? ['Open', 'Read'] : ['Open'])) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = action;
          button.addEventListener('click', async () => {
            button.disabled = true;
            try {
              const response = await fetch('/api/' + action.toLowerCase() + '-file', {
                method: 'POST', headers: { 'Content-Type': 'application/json',
                  ...(isVaultUnlocked && vaultToken ? { 'x-vault-token': vaultToken } : {}) },
                body: JSON.stringify({ path: source.urlOrPath, ...(source.page ? { page: source.page, quote: source.quote } : {}) })
              });
              const result = await response.json();
              if (!response.ok) throw new Error('File unavailable');
              if (action === 'Read' && askAnswerText) askAnswerText.textContent = result.text || 'No readable text found.';
              button.textContent = action === 'Read' ? 'Read' : source.page && !result.pageOpened ? `Opened · go to page ${source.page}` : 'Opened';
            } catch (_) { button.textContent = 'Try ' + action.toLowerCase() + ' again'; }
            finally { button.disabled = false; }
          });
          card.appendChild(button);
        }
      }
      meta.appendChild(card);
    }
  }
  if (askAnswerText) askAnswerText.textContent = data.error ? 'Could not complete your request. Please try again.' :
    !data.found && !unavailable ? (data.source === 'files' ? data.message || 'No reliable PDF passage matched.' : 'No matching memory found. Try a name, topic, or date.') :
    data.answer || data.message || 'RaSh returned an empty response.';
}

async function handleAsk() {
  if (!inputAsk) return;
  const query = inputAsk.value.trim();
  if (!query) return;
  document.documentElement?.setAttribute('data-rash-state','thinking');
  if (btnAskSubmit?.disabled) return;

  document.body.classList.remove('cmd-k-active');

  if (btnAskSubmit) {
    btnAskSubmit.innerText = 'Working…';
    btnAskSubmit.disabled = true;
  }
  if (askAnswerText) askAnswerText.textContent = 'Checking your request…';
  const sourceMeta = document.getElementById('ask-source-meta');
  if (sourceMeta) sourceMeta.replaceChildren();
  if (askResponseBox) askResponseBox.classList.remove('hidden');

  try {
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(isVaultUnlocked && vaultToken ? { 'x-vault-token': vaultToken } : {})
      },
      body: JSON.stringify({ question: query, history: isVaultUnlocked ? [] : askHistory, contextToken: isVaultUnlocked ? '' : askContextToken }),
      signal: AbortSignal.timeout(180000)
    });
    const data = await res.json();
    if (!res.ok) throw new Error('Request failed');
    renderAskResult(data);
    // Keep only public titles in transient follow-up context, never Vault content.
    askContextToken = isVaultUnlocked ? '' : data.contextToken || '';
    askHistory = isVaultUnlocked ? [] : [...askHistory, { role: 'user', text: query },
      { role: 'assistant', text: (data.sources || []).map(s => '"' + String(s.title).replace(/"/g, '') + '"').join(', ') }].slice(-8);
  } catch (err) {
    if (askAnswerText) {
      askAnswerText.innerText = 'Could not read a response from the local RaSh server.';
    }
    askHistory = [];
    askContextToken = '';
  } finally {
    if (btnAskSubmit) {
      btnAskSubmit.innerHTML = '<span>Ask RaSh</span><span class="btn-laser-arrow">→</span>';
      btnAskSubmit.disabled = false;
    }
  }
}

if (btnAskSubmit) btnAskSubmit.addEventListener('click', handleAsk);
if (document.getElementById('btn-close-ask')) {
  document.getElementById('btn-close-ask').addEventListener('click', () => {
    if (askResponseBox) askResponseBox.classList.add('hidden');
  });
}
if (inputAsk) {
  inputAsk.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAsk();
  });
}

// VAULT VALIDATION LOGIC
const confirmPin = document.getElementById('input-pin-confirm');
const pinSubmit = document.getElementById('pin-submit');
let pinDialogVersion = 0;
let creatingPin = false;

function showPinError(message) {
  pinError.textContent = message;
  pinError.classList.remove('hidden');
}

function setPinMode(setup) {
  creatingPin = setup;
  document.getElementById('pin-title').textContent = setup ? 'Create Vault PIN' : 'Unlock Vault';
  document.getElementById('pin-help').textContent = setup
    ? 'Choose 6 to 12 digits for your Vault on this computer.'
    : 'Vault auto-locks after 5 minutes of inactivity.';
  document.getElementById('pin-confirm-row').hidden = !setup;
  confirmPin.disabled = !setup;
  confirmPin.required = setup;
  inputPin.inputMode = setup ? 'numeric' : 'text';
  inputPin.maxLength = setup ? 12 : 64;
  pinSubmit.textContent = setup ? 'Create PIN' : 'Unlock';
  pinSubmit.disabled = false;
}

async function openPinDialog() {
  const version = ++pinDialogVersion;
  document.getElementById('pin-form').reset();
  pinError.classList.add('hidden');
  pinModal.classList.remove('hidden');
  setPinMode(false);
  pinSubmit.disabled = true;
  try {
    const response = await fetch('/api/vault/status', { cache: 'no-store' });
    if (!response.ok) throw Error();
    const { needsSetup } = await response.json();
    if (typeof needsSetup !== 'boolean') throw Error();
    if (version !== pinDialogVersion) return;
    setPinMode(needsSetup);
    inputPin.focus();
  } catch (_) {
    if (version === pinDialogVersion) showPinError('Could not check your Vault. Close and reopen it to retry.');
  }
}

function closePinDialog() {
  pinDialogVersion++;
  document.getElementById('pin-form').reset();
  pinModal.classList.add('hidden');
  tempUnlockedRecord = null;
}

if (document.getElementById('btn-vault-toggle')) {
  document.getElementById('btn-vault-toggle').addEventListener('click', () => {
    if (isVaultUnlocked) {
      isVaultUnlocked = false;
      releaseVaultToken();
      const vIcon = document.getElementById('vault-icon');
      const vLabel = document.getElementById('vault-label');
      const vBtn = document.getElementById('btn-vault-toggle');

      if (vIcon) vIcon.innerText = '🔒';
      if (vLabel) vLabel.innerText = 'Secret Vault';
      if (vBtn) vBtn.classList.remove('unlocked');

      showToast('Global Vault Secured');
      fetchRecords();
    } else {
      tempUnlockedRecord = null;

      openPinDialog();
    }
  });
}

if (document.getElementById('pin-form')) {
  document.getElementById('pin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (pinSubmit.disabled) return;
    const version = pinDialogVersion;
    const pin = inputPin ? inputPin.value.trim() : '';
    pinSubmit.disabled = true;
    pinError.classList.add('hidden');
    try {
      if (creatingPin) {
        if (!/^[0-9]{6,12}$/.test(pin)) return showPinError('Choose a PIN with 6 to 12 digits.');
        if (pin !== confirmPin.value) return showPinError('The PINs do not match.');
        const response = await fetch('/api/vault/setup', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: pin, confirmation: confirmPin.value })
        });
        const result = await response.json();
        if (version !== pinDialogVersion) return;
        if (!response.ok) return showPinError(result.error || 'Could not create your PIN.');
        document.getElementById('pin-form').reset();
        setPinMode(false);
        document.getElementById('pin-help').textContent = 'PIN created. Enter it to unlock your Vault.';
        inputPin.focus();
        return;
      }
      const reqBody = { password: pin };
      if (tempUnlockedRecord) reqBody.record_id = tempUnlockedRecord.id;

      const res = await fetch('/api/vault/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqBody)
      });
      const data = await res.json();
      if (version !== pinDialogVersion) {
        revokeVaultToken(data.token);
        return;
      }

      if (data.success) {
        inputPin.value = '';
        if (tempUnlockedRecord) {
          let realContentLoaded = false;
          try {
            const secureRes = await fetch('/api/records', {
              headers: { 'x-vault-token': data.token }
            });
            if (secureRes.ok) {
              const secureData = await secureRes.json();
              if (version !== pinDialogVersion) return;
              const realRecord = secureData.find((r) => r.id === tempUnlockedRecord.id);

              if (realRecord && realRecord.content && !realRecord.content.includes('LOCKED CONTENT')) {
                tempUnlockedRecord.content = realRecord.content;
                realContentLoaded = true;
              }
            }
          } catch (err) {
            console.warn('Secure fetch failed.', err);
          } finally {
            revokeVaultToken(data.token);
          }
          if (version !== pinDialogVersion) return;

          if (!realContentLoaded) {
            if (pinModal) pinModal.classList.add('hidden');
            showToast('Could not load that memory. Please try again.');
            tempUnlockedRecord = null;
            return;
          }

          if (pinModal) pinModal.classList.add('hidden');
          showToast('Opening Vault record...');
          openInspector(tempUnlockedRecord, tempUnlockedRecord.sourceElement, true);
        } else {
          vaultToken = data.token;
          isVaultUnlocked = true;
          loadAutofillProfile();
          const vIcon = document.getElementById('vault-icon');
          const vLabel = document.getElementById('vault-label');
          const vBtn = document.getElementById('btn-vault-toggle');

          if (vIcon) vIcon.innerText = '🔓';
          if (vLabel) vLabel.innerText = 'Vault Unlocked';
          if (vBtn) vBtn.classList.add('unlocked');

          if (pinModal) pinModal.classList.add('hidden');
          showToast('Vault unlocked locally');
          resetVaultTimer();
          fetchRecords();
        }
      } else if (pinError) {
        showPinError(data.error || 'Could not unlock the Vault.');
      }
    } catch (err) {
      if (version === pinDialogVersion) showPinError('Could not reach the RaSh server.');
    } finally {
      if (version === pinDialogVersion) pinSubmit.disabled = false;
    }
  });
}
for (const id of ['btn-cancel-pin', 'btn-close-pin']) {
  document.getElementById(id)?.addEventListener('click', closePinDialog);
}

if (document.getElementById('btn-new-memory')) {
  document.getElementById('btn-new-memory').addEventListener('click', () => {
    if (memoryForm) memoryForm.reset();
    if (memoryModal) memoryModal.classList.remove('hidden');
  });
}
if (document.getElementById('btn-close-modal')) {
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    if (memoryModal) memoryModal.classList.add('hidden');
  });
}
if (document.getElementById('btn-cancel-modal')) {
  document.getElementById('btn-cancel-modal').addEventListener('click', () => {
    if (memoryModal) memoryModal.classList.add('hidden');
  });
}

if (memoryForm) {
  memoryForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const fTitle = document.getElementById('form-title');
    const fCat = document.getElementById('form-category');
    const fTags = document.getElementById('form-tags');
    const fContent = document.getElementById('form-content');
    const fSens = document.getElementById('form-sensitive');

    const payload = {
      form_name: fTitle ? fTitle.value.trim() : '',
      category: fCat ? fCat.value.trim() : '',
      tags: fTags ? fTags.value.trim() : '',
      content: fContent ? fContent.value.trim() : '',
      is_sensitive: fSens && fSens.checked ? 1 : 0
    };

    try {
      await fetch('/api/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (memoryModal) memoryModal.classList.add('hidden');
      showToast('Node Written to Local Disk');
      fetchRecords();
    } catch (err) {
      showToast('Failed to save memory');
    }
  });
}

if (document.getElementById('btn-export')) {
  document.getElementById('btn-export').addEventListener('click', () => {
    window.location.href = '/api/export';
  });
}

if (document.getElementById('file-import')) {
  document.getElementById('file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const records = JSON.parse(event.target.result);
        await fetch('/api/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ records })
        });

        showToast('Archive Successfully Restored');
        fetchRecords();
      } catch (err) {
        showToast('Corrupted archive file.');
      }
    };
    reader.readAsText(file);
  });
}

if (document.getElementById('btn-auto-sort')) {
  document.getElementById('btn-auto-sort').addEventListener('click', async () => {
    const autoBtn = document.getElementById('btn-auto-sort');
    if (autoBtn) autoBtn.innerText = 'Structuring Nodes...';

    try {
      await fetch('/api/auto-sort', { method: 'POST' });
      if (autoBtn) autoBtn.innerText = '⚡ Auto-Organize';
      showToast('AI taxonomy complete.');
      fetchRecords();
    } catch (err) {
      if (autoBtn) autoBtn.innerText = '⚡ Auto-Organize';
      showToast('Auto-sort failed.');
    }
  });
}

// ==============================================================================
// 12. GLOBAL UTILS & HOTKEYS (The Pro Experience)
// ==============================================================================
function showToast(message) {
  if (!toastContainer) return;

  const toast = document.createElement('div');
  toast.className = 'toast-capsule';
  toast.innerHTML = `<span>✦</span><span>${message}</span>`;
  toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    toast.style.transition = 'all 0.3s ease';

    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 2800);
}

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (isAuthenticated) {
      if (cmdPaletteBackdrop && !cmdPaletteBackdrop.classList.contains('hidden')) closeCommandPalette();
      else openCommandPalette();
    } else {
      openAuthModal(false);
    }
  }

  if (e.key === 'Escape') {
    closeCommandPalette();
    if (memoryModal) memoryModal.classList.add('hidden');
    if (pinModal && !pinModal.classList.contains('hidden')) closePinDialog();
    if (modalAuth) modalAuth.classList.add('hidden');
    if (askResponseBox) askResponseBox.classList.add('hidden');
    document.body.classList.remove('cmd-k-active');

    if (inspectorDrawer && inspectorDrawer.classList.contains('visible')) {
      const closeBtn = document.getElementById('btn-close-inspector');
      if (closeBtn) closeBtn.click();
      else {
        inspectorDrawer.classList.remove('visible');
        setTimeout(() => {
          inspectorDrawer.classList.add('hidden');
        }, 700);
      }
    }
  }
});

const cmdKBackdrop = document.getElementById('cmd-k-backdrop');
if (cmdKBackdrop) {
  cmdKBackdrop.addEventListener('click', () => {
    document.body.classList.remove('cmd-k-active');
  });
}

function escapeHTML(str) {
  if (!str) return '';

  const replacements = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };

  return str.replace(/[&<>"']/g, (tag) => replacements[tag] || tag);
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

// ==============================================================================
// 13. WEEKLY DIGEST CARD
// ==============================================================================
let digestRequest = 0;
const digestPanel = document.getElementById('digest-card');
function resetDigestPanel() {
  digestRequest++;
  document.getElementById('digest-recipient-input').value = '';
  document.getElementById('digest-date-label').textContent = '';
  document.getElementById('digest-summary-text').textContent = '';
}

async function loadDigest() {
  if (!digestPanel.open || !isAuthenticated) return;
  const version = ++digestRequest;
  const summary = document.getElementById('digest-summary-text');
  const date = document.getElementById('digest-date-label');
  summary.textContent = 'Loading digest…';
  date.textContent = '';
  try {
    const response = await fetch('/api/digest/latest');
    if (!response.ok) throw Error();
    const data = await response.json();
    if (version !== digestRequest) return;
    date.textContent = data.found ? formatDate(data.last_updated) : '';
    summary.textContent = data.found ? data.summary : 'Generate your first weekly digest from saved memories.';
  } catch {
    if (version === digestRequest) summary.textContent = 'Could not load the digest. Reopen to retry.';
  }
}

digestPanel.addEventListener('toggle', () => {
  if (digestPanel.open) loadDigest();
  else {
    document.querySelector('.delivery-settings').open = false;
    resetDigestPanel();
  }
});

const deliveryPanel = document.querySelector('.delivery-settings');
let deliveryVersion = 0;
deliveryPanel.addEventListener('toggle', async () => {
  const version = ++deliveryVersion;
  const input = document.getElementById('digest-recipient-input');
  const save = document.getElementById('btn-digest-save-recipient');
  input.value = '';
  input.disabled = save.disabled = true;
  if (!deliveryPanel.open || !digestPanel.open || !isAuthenticated) return;
  try {
    const response = await fetch('/api/digest/settings');
    if (!response.ok) throw Error();
    const settings = await response.json();
    if (version !== deliveryVersion || !deliveryPanel.open || !digestPanel.open || !isAuthenticated) return;
    input.value = settings.recipient || '';
    input.disabled = save.disabled = false;
  } catch {
    if (version === deliveryVersion) showToast('Could not load delivery settings. Reopen to retry.');
  }
});

if (document.getElementById('btn-digest-generate')) {
  document.getElementById('btn-digest-generate').addEventListener('click', async () => {
    const btn = document.getElementById('btn-digest-generate');
    showToast('Generating digest…');
    if (btn) btn.disabled = true;

    try {
      const res = await fetch('/api/digest/generate', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate digest');
      showToast('Weekly digest generated');
      loadDigest();
    } catch (err) {
      showToast('Could not generate the digest.');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

if (document.getElementById('btn-digest-save-recipient')) {
  document.getElementById('btn-digest-save-recipient').addEventListener('click', async () => {
    const input = document.getElementById('digest-recipient-input');
    const recipient = input ? input.value.trim() : '';

    try {
      const res = await fetch('/api/digest/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save that email.');
      showToast('Digest recipient saved');
    } catch (err) {
      showToast(err.message || 'Could not save the recipient email.');
    }
  });
}

// ==============================================================================
// 14. FETCH GMAIL (DOCK UTILITY BUTTON)
// ==============================================================================
if (document.getElementById('btn-fetch-gmail')) {
  document.getElementById('btn-fetch-gmail').addEventListener('click', async () => {
    const btn = document.getElementById('btn-fetch-gmail');
    showToast('Fetching emails…');
    if (btn) btn.disabled = true;

    try {
      const res = await fetch('/api/gmail/recent?limit=3');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not fetch emails.');
      showToast('Fetched recent emails');
      fetchRecords();
    } catch (err) {
      showToast(err.message || 'Failed to fetch Gmail.');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

// ==============================================================================
// 15. AUTOFILL PROFILE CARD
// ==============================================================================
const AUTOFILL_PROFILE_FIELDS = [
  ['firstName', 'af-firstName'], ['lastName', 'af-lastName'], ['email', 'af-email'], ['phone', 'af-phone'],
  ['street', 'af-street'], ['city', 'af-city'], ['state', 'af-state'], ['zip', 'af-zip'], ['pincode', 'af-pincode'],
  ['college', 'af-college'], ['day', 'af-day'], ['month', 'af-month'], ['year', 'af-year'], ['gender', 'af-gender']
];

const profilePanel = document.getElementById('autofill-card');
const profileFields = document.getElementById('profile-fields');
const profileStatus = document.getElementById('autofill-status');
const profileSave = document.getElementById('btn-autofill-save');
const profileRetry = document.getElementById('profile-retry');
const profileUnlock = document.getElementById('profile-unlock');
const profileSummaryState = document.getElementById('autofill-summary-state');
let loadedAutofillProfile = {};
let profileVersion = 0;

function profileIsOpen() {
  return profilePanel.open && isAuthenticated && isVaultUnlocked;
}

function changedProfileFields() {
  return AUTOFILL_PROFILE_FIELDS.filter(([field, id]) =>
    document.getElementById(id).value.trim() !== loadedAutofillProfile[field]);
}

async function loadAutofillProfile() {
  const version = ++profileVersion;
  loadedAutofillProfile = {};
  for (const [, id] of AUTOFILL_PROFILE_FIELDS) {
    const input = document.getElementById(id);
    input.value = '';
    input.removeAttribute('aria-invalid');
  }
  profileFields.hidden = profileFields.disabled = profileSave.disabled = true;
  profileRetry.hidden = true;
  profileUnlock.hidden = !profilePanel.open || isVaultUnlocked;
  if (profileSummaryState) profileSummaryState.textContent = profilePanel.open ? 'Private' : 'Ready locally';
  profileStatus.textContent = 'Unlock Secret Vault to view or edit your form details.';
  if (!profileIsOpen()) return;
  profileStatus.textContent = 'Loading your profile…';
  try {
    const response = await fetch('/api/autofill-profile', { cache: 'no-store' });
    if (!response.ok) throw Error();
    const profile = await response.json();
    if (version !== profileVersion || !profileIsOpen()) return;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile) || profile.error) throw Error();
    for (const [field, id] of AUTOFILL_PROFILE_FIELDS) {
      const input = document.getElementById(id);
      const value = String(profile[field] ?? '');
      input.value = field === 'gender' ? value.toLowerCase() : value;
      loadedAutofillProfile[field] = input.value;
    }
    profileFields.hidden = profileFields.disabled = false;
    profileStatus.textContent = Object.values(loadedAutofillProfile).some(Boolean)
      ? 'Loaded locally. Your saved details are ready to edit.'
      : 'Loaded locally. Your profile is empty; add the details you want available for autofill.';
    if (profileSummaryState) profileSummaryState.textContent = 'Loaded locally';
  } catch {
    if (version !== profileVersion || !profileIsOpen()) return;
    profileRetry.hidden = false;
    profileStatus.textContent = 'Error loading your profile. Retry before editing.';
    if (profileSummaryState) profileSummaryState.textContent = 'Error';
  }
}

profilePanel.addEventListener('toggle', loadAutofillProfile);
profileRetry.addEventListener('click', loadAutofillProfile);
profileUnlock.addEventListener('click', () => document.getElementById('btn-vault-toggle').click());
profileFields.addEventListener('input', event => {
  event.target.removeAttribute('aria-invalid');
  profileSave.disabled = !changedProfileFields().length;
  profileStatus.textContent = profileSave.disabled ? 'No pending changes.' : 'Unsaved changes.';
});

profileSave.addEventListener('click', async () => {
  if (!profileIsOpen() || profileFields.disabled || profileSave.disabled) return;
  const version = profileVersion;
  profileFields.disabled = profileSave.disabled = true;
  profileStatus.textContent = 'Saving your profile…';
  let rejected = 0;
  let unavailable = false;
  for (const [field, id] of changedProfileFields()) {
    if (version !== profileVersion || !profileIsOpen()) return;
    const input = document.getElementById(id);
    const value = input.value.trim();
    try {
      const response = await fetch('/api/autofill-profile/learn', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ field, value })
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (version !== profileVersion || !profileIsOpen()) return;
      if (result.updated === true) {
        loadedAutofillProfile[field] = value;
        input.removeAttribute('aria-invalid');
      } else {
        input.setAttribute('aria-invalid', 'true');
        rejected++;
      }
    } catch {
      unavailable = true;
      break;
    }
  }
  if (version !== profileVersion || !profileIsOpen()) return;
  profileFields.disabled = false;
  profileSave.disabled = !changedProfileFields().length;
  if (unavailable) { profileStatus.textContent = 'Error saving your profile. Retry to save the remaining changes.'; if (profileSummaryState) profileSummaryState.textContent = 'Error'; }
  else if (rejected) profileStatus.textContent = 'Check the highlighted fields. Enter a valid value and save again.';
  else { profileStatus.textContent = 'Profile saved on this device. Saved locally.'; if (profileSummaryState) profileSummaryState.textContent = 'Saved locally'; }
});

document.getElementById('btn-empty-add-memory')?.addEventListener('click', () => document.getElementById('btn-new-memory')?.click());

// Final execution trigger to mount UI
syncView();
// Explicit feature consent; the existing settings API remains the source of truth.
async function readPrivacySettings() {
  try { const res = await fetch('/api/digest/settings'); return res.ok ? await res.json() : {}; }
  catch (_) { return {}; }
}
const privacyControls = document.getElementById('privacy-controls');
document.querySelectorAll('a[href="#privacy-controls"]').forEach(link => {
  link.addEventListener('click', () => { privacyControls.open = true; });
});
const privacyWarnings = {
  gmailEnabled: 'RaSh sends authorization tokens and inbox requests to Google Gmail to read your messages.',
  gmailSaveEnabled: 'RaSh stores subjects, senders, message IDs and bodies in the unencrypted local memory database, where local searches can use them.',
  digestEnabled: 'RaSh sends your memory-derived weekly summary and recipient address through Gmail SMTP to the configured recipient.',
  voiceEnabled: 'Your microphone recording is transcribed by local Whisper on this computer. No cloud speech service is used. A local Whisper runtime and model must be available.',
  webSearchEnabled: 'RaSh sends your web-search question to an external search provider. Results are labeled as web results and are not saved to RaSh memory.'
};
if (privacyControls) {
  for (const [key, label] of Object.entries({gmailEnabled:'Gmail reading',gmailSaveEnabled:'Save Gmail to memory',digestEnabled:'Email digest',voiceEnabled:'Voice',webSearchEnabled:'Web search'})) {
    const row=document.createElement('label'), box=document.createElement('input');
    box.type='checkbox'; box.dataset.privacy=key; box.disabled=true;
    row.style.cssText='display:block;margin:12px 0;cursor:pointer';
    row.append(box, document.createTextNode(' '+label)); privacyControls.appendChild(row);
    box.addEventListener('change',async()=>{
      const enabled=box.checked; box.disabled=true;
      if (enabled && !window.confirm(privacyWarnings[key])) { box.checked=false; await refreshPrivacyControls(); return; }
      if (key==='voiceEnabled' && !enabled && recognition) recognition.abort();
      try {
        const res=await fetch('/api/digest/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({[key]:enabled,confirmed:enabled})});
        if(!res.ok)throw Error('Could not save privacy settings.');
      } catch(err) { showToast(err.message); }
      await refreshPrivacyControls();
    });
  }
}
async function refreshPrivacyControls() {
  const settings=await readPrivacySettings();
  if(privacyControls)privacyControls.querySelectorAll('input[data-privacy]').forEach(box=>{
    box.checked=settings[box.dataset.privacy]===true;
    box.disabled=settings.privacyVersion!==1 || (box.dataset.privacy==='gmailSaveEnabled' && !settings.gmailEnabled);
  });
  if(!settings.voiceEnabled && recognition && (isListening||recognition.processing))recognition.abort();
}
refreshPrivacyControls();
setInterval(refreshPrivacyControls,1000);

// Local-only provider selection. Keys are never rendered back into the page or logged.
const llmProvidersEl = document.getElementById('llm-providers');
const llmKeyEl = document.getElementById('llm-api-key');
const llmStatusEl = document.getElementById('llm-status');
let llmConfig = null;
async function loadLlmSettings() {
  if (!llmProvidersEl) return;
  const res = await fetch('/api/llm/config'); llmConfig = await res.json();
  llmProvidersEl.innerHTML = llmConfig.providers.map(p => `<label style="display:block;margin:8px 0"><input type="radio" name="llm-provider" value="${p.id}" ${p.id === llmConfig.provider ? 'checked' : ''}> ${p.label} <small>(${p.model}${p.configured ? '' : ', not configured'})</small></label>`).join('');
  llmProvidersEl.querySelectorAll('input').forEach(r => r.addEventListener('change', () => { llmKeyEl.value = ''; llmKeyEl.disabled = r.value === 'ollama'; }));
  llmKeyEl.disabled = llmConfig.provider === 'ollama';
}
function selectedLlmProvider() { return llmProvidersEl?.querySelector('input:checked')?.value || 'ollama'; }
document.getElementById('llm-key-toggle')?.addEventListener('click', () => { llmKeyEl.type = llmKeyEl.type === 'password' ? 'text' : 'password'; document.getElementById('llm-key-toggle').textContent = llmKeyEl.type === 'password' ? 'Show' : 'Hide'; });
document.getElementById('llm-test')?.addEventListener('click', async () => {
  const b = document.getElementById('llm-test'); b.disabled = true; llmStatusEl.textContent = 'Testing…';
  try { const r = await fetch('/api/llm/test', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ provider:selectedLlmProvider(), apiKey:llmKeyEl.value }) }); const d = await r.json(); llmStatusEl.textContent = d.ok ? '● Connected' : `● ${d.error}`; llmStatusEl.style.color = d.ok ? '#22c55e' : '#ef4444'; } catch (_) { llmStatusEl.textContent = '● Connection failed'; llmStatusEl.style.color = '#ef4444'; } b.disabled = false;
});
document.getElementById('llm-save')?.addEventListener('click', async () => {
  const r = await fetch('/api/llm/config', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ provider:selectedLlmProvider(), apiKey:llmKeyEl.value }) });
  if (r.ok) { llmStatusEl.textContent = '● Saved locally'; llmStatusEl.style.color = '#22c55e'; loadLlmSettings(); } else { llmStatusEl.textContent = '● Could not save'; llmStatusEl.style.color = '#ef4444'; }
});
loadLlmSettings();

// Positive consent for local PDF discovery, separate from website capture choices.
const pdfPrivacyPanel = document.getElementById('privacy-controls');
if (pdfPrivacyPanel) {
  const section = document.createElement('section');
  const title = document.createElement('h3'); title.textContent = 'Approved PDF folders';
  const help = document.createElement('p'); help.textContent = 'Enter one absolute folder path per line. RaSh reads PDFs only in these folders or files you explicitly upload. Excluded folders stay blocked.';
  const label = document.createElement('label'); label.textContent = 'Folder paths';
  const input = document.createElement('textarea'); input.id = 'pdf-approved-folders'; input.rows = 3;
  label.htmlFor = input.id;
  const save = document.createElement('button'); save.type = 'button'; save.textContent = 'Save PDF folders';
  const status = document.createElement('p'); status.setAttribute('role', 'status');
  section.append(title, help, label, input, save, status); pdfPrivacyPanel.appendChild(section);
  fetch('/api/digest/settings').then(r => r.json()).then(settings => { input.value = (settings.approvedFolders || []).join('\n'); }).catch(() => { status.textContent = 'Folder settings unavailable.'; });
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      const response = await fetch('/api/digest/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvedFolders: input.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean) }) });
      if (!response.ok) throw Error('Use absolute folder paths, one per line.');
      status.textContent = 'Saved. PDF indexing is running locally; try your search shortly.';
    } catch (error) { status.textContent = error.message; }
    finally { save.disabled = false; }
  });
}
