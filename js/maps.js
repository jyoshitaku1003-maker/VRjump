// Google Maps / Street View utilities
const Maps = (() => {
  let apiKey = '';

  function setKey(key) { apiKey = key; }

  // Street View Static API — equirectangular panorama (stitched from tiles)
  // Returns the best available panorama URL for a lat/lng
  function streetViewPanoramaUrl(lat, lng, width = 4096, height = 2048) {
    const params = new URLSearchParams({
      size: `${width}x${height}`,
      location: `${lat},${lng}`,
      fov: 120,          // field of view per tile; 120 with heading gives ~360
      heading: 0,
      pitch: 0,
      key: apiKey,
      return_error_code: true,
    });
    return `https://maps.googleapis.com/maps/api/streetview?${params}`;
  }

  // Satellite static map (used at aerial altitude)
  function satelliteMapUrl(lat, lng, zoom = 16, size = '640x640') {
    const params = new URLSearchParams({
      center: `${lat},${lng}`,
      zoom,
      size,
      maptype: 'satellite',
      key: apiKey,
    });
    return `https://maps.googleapis.com/maps/api/staticmap?${params}`;
  }

  // Check if a street view panorama exists at location
  async function hasPanorama(lat, lng) {
    const url = `https://maps.googleapis.com/maps/api/streetview/metadata?location=${lat},${lng}&key=${apiKey}`;
    try {
      const res = await fetch(url);
      const data = await res.json();
      return data.status === 'OK';
    } catch {
      return false;
    }
  }

  // Build a proper equirectangular panorama by stitching Street View tiles
  // Returns a canvas data URL (or falls back to single-tile URL)
  async function buildEquirectPanorama(lat, lng) {
    const has = await hasPanorama(lat, lng);
    if (!has) return null;

    // We stitch 3 rows x 6 columns of 640x640 tiles to approximate equirect
    const cols = 6, rows = 2;
    const tileW = 640, tileH = 640;
    const canvas = document.createElement('canvas');
    canvas.width  = tileW * cols;
    canvas.height = tileH * rows;
    const ctx = canvas.getContext('2d');

    const pitches  = [45, -30];
    const headings = [0, 60, 120, 180, 240, 300];

    const loads = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const params = new URLSearchParams({
          size: `${tileW}x${tileH}`,
          location: `${lat},${lng}`,
          fov: 90,
          heading: headings[c],
          pitch: pitches[r],
          key: apiKey,
        });
        const url = `https://maps.googleapis.com/maps/api/streetview?${params}`;
        loads.push({ url, x: c * tileW, y: r * tileH });
      }
    }

    await Promise.all(loads.map(({ url, x, y }) =>
      new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload  = () => { ctx.drawImage(img, x, y, tileW, tileH); resolve(); };
        img.onerror = () => resolve();
        img.src = url;
      })
    ));

    return canvas.toDataURL('image/jpeg', 0.92);
  }

  return { setKey, streetViewPanoramaUrl, satelliteMapUrl, hasPanorama, buildEquirectPanorama };
})();
