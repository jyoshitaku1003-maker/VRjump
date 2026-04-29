// VRjump — main game logic
(() => {
  // ── Config ─────────────────────────────────────────────────────────────
  const MAX_ALT   = 10000;   // metres
  const PHASES = [
    { name: '地上',     minAlt: 0,     maxAlt: 50,    skyColor: '#87CEEB', fogDensity: 0.001  },
    { name: '低空',     minAlt: 50,    maxAlt: 500,   skyColor: '#6BB8E8', fogDensity: 0.0003 },
    { name: '雲の上',   minAlt: 500,   maxAlt: 2000,  skyColor: '#4A9FE0', fogDensity: 0.0001 },
    { name: '成層圏',   minAlt: 2000,  maxAlt: 6000,  skyColor: '#1A5CA8', fogDensity: 0.00002 },
    { name: '宇宙境界', minAlt: 6000,  maxAlt: 10000, skyColor: '#050A20', fogDensity: 0.000005 },
  ];

  const SPEED_BASE   = 5;    // m/s
  const BOOST_MULT   = 5;
  const GRAVITY      = 0;    // no gravity in VR fly mode

  // ── State ───────────────────────────────────────────────────────────────
  let altitude   = 0;
  let velocity   = 0;
  let boost      = false;
  let ascending  = false;
  let descending = false;
  let userLat    = 0, userLng = 0;
  let lastTime   = null;
  let currentPhaseIdx = 0;
  let aerialLoaded = false;

  // ── DOM refs ────────────────────────────────────────────────────────────
  const loadingScreen  = document.getElementById('loading-screen');
  const loadingMsg     = document.getElementById('loading-msg');
  const apiForm        = document.getElementById('api-form');
  const apiKeyInput    = document.getElementById('api-key-input');
  const apiKeySubmit   = document.getElementById('api-key-submit');
  const vrScene        = document.getElementById('vr-scene');
  const hud            = document.getElementById('hud');
  const controlsHint   = document.getElementById('controls-hint');
  const enterVrBtn     = document.getElementById('enter-vr-btn-ui');
  const altValue       = document.getElementById('alt-value');
  const altFill        = document.getElementById('altitude-fill');
  const phaseName      = document.getElementById('phase-name');
  const skySphere      = document.getElementById('sky-sphere');
  const skyOverlay     = document.getElementById('sky-overlay');
  const cameraRig      = document.getElementById('camera-rig');
  const groundPlane    = document.getElementById('ground-plane');
  const groundPanoImg  = document.getElementById('ground-pano');
  const aerialImg      = document.getElementById('aerial-img');
  const ring100        = document.getElementById('ring-100');
  const ring1000       = document.getElementById('ring-1000');

  // ── Boot ────────────────────────────────────────────────────────────────
  function boot() {
    getLocation();
  }

  function getLocation() {
    if (!navigator.geolocation) {
      showApiForm('GPS非対応。デフォルト位置(東京)を使用します');
      userLat = 35.6812; userLng = 139.7671;
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        userLat = pos.coords.latitude;
        userLng = pos.coords.longitude;
        showApiForm();
      },
      () => {
        userLat = 35.6812; userLng = 139.7671;
        showApiForm('位置情報を取得できませんでした。東京をデフォルトとして使用します');
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  }

  function showApiForm(notice) {
    loadingScreen.classList.add('hidden');
    apiForm.classList.remove('hidden');
    if (notice) {
      const p = document.createElement('p');
      p.style.cssText = 'color:#fa8;font-size:0.8rem;margin-top:10px;';
      p.textContent = notice;
      document.querySelector('.form-box').appendChild(p);
    }

    // Check if key is already saved
    const saved = localStorage.getItem('vrjump_apikey');
    if (saved) apiKeyInput.value = saved;
  }

  apiKeySubmit.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    if (!key) { apiKeyInput.style.borderColor = '#f55'; return; }
    localStorage.setItem('vrjump_apikey', key);
    Maps.setKey(key);
    startGame();
  });

  apiKeyInput.addEventListener('keydown', e => { if (e.key === 'Enter') apiKeySubmit.click(); });

  // ── Game start ──────────────────────────────────────────────────────────
  async function startGame() {
    apiForm.classList.add('hidden');
    loadingScreen.classList.remove('hidden');
    loadingMsg.textContent = 'ストリートビューを読み込み中...';

    try {
      const panoDataUrl = await Maps.buildEquirectPanorama(userLat, userLng);
      if (panoDataUrl) {
        groundPanoImg.src = panoDataUrl;
        await imgLoaded(groundPanoImg);
        skySphere.setAttribute('src', '#ground-pano');
      } else {
        // Fallback: use a single wide tile
        const url = Maps.streetViewPanoramaUrl(userLat, userLng, 2048, 1024);
        groundPanoImg.src = url;
        await imgLoaded(groundPanoImg);
        skySphere.setAttribute('src', '#ground-pano');
      }
    } catch (e) {
      console.warn('Street View load failed', e);
    }

    // Pre-load aerial image
    loadAerialImage(16);

    loadingScreen.classList.add('hidden');
    vrScene.classList.remove('hidden');
    hud.classList.remove('hidden');
    controlsHint.classList.remove('hidden');
    enterVrBtn.classList.remove('hidden');

    setupInput();
    setupVRControllers();
    requestAnimationFrame(gameLoop);
  }

  function imgLoaded(imgEl) {
    return new Promise(resolve => {
      if (imgEl.complete && imgEl.naturalWidth > 0) { resolve(); return; }
      imgEl.onload  = resolve;
      imgEl.onerror = resolve;
    });
  }

  async function loadAerialImage(zoom) {
    const url = Maps.satelliteMapUrl(userLat, userLng, zoom, '640x640');
    aerialImg.src = url;
    aerialLoaded = false;
    aerialImg.onload  = () => { aerialLoaded = true; };
    aerialImg.onerror = () => {};
  }

  // ── Input ───────────────────────────────────────────────────────────────
  function setupInput() {
    document.addEventListener('keydown', e => {
      if (e.code === 'ArrowUp'   || e.code === 'KeyW') ascending  = true;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') descending = true;
      if (e.code === 'Space') boost = true;
    });
    document.addEventListener('keyup', e => {
      if (e.code === 'ArrowUp'   || e.code === 'KeyW') ascending  = false;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') descending = false;
      if (e.code === 'Space') boost = false;
    });

    // Touch controls for mobile
    const touchUp   = document.createElement('button');
    const touchDown = document.createElement('button');
    const bStyle = `position:fixed;bottom:80px;width:70px;height:70px;border-radius:50%;
      border:2px solid rgba(255,255,255,0.4);background:rgba(0,0,0,0.4);
      color:#fff;font-size:1.8rem;z-index:300;cursor:pointer;touch-action:none;`;
    touchUp.style.cssText   = bStyle + 'right:110px;';
    touchDown.style.cssText = bStyle + 'right:30px;';
    touchUp.textContent   = '↑';
    touchDown.textContent = '↓';

    ['touchstart','mousedown'].forEach(ev => {
      touchUp.addEventListener(ev,   e => { e.preventDefault(); ascending  = true; });
      touchDown.addEventListener(ev, e => { e.preventDefault(); descending = true; });
    });
    ['touchend','mouseup','touchcancel'].forEach(ev => {
      touchUp.addEventListener(ev,   () => { ascending  = false; });
      touchDown.addEventListener(ev, () => { descending = false; });
    });

    document.body.appendChild(touchUp);
    document.body.appendChild(touchDown);

    enterVrBtn.addEventListener('click', () => vrScene.enterVR());
  }

  function setupVRControllers() {
    // Listen for thumbstick / trigger on VR controllers via A-Frame events
    const scene = vrScene;
    scene.addEventListener('thumbstickmoved', e => {
      if (e.detail && e.detail.y !== undefined) {
        ascending  = e.detail.y < -0.5;
        descending = e.detail.y >  0.5;
      }
    });
    scene.addEventListener('triggerdown', () => { boost = true;  });
    scene.addEventListener('triggerup',   () => { boost = false; });
  }

  // ── Game loop ────────────────────────────────────────────────────────────
  function gameLoop(timestamp) {
    requestAnimationFrame(gameLoop);

    const dt = lastTime ? Math.min((timestamp - lastTime) / 1000, 0.1) : 0;
    lastTime = timestamp;

    updateAltitude(dt);
    updateScene();
    updateHUD();
  }

  function updateAltitude(dt) {
    const mult = boost ? BOOST_MULT : 1;
    if (ascending)  velocity =  SPEED_BASE * mult * (1 + altitude / 500);
    else if (descending) velocity = -SPEED_BASE * mult;
    else velocity *= 0.85;   // decelerate

    altitude = Math.max(0, Math.min(MAX_ALT, altitude + velocity * dt));
    cameraRig.object3D.position.y = altitude + 1.6;
    groundPlane.object3D.position.y = Math.min(0, -altitude * 0.1);
  }

  function updateScene() {
    const ratio = altitude / MAX_ALT;

    // Phase detection
    const newPhaseIdx = PHASES.findIndex((p, i) =>
      altitude >= p.minAlt && (i === PHASES.length - 1 || altitude < PHASES[i + 1].minAlt)
    );
    if (newPhaseIdx !== currentPhaseIdx) {
      currentPhaseIdx = newPhaseIdx;
      onPhaseChange(PHASES[currentPhaseIdx]);
    }

    // Fade sky from panorama → solid color as altitude rises
    const panoFade = Math.max(0, 1 - altitude / 200);  // fade out by 200 m
    skySphere.setAttribute('material', `opacity: ${panoFade}`);

    // Overlay sky opacity grows
    const overlayOpacity = Math.min(0.95, altitude / 300);
    const phase = PHASES[currentPhaseIdx];
    skyOverlay.setAttribute('material', `color: ${phase.skyColor}; opacity: ${overlayOpacity}`);

    // Fog density
    vrScene.setAttribute('fog', `type: exponential; color: ${phase.skyColor}; density: ${phase.fogDensity}`);

    // Altitude marker rings
    ring100.setAttribute('visible',  altitude > 80  && altitude < 300);
    ring1000.setAttribute('visible', altitude > 800 && altitude < 3000);

    // Ground scale / fade
    const groundScale = 1 + altitude * 0.01;
    groundPlane.setAttribute('scale', `${groundScale} 1 ${groundScale}`);
    const groundOpacity = Math.max(0.05, 0.8 - altitude / 1000);
    groundPlane.setAttribute('opacity', groundOpacity);

    // Switch sky to aerial when above 300 m and aerial is loaded
    if (altitude > 300 && aerialLoaded) {
      const aFade = Math.min(1, (altitude - 300) / 200);
      skySphere.setAttribute('material', `opacity: ${Math.max(0, panoFade)}`);
    }

    // At very high altitude load lower-zoom aerial for broader view
    if (altitude > 2000 && !aerialImg._lowZoomLoaded) {
      aerialImg._lowZoomLoaded = true;
      loadAerialImage(8);
    }
  }

  function onPhaseChange(phase) {
    // Trigger visual feedback
    const flash = document.createElement('div');
    flash.style.cssText = `position:fixed;inset:0;background:white;opacity:0;z-index:50;
      transition:opacity 0.15s;pointer-events:none;`;
    document.body.appendChild(flash);
    requestAnimationFrame(() => {
      flash.style.opacity = 0.15;
      setTimeout(() => {
        flash.style.opacity = 0;
        setTimeout(() => flash.remove(), 300);
      }, 100);
    });
  }

  function updateHUD() {
    altValue.textContent = Math.round(altitude).toLocaleString();
    altFill.style.width  = `${(altitude / MAX_ALT) * 100}%`;

    // Color of fill bar
    const t = altitude / MAX_ALT;
    const r = Math.round(t * 200 + 50);
    const g = Math.round((1 - t) * 150 + 50);
    const b = 200;
    altFill.style.background = `rgb(${r},${g},${b})`;

    phaseName.textContent = PHASES[currentPhaseIdx]?.name ?? '';
  }

  // ── Kick off ─────────────────────────────────────────────────────────────
  boot();
})();
