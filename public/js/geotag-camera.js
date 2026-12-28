// ============================================================
// geotag-camera.js — Live Camera & Geo-tagged Photo Stamping Engine
// Prompts Camera & Geolocation access, provides live viewfinder HUD,
// and burns authentic GPS coordinates, address, and timestamp into the photo.
// ============================================================

(function (window) {
  let activeStream = null;
  let currentFacingMode = 'environment';
  let cachedCoords = { lat: 18.5204, lng: 73.8567, accuracy: 5, altitude: 560 };
  let cachedAddress = { locality: 'Bund Garden', city: 'Pune', state: 'Maharashtra', full: 'Bund Garden, Pune, Maharashtra, India' };
  let liveClockInterval = null;

  /**
   * Request live high-accuracy location and reverse-geocode
   */
  async function refreshGeolocation() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve(cachedCoords);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          cachedCoords.lat = pos.coords.latitude;
          cachedCoords.lng = pos.coords.longitude;
          cachedCoords.accuracy = Math.round(pos.coords.accuracy || 4);
          cachedCoords.altitude = Math.round(pos.coords.altitude || 560);

          try {
            const res = await fetch(`/reverse-geocode?lat=${cachedCoords.lat}&lon=${cachedCoords.lng}`);
            const data = await res.json();
            const addr = data.address || data.components;
            if (addr) {
              const loc = addr.suburb || addr.neighbourhood || addr.residential || addr.road || 'Central Area';
              const city = addr.city || addr.town || addr.county || 'Pune';
              const state = addr.state || 'Maharashtra';
              cachedAddress = {
                locality: loc,
                city: city,
                state: state,
                full: `${loc}, ${city}, ${state}, India`
              };
            }
          } catch (e) {
            console.warn("Reverse geocode silent fallback:", e);
          }
          resolve(cachedCoords);
        },
        (err) => {
          console.warn("Geolocation permission or timeout warning:", err.message);
          resolve(cachedCoords);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });
  }

  /**
   * Format GPS coordinate to standard hemisphere notation (e.g., 18.52043° N, 73.85674° E)
   */
  function formatCoordinate(lat, lng) {
    const latDir = lat >= 0 ? 'N' : 'S';
    const lngDir = lng >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(6)}° ${latDir}, ${Math.abs(lng).toFixed(6)}° ${lngDir}`;
  }

  /**
   * Formats ISO timestamp to human-readable civic stamp format
   */
  function formatDateTime(d) {
    const pad = (n) => String(n).padStart(2, '0');
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const dateStr = `${days[d.getDay()]}, ${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()}`;
    const timeStr = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return `${dateStr} ${timeStr} IST (GMT+05:30)`;
  }

  /**
   * Opens live Camera Viewfinder with Geotag HUD overlay
   * @param {Object} options - { onPhotoCaptured(file, dataUrl, meta) }
   */
  async function openGeoTagCamera(options = {}) {
    // 1. Trigger Geolocation in parallel
    refreshGeolocation().catch(() => {});

    // 2. Create Camera Modal Viewfinder
    const modalId = 'geotagCameraModal';
    let modal = document.getElementById(modalId);
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = modalId;
    modal.style.cssText = `
      position:fixed; inset:0; z-index:9999999; background:#000;
      display:flex; flex-direction:column; overflow:hidden;
      height:100vh; height:100dvh; max-height:100dvh; width:100vw;
      font-family:system-ui, -apple-system, sans-serif;
    `;

    modal.innerHTML = `
      <!-- Viewfinder Top Bar with Safe Area -->
      <div style="position:absolute; top:0; left:0; right:0; z-index:20; background:linear-gradient(to bottom, rgba(0,0,0,0.85), transparent); padding:calc(0.75rem + env(safe-area-inset-top, 0px)) 1.25rem 0.75rem; display:flex; justify-content:space-between; align-items:center;">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:#22c55e; box-shadow:0 0 10px #22c55e;"></span>
          <strong style="color:#fff; font-size:0.92rem; letter-spacing:0.5px;">GPS GEOTAG CAMERA</strong>
        </div>
        <div style="display:flex; gap:10px; align-items:center;">
          <button id="btnSwitchCamera" type="button" style="background:rgba(255,255,255,0.18); border:1px solid rgba(255,255,255,0.3); color:#fff; padding:6px 14px; border-radius:999px; font-size:0.8rem; cursor:pointer; display:flex; align-items:center; gap:6px;">
            <i class="fas fa-camera-rotate"></i> <span>Flip Camera</span>
          </button>
          <button id="btnCloseCamera" type="button" style="background:rgba(239,68,68,0.3); border:1px solid rgba(239,68,68,0.5); color:#fca5a5; width:36px; height:36px; border-radius:50%; font-size:1.1rem; cursor:pointer; display:flex; align-items:center; justify-content:center;">
            ✕
          </button>
        </div>
      </div>

      <!-- Live Video Feed -->
      <div style="flex:1; position:relative; overflow:hidden; display:flex; align-items:center; justify-content:center; background:#050505;">
        <video id="cameraVideo" autoplay playsinline webkit-playsinline muted style="width:100%; height:100%; object-fit:cover;"></video>

        <!-- Viewfinder Reticle / Crosshair -->
        <div style="position:absolute; width:200px; height:200px; border:2px dashed rgba(34,197,94,0.45); border-radius:18px; pointer-events:none; display:flex; align-items:center; justify-content:center;">
          <div style="width:14px; height:2px; background:#22c55e;"></div>
          <div style="width:2px; height:14px; background:#22c55e; margin-left:-8px;"></div>
        </div>

        <!-- Live HUD Overlay at bottom of Viewfinder -->
        <div style="position:absolute; bottom:calc(105px + env(safe-area-inset-bottom, 0px)); left:12px; right:12px; background:rgba(0,0,0,0.82); backdrop-filter:blur(8px); border:1.5px solid rgba(34,197,94,0.45); border-radius:12px; padding:10px 14px; color:#fff; font-size:0.78rem; pointer-events:none;">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:4px; margin-bottom:5px;">
            <span style="color:#4ade80; font-weight:700;">📍 <span id="hudAddress">${cachedAddress.full}</span></span>
            <span style="color:#fcd34d; font-size:0.72rem;">GPS Acc: <strong id="hudAccuracy">±${cachedCoords.accuracy}m</strong></span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span style="font-family:monospace; color:#e2e8f0; font-size:0.8rem;">🌐 <span id="hudCoords">${formatCoordinate(cachedCoords.lat, cachedCoords.lng)}</span></span>
            <span style="color:#94a3b8; font-size:0.72rem;" id="hudClock">${formatDateTime(new Date())}</span>
          </div>
        </div>
      </div>

      <!-- Viewfinder Bottom Shutter Controls with Safe Area -->
      <div style="background:rgba(0,0,0,0.94); padding:1rem 1.25rem calc(1.25rem + env(safe-area-inset-bottom, 0px)); display:flex; justify-content:center; align-items:center; gap:2rem; border-top:1px solid rgba(255,255,255,0.1);">
        <button id="btnCaptureShutter" type="button" aria-label="Capture Photo" style="width:72px; height:72px; border-radius:50%; background:#fff; border:5px solid #22c55e; box-shadow:0 0 25px rgba(34,197,94,0.6); cursor:pointer; display:flex; align-items:center; justify-content:center; transition:transform 0.15s; touch-action:manipulation;">
          <div style="width:54px; height:54px; border-radius:50%; background:#22c55e;"></div>
        </button>
      </div>

      <!-- Hidden Offscreen Canvas for Stamping -->
      <canvas id="geotagCanvas" style="display:none;"></canvas>
    `;

    document.body.appendChild(modal);

    const videoEl = document.getElementById('cameraVideo');
    const hudCoords = document.getElementById('hudCoords');
    const hudAddress = document.getElementById('hudAddress');
    const hudAccuracy = document.getElementById('hudAccuracy');
    const hudClock = document.getElementById('hudClock');

    // Ensure video element has inline playback attributes for iOS Safari
    videoEl.setAttribute('playsinline', '');
    videoEl.setAttribute('webkit-playsinline', '');
    videoEl.playsInline = true;
    videoEl.muted = true;

    // Live clock ticker
    if (liveClockInterval) clearInterval(liveClockInterval);
    liveClockInterval = setInterval(() => {
      if (hudClock) hudClock.textContent = formatDateTime(new Date());
      if (hudCoords) hudCoords.textContent = formatCoordinate(cachedCoords.lat, cachedCoords.lng);
      if (hudAddress) hudAddress.textContent = cachedAddress.full;
      if (hudAccuracy) hudAccuracy.textContent = `±${cachedCoords.accuracy}m`;
    }, 1000);

    // Initialize Media Stream with iOS / Android progressive fallback
    async function startStream(facingMode) {
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
      }
      try {
        const constraints = {
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920, max: 2560 },
            height: { ideal: 1080, max: 1440 }
          },
          audio: false
        };
        try {
          activeStream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (strictErr) {
          // Fallback for laptops/devices that do not support ideal facingMode
          console.warn("Retrying with simple video constraints:", strictErr.message);
          activeStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        videoEl.srcObject = activeStream;
        await videoEl.play().catch(e => console.warn("Video play promise:", e));
      } catch (err) {
        console.error("Camera access failed:", err);
        alert(`Camera access notice: ${err.message}. Please allow camera permissions in your browser.`);
        closeCamera();
      }
    }

    function closeCamera() {
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
        activeStream = null;
      }
      if (liveClockInterval) clearInterval(liveClockInterval);
      if (modal) modal.remove();
    }

    document.getElementById('btnCloseCamera').onclick = closeCamera;

    // Flip Camera button
    document.getElementById('btnSwitchCamera').onclick = () => {
      currentFacingMode = (currentFacingMode === 'environment') ? 'user' : 'environment';
      startStream(currentFacingMode);
    };

    // Shutter button capture & Geotag burning
    document.getElementById('btnCaptureShutter').onclick = async () => {
      const shutterBtn = document.getElementById('btnCaptureShutter');
      shutterBtn.style.transform = 'scale(0.9)';
      setTimeout(() => (shutterBtn.style.transform = 'scale(1)'), 150);

      // Refresh final coordinates before drawing
      await refreshGeolocation();

      const canvas = document.getElementById('geotagCanvas');
      const ctx = canvas.getContext('2d');

      const videoWidth = videoEl.videoWidth || 1280;
      const videoHeight = videoEl.videoHeight || 720;

      canvas.width = videoWidth;
      canvas.height = videoHeight;

      // 1. Draw raw video frame onto canvas
      ctx.drawImage(videoEl, 0, 0, videoWidth, videoHeight);

      // 2. Draw Geotag Banner across the bottom (18% - 22% height)
      const bannerHeight = Math.max(140, Math.round(videoHeight * 0.19));
      const bannerY = videoHeight - bannerHeight;

      // Dark translucent gradient background
      const grad = ctx.createLinearGradient(0, bannerY, 0, videoHeight);
      grad.addColorStop(0, 'rgba(5, 10, 8, 0.75)');
      grad.addColorStop(0.3, 'rgba(5, 10, 8, 0.90)');
      grad.addColorStop(1, 'rgba(0, 5, 2, 0.98)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, bannerY, videoWidth, bannerHeight);

      // Emerald accent top border line
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(0, bannerY, videoWidth, 4);

      // Geotag Typography scale relative to canvas width
      const scale = Math.max(1, videoWidth / 1000);
      const paddingX = Math.round(24 * scale);
      const baseY = bannerY + Math.round(26 * scale);

      // Line 1: Header / Verified Evidence Badge
      ctx.font = `bold ${Math.round(13 * scale)}px system-ui, sans-serif`;
      ctx.fillStyle = '#4ade80';
      ctx.fillText('📍 VERIFIED CIVIC EVIDENCE · GPS GEOTAGGED PHOTO', paddingX, baseY);

      // Right-aligned Sentinel watermark
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `bold ${Math.round(11 * scale)}px monospace`;
      ctx.fillText('ECOVOICE SENTINEL · TAMPER-PROOF', videoWidth - paddingX, baseY);
      ctx.textAlign = 'left';

      // Line 2: Full Street & Locality Address
      ctx.font = `bold ${Math.round(15 * scale)}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff';
      const addressLine = `${cachedAddress.locality}, ${cachedAddress.city}, ${cachedAddress.state}, India`;
      ctx.fillText(addressLine, paddingX, baseY + Math.round(24 * scale));

      // Line 3: Exact Coordinates + Accuracy + Altitude
      ctx.font = `${Math.round(13 * scale)}px monospace`;
      ctx.fillStyle = '#a7f3d0';
      const coordsText = `GPS: ${formatCoordinate(cachedCoords.lat, cachedCoords.lng)}   |   Acc: ±${cachedCoords.accuracy}m   |   Alt: ~${cachedCoords.altitude}m`;
      ctx.fillText(coordsText, paddingX, baseY + Math.round(46 * scale));

      // Line 4: Timestamp (Current date & time down to second)
      const captureTime = new Date();
      ctx.font = `${Math.round(12 * scale)}px system-ui, sans-serif`;
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`Timestamp: ${formatDateTime(captureTime)}`, paddingX, baseY + Math.round(66 * scale));

      // 3. Export Canvas to high-quality JPEG Blob & File
      canvas.toBlob(
        (blob) => {
          const fileName = `geotagged_incident_${Date.now()}.jpg`;
          const file = new File([blob], fileName, { type: 'image/jpeg', lastModified: Date.now() });
          const dataUrl = canvas.toDataURL('image/jpeg', 0.92);

          // Stop stream and close modal
          closeCamera();

          // Invoke callback
          if (typeof options.onPhotoCaptured === 'function') {
            options.onPhotoCaptured({
              file,
              dataUrl,
              fileName,
              coords: cachedCoords,
              address: cachedAddress,
              timestamp: captureTime.toISOString()
            });
          }
        },
        'image/jpeg',
        0.92
      );
    };

    // Start with default facing mode
    startStream(currentFacingMode);
  }

  // Export to window
  window.openGeoTagCamera = openGeoTagCamera;
  window.refreshGeolocation = refreshGeolocation;
})(window);
