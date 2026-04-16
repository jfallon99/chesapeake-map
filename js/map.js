/* ============================================================
   Chesapeake Bay: Sinking Land & Toxic Sites
   Leaflet map — map.js
   ============================================================ */

// ── Map init ──────────────────────────────────────────────────────────────────
const BAY_BOUNDS = L.latLngBounds(
  L.latLng(36.9, -77.8),   // SW — Hampton Roads / mouth of Bay
  L.latLng(39.7, -74.9)    // NE — upper Bay / Delaware shore
);

const map = L.map('map', {
  center: [38.3, -76.4],
  zoom: 8,
  minZoom: 7,
  maxZoom: 14,
  maxBounds: BAY_BOUNDS,
  maxBoundsViscosity: 1.0,   // hard lock — no elastic drag outside bounds
  zoomControl: false
});

L.control.zoom({ position: 'bottomright' }).addTo(map);

// ── Basemap ───────────────────────────────────────────────────────────────────
L.tileLayer(
  'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
  {
    attribution: '© <a href="https://carto.com/">CARTO</a> · © <a href="https://www.openstreetmap.org/">OpenStreetMap</a>',
    subdomains: 'abcd',
    maxZoom: 19
  }
).addTo(map);

// ── Layer groups ──────────────────────────────────────────────────────────────
const subsidenceGroup = L.layerGroup().addTo(map);
const gnssGroup       = L.layerGroup().addTo(map);
const nplGroup        = L.layerGroup().addTo(map);
const triGroup        = L.layerGroup().addTo(map);

// TRI uses marker clustering
const triCluster = L.markerClusterGroup({
  maxClusterRadius: 40,
  spiderfyOnMaxZoom: true,
  showCoverageOnHover: false,
  iconCreateFunction: function(cluster) {
    const count = cluster.getChildCount();
    const size = count < 10 ? 28 : count < 50 ? 34 : 40;
    return L.divIcon({
      html: `<div class="tri-cluster" style="width:${size}px;height:${size}px;line-height:${size}px">${count}</div>`,
      className: '',
      iconSize: [size, size]
    });
  }
});
triGroup.addLayer(triCluster);

// ── Colour helpers ────────────────────────────────────────────────────────────
// Subsidence heatmap: blue (slow) → white → red (fast sinking)
// VLM is negative for sinking. We display abs(vlm) when vlm < 0.
// Range: 0 to ~7 mm/yr

function subsidenceColour(vlmValue) {
  // vlmValue from kriging is negative for sinking; we colour by sinking intensity
  const rate = Math.max(0, -vlmValue);  // flip sign
  const t = Math.min(rate / 5.0, 1.0); // normalise 0–5+ mm/yr to 0–1
  // Palette: #2166ac (blue, 0) → #f7f7f7 (white, 0.5) → #d6604d → #a50026 (red, 1)
  if (t < 0.5) {
    const s = t * 2;
    return lerpColour([33, 102, 172], [247, 247, 247], s);
  } else {
    const s = (t - 0.5) * 2;
    return lerpColour([247, 247, 247], [165, 0, 38], s);
  }
}

function lerpColour(c1, c2, t) {
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * t);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * t);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * t);
  return `rgb(${r},${g},${b})`;
}

// Risk tier colours for NPL sites
const RISK_COLOUR = {
  CRITICAL: '#ff3b30',
  HIGH:     '#ff6b35',
  MODERATE: '#ffaa44'
};

function nplMarkerSize(tier) {
  return { CRITICAL: 14, HIGH: 11, MODERATE: 8 }[tier] || 8;
}

// TRI: colour by total releases (log scale)
function triColour(releasesLb) {
  if (!releasesLb || releasesLb <= 0) return '#ffd166';
  const t = Math.min(Math.log10(releasesLb + 1) / 6, 1.0); // log10 scale 0–1M lb
  return lerpColour([255, 220, 120], [255, 80, 20], t);
}

function triMarkerSize(releasesLb) {
  if (!releasesLb || releasesLb <= 0) return 5;
  return Math.min(5 + Math.log10(releasesLb + 1) * 1.5, 12);
}

// ── SVG triangle marker factory (NPL) ─────────────────────────────────────────
function triangleIcon(colour, size) {
  const s = size;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 14 14">
    <polygon points="7,1 13,13 1,13" fill="${colour}" stroke="#ffffff" stroke-width="1.2"/>
  </svg>`;
  return L.divIcon({
    html: svg,
    className: '',
    iconSize: [s, s],
    iconAnchor: [s / 2, s]
  });
}

// ── Popup builder ─────────────────────────────────────────────────────────────
function openSitePanel(props) {
  const panel     = document.getElementById('site-panel');
  const typeEl    = document.getElementById('panel-type');
  const nameEl    = document.getElementById('panel-name');
  const bodyEl    = document.getElementById('panel-body');

  const isNPL = props.type === 'NPL_Superfund';

  typeEl.textContent = isNPL ? '▲  HAZARDOUS WASTE SITE' : '●  CHEMICAL POLLUTER';
  typeEl.style.color = isNPL ? RISK_COLOUR[props.risk_tier] || '#ff6b35' : '#ffd166';
  nameEl.textContent = props.name;

  const stdYear  = props.standard_flood_year  > 2250 ? '>2250' : props.standard_flood_year;
  const adjYear  = props.adjusted_flood_year  > 2250 ? '>2250' : props.adjusted_flood_year;
  const accel    = props.acceleration_years;
  const subsRate = props.subsidence_mm_yr?.toFixed(2) ?? '—';
  const effRate  = props.effective_rate_mm_yr?.toFixed(2) ?? '—';
  const elev     = props.elevation_m?.toFixed(1) ?? '—';

  let floodRow = '';
  if (typeof props.standard_flood_year === 'number' && props.standard_flood_year <= 2250) {
    floodRow = `
      <div class="panel-flood-box">
        <div class="flood-row">
          <span class="flood-label">Standard flood year</span>
          <span class="flood-year standard">${stdYear}</span>
        </div>
        <div class="flood-row">
          <span class="flood-label">Adjusted for subsidence</span>
          <span class="flood-year adjusted">${adjYear}</span>
        </div>
        <div class="flood-accel">
          ${accel > 0 ? `⚠ ${accel} years sooner than standard projection` : 'Within standard projection range'}
        </div>
      </div>`;
  }

  let chemRow = '';
  if (!isNPL && props.chemicals && props.chemicals.length > 0) {
    const shown = props.chemicals.slice(0, 5).join(', ');
    const more  = props.chemicals.length > 5 ? ` +${props.chemicals.length - 5} more` : '';
    chemRow = `<div class="panel-row"><span class="panel-key">Chemicals</span><span class="panel-val">${shown}${more}</span></div>`;
  }
  let releasesRow = '';
  if (!isNPL && props.total_releases_lb) {
    releasesRow = `<div class="panel-row"><span class="panel-key">Total releases (2023)</span><span class="panel-val">${props.total_releases_lb.toLocaleString()} lb/yr</span></div>`;
  }

  let statusRow = '';
  if (isNPL && props.npl_status) {
    statusRow = `<div class="panel-row"><span class="panel-key">NPL status</span><span class="panel-val">${props.npl_status}</span></div>`;
  }

  let riskRow = '';
  if (isNPL && props.risk_tier) {
    riskRow = `<div class="panel-row"><span class="panel-key">Risk tier</span><span class="panel-val risk-${props.risk_tier.toLowerCase()}">${props.risk_tier}</span></div>`;
  }

  let epaLink = '';
  if (props.epa_url) {
    epaLink = `<a class="panel-epa-link" href="${props.epa_url}" target="_blank" rel="noopener">View EPA site record ↗</a>`;
  }

  bodyEl.innerHTML = `
    ${statusRow}
    ${riskRow}
    <div class="panel-row"><span class="panel-key">Location</span><span class="panel-val">${props.city || props.state || ''} · ${props.latitude?.toFixed(4)}, ${props.longitude?.toFixed(4)}</span></div>
    <div class="panel-row"><span class="panel-key">Elevation</span><span class="panel-val">${elev} m <span class="panel-src">(${props.elevation_source || ''})</span></span></div>
    <div class="panel-divider"></div>
    <div class="panel-row"><span class="panel-key">Land subsidence rate</span><span class="panel-val">${subsRate} mm/yr <span class="panel-src">(${props.subsidence_source || ''})</span></span></div>
    <div class="panel-row"><span class="panel-key">SLR + subsidence</span><span class="panel-val">${effRate} mm/yr effective</span></div>
    ${floodRow}
    ${chemRow}
    ${releasesRow}
    ${epaLink}
  `;

  panel.classList.remove('hidden');
}

document.getElementById('panel-close').addEventListener('click', () => {
  document.getElementById('site-panel').classList.add('hidden');
});

// ── Load GeoTIFF kriging raster ────────────────────────────────────────────────
fetch('data/subsidence_kriged_wgs84.tif')
  .then(r => r.arrayBuffer())
  .then(ab => parseGeoraster(ab))
  .then(georaster => {
    const rasterLayer = new GeoRasterLayer({
      georaster,
      opacity: 1.0,
      pixelValuesToColorFn: values => {
        const vlm = values[0];
        if (vlm === georaster.noDataValue || vlm == null) return null;
        const rate = Math.max(0, -vlm);   // mm/yr sinking (positive)
        if (rate < 0.5) return null;       // don't paint barely-sinking areas
        // Stretch our actual data range (0.8–2.8 mm/yr) to full colour spectrum
        const t = Math.min(Math.max((rate - 0.8) / 2.0, 0), 1.0);
        const opacity = 0.18 + t * 0.52;  // 0.18 (light) → 0.70 (heavy)
        const r = 255;
        const g = Math.round(160 * (1 - t)); // 160 → 0 (orange → crimson)
        const b = 0;
        return `rgba(${r},${g},${b},${opacity})`;
      },
      resolution: 256
    });
    subsidenceGroup.addLayer(rasterLayer);
  })
  .catch(err => {
    console.warn('Kriging raster not found — run QGIS scripts first.', err);
  });

// ── Load GNSS stations ────────────────────────────────────────────────────────
fetch('data/subsidence_stations.geojson')
  .then(r => r.json())
  .then(data => {
    data.features.forEach(f => {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      if (lng < -78.0) return;  // exclude far-western / Appalachian stations
      const subsRate = p.subsidence_mm_yr ?? 0;
      const colour = subsidenceColour(-(subsRate));  // pass as negative VLM
      const radius = 3 + subsRate * 1.5;
      const opacity = p.significant ? 1.0 : 0.4;

      const marker = L.circleMarker([lat, lng], {
        radius: Math.min(radius, 10),
        fillColor: colour,
        color: '#ffffff',
        weight: 0.8,
        opacity: opacity,
        fillOpacity: opacity * 0.9
      });

      marker.bindTooltip(
        `<strong>${p.station_id}</strong><br>${subsRate.toFixed(2)} mm/yr sinking${p.significant ? '' : '<br><em>statistically insignificant</em>'}`,
        { className: 'gnss-tooltip', direction: 'top' }
      );

      gnssGroup.addLayer(marker);
    });
  })
  .catch(err => console.warn('GNSS stations not loaded:', err));

// ── Load NPL Superfund sites ──────────────────────────────────────────────────
fetch('data/superfund_chesapeake.geojson')
  .then(r => r.json())
  .then(data => {
    // Sort so CRITICAL renders on top
    const sorted = [...data.features].sort((a, b) => {
      const order = { CRITICAL: 3, HIGH: 2, MODERATE: 1 };
      return (order[a.properties.risk_tier] || 0) - (order[b.properties.risk_tier] || 0);
    });

    sorted.forEach(f => {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const colour = RISK_COLOUR[p.risk_tier] || '#ffaa44';
      const size   = nplMarkerSize(p.risk_tier);

      const marker = L.marker([lat, lng], {
        icon: triangleIcon(colour, size),
        zIndexOffset: { CRITICAL: 1000, HIGH: 500, MODERATE: 0 }[p.risk_tier] || 0
      });

      marker.on('click', () => openSitePanel(p));
      nplGroup.addLayer(marker);
    });
  })
  .catch(err => console.warn('NPL sites not loaded:', err));

// ── Load TRI facilities ────────────────────────────────────────────────────────
fetch('data/tri_chesapeake.geojson')
  .then(r => r.json())
  .then(data => {
    data.features.forEach(f => {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      if (lng < -78.0) return;  // focus on coastal Bay watershed
      const colour = triColour(p.total_releases_lb);
      const radius = triMarkerSize(p.total_releases_lb);

      const marker = L.circleMarker([lat, lng], {
        radius,
        fillColor: colour,
        color: 'rgba(255,255,255,0.4)',
        weight: 0.6,
        fillOpacity: 0.8
      });

      marker.on('click', () => openSitePanel(p));
      triCluster.addLayer(marker);
    });
  })
  .catch(err => console.warn('TRI facilities not loaded:', err));

// ── Load bay boundary ─────────────────────────────────────────────────────────
fetch('data/bay_boundary.geojson')
  .then(r => r.json())
  .then(data => {
    L.geoJSON(data, {
      style: {
        color: '#4a9eff',
        weight: 1.5,
        opacity: 0.3,
        fillOpacity: 0
      }
    }).addTo(map);
  })
  .catch(err => console.warn('Bay boundary not loaded:', err));

// ── Layer toggles ─────────────────────────────────────────────────────────────
function wireToggle(id, group) {
  document.getElementById(id).addEventListener('change', function() {
    if (this.checked) map.addLayer(group);
    else map.removeLayer(group);
  });
}

wireToggle('toggle-subsidence', subsidenceGroup);
wireToggle('toggle-gnss', gnssGroup);
wireToggle('toggle-npl', nplGroup);
wireToggle('toggle-tri', triGroup);
