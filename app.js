// Global Variables
let map;
let routesData = [];
let poisData = [];
let allUniqueStops = [];
let userCoords = null;
let userMarker = null;

// Selected Coordinates
let startCoords = null;
let destCoords = null;
let startLocationName = "";
let destLocationName = "";

// Pin mode: null = off, 'start' = pinning start, 'dest' = pinning destination
let pinMode = null;

// Departure day type: 'weekday' or 'weekend'
let departureDayType = 'weekday';

// Leaflet Layer Groups
let poiLayerGroup;
let routeLayerGroup;
let stopsLayerGroup;

// Color system for transit lines
const LINE_COLORS = {
  'L1': '#3b82f6',    // Blue
  'L2': '#f59e0b',    // Orange/Amber
  'L3A': '#10b981',   // Emerald Green
  'L5': '#8b5cf6',    // Purple
  'L7': '#ec4899',    // Pink
  'L7A': '#06b6d4',   // Cyan
  'L8': '#ef4444',    // Red
  'L10A': '#eab308',  // Yellow
  'L10B': '#f97316',  // Dark Orange
  'L10C': '#14b8a6',  // Teal
  'L11': '#6366f1',   // Indigo
  'L900': '#a855f7'   // Purple-blue
};
const COLOR_PALETTE = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#06b6d4', '#ef4444', '#eab308', '#f97316', '#14b8a6', '#6366f1', '#a855f7'];

// Routing Configuration
const WALKING_SPEED_M_PER_MIN = 83.3; // 5 km/h
const BUS_SPEED_M_PER_MIN = 416.6;   // 25 km/h
const TRANSFER_BUFFER_MIN = 2;       // 2 minutes minimum to catch a transfer
const MAX_WALK_TO_BUS_STOP_METERS = 3000; // Max walking distance to a stop

// Initialize Application
document.addEventListener("DOMContentLoaded", () => {
  initMap();
  loadData();
  setupEventListeners();
  initBottomSheet();
  initDepartureTime();

  // Register Service Worker for PWA
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js')
        .then(reg => console.log('Service Worker registered successfully:', reg.scope))
        .catch(err => console.error('Service Worker registration failed:', err));
    });
  }
});

// 1. Map Initialization
function initMap() {
  // Center map on Aruba
  map = L.map('map', {
    zoomControl: false,
    attributionControl: false
  }).setView([12.520, -70.015], 12);

  // Add dark styled tile layer (or standard OSM)
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager_labels_under/{z}/{x}/{y}{r}.png', {
    maxZoom: 19,
  }).addTo(map);
  
  // Custom Zoom Control at the top-right
  L.control.zoom({
    position: 'topright'
  }).addTo(map);

  // Initialize Layer Groups
  poiLayerGroup = L.layerGroup().addTo(map);
  routeLayerGroup = L.layerGroup().addTo(map);
  stopsLayerGroup = L.layerGroup().addTo(map);

  map.on('zoomend', () => {
    updateStopsVisibility();
  });

  // Create floating Pin Mode button
  const pinBtn = document.createElement('div');
  pinBtn.id = 'pin-mode-btn';
  pinBtn.innerHTML = `
    <div id="pin-mode-inner">
      <i class="fa-solid fa-map-pin" id="pin-mode-icon"></i>
      <span id="pin-mode-label">Pin on Map</span>
    </div>
  `;
  document.getElementById('app-container').appendChild(pinBtn);

  pinBtn.addEventListener('click', () => {
    if (pinMode === null) {
      // Start pinning start location
      setPinMode('start');
    } else if (pinMode === 'start') {
      // Switch to dest mode
      setPinMode('dest');
    } else {
      // Turn off
      setPinMode(null);
    }
  });

  // Watch User Geolocation
  let geoSuccess = false;
  
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        userCoords = { lat, lon };
        updateUserMarker(lat, lon);
        geoSuccess = true;
      },
      (error) => {
        console.warn("Geolocation watchPosition error:", error);
        handleGeoFallback();
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
    );
    
    setTimeout(() => {
      if (!geoSuccess) {
        handleGeoFallback();
      }
    }, 3000);
  } else {
    console.warn("Geolocation API not supported in this browser context (likely insecure HTTP).");
    handleGeoFallback();
  }

  // Map click listener to pin locations
  map.on('click', (e) => {
    if (pinMode === null) return; // Only act if pin mode is active

    const lat = e.latlng.lat;
    const lon = e.latlng.lng;
    
    if (pinMode === 'start') {
      startCoords = { lat, lon };
      startLocationName = "Pinned Location";
      document.getElementById("start-input").value = "Pinned Location";
      
      // Remove existing start pin markers (keep dest pins)
      const existingPins = document.querySelectorAll('.custom-route-pin.start-pin');
      existingPins.forEach(p => p._leafletMarker && map.removeLayer(p._leafletMarker));

      // Add start pin marker
      const startMarker = L.marker([lat, lon], {
        icon: L.divIcon({
          html: `<div class="route-marker-pin start-pin"><i class="fa-solid fa-location-dot"></i></div>`,
          className: 'custom-route-pin',
          iconSize: [32, 32],
          iconAnchor: [16, 16]
        })
      }).addTo(routeLayerGroup);
      
      showToast("✅ Start pinned! Now tap \"Pin Destination\" to set your endpoint.");
      setPinMode('dest'); // Auto-advance to dest mode

    } else if (pinMode === 'dest') {
      destCoords = { lat, lon };
      destLocationName = "Pinned Location";
      document.getElementById("dest-input").value = "Pinned Location";

      // Add destination pin marker
      L.marker([lat, lon], {
        icon: L.divIcon({
          html: `<div class="route-marker-pin dest-pin"><i class="fa-solid fa-flag-checkered"></i></div>`,
          className: 'custom-route-pin',
          iconSize: [32, 32],
          iconAnchor: [16, 16]
        })
      }).addTo(routeLayerGroup);

      setPinMode(null); // Turn off after pinning destination
      calculateAndDisplayRoute();
    }
  });
}

// Set the pin mode and update the button UI
function setPinMode(mode) {
  pinMode = mode;
  const btn = document.getElementById('pin-mode-btn');
  const icon = document.getElementById('pin-mode-icon');
  const label = document.getElementById('pin-mode-label');
  const mapEl = document.getElementById('map');
  
  if (!btn) return;

  if (mode === 'start') {
    btn.className = 'pin-mode-start';
    icon.className = 'fa-solid fa-location-dot';
    label.textContent = 'Tap to set Start';
    mapEl.style.cursor = 'crosshair';
  } else if (mode === 'dest') {
    btn.className = 'pin-mode-dest';
    icon.className = 'fa-solid fa-flag-checkered';
    label.textContent = 'Tap to set Destination';
    mapEl.style.cursor = 'crosshair';
  } else {
    btn.className = '';
    icon.className = 'fa-solid fa-map-pin';
    label.textContent = 'Pin on Map';
    mapEl.style.cursor = '';
  }
}

// Geolocation fallback for insecure contexts
function handleGeoFallback() {
  if (userCoords === null) {
    // Default mock coordinates in Aruba (Oranjestad Bus Station)
    const mockLat = 12.520987;
    const mockLon = -70.040299;
    userCoords = { lat: mockLat, lon: mockLon };
    updateUserMarker(mockLat, mockLon);
    showToast("GPS requires HTTPS. Simulating position in Oranjestad.");
  }
}

// Show a beautiful toast notification
function showToast(message) {
  let toast = document.getElementById("app-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "app-toast";
    toast.style.position = "absolute";
    toast.style.top = "20px";
    toast.style.left = "50%";
    toast.style.transform = "translateX(-50%)";
    toast.style.zIndex = "1000";
    toast.style.background = "rgba(22, 27, 46, 0.9)";
    toast.style.backdropFilter = "blur(10px)";
    toast.style.border = "1px solid rgba(16, 185, 129, 0.4)";
    toast.style.color = "#ffffff";
    toast.style.padding = "10px 20px";
    toast.style.borderRadius = "20px";
    toast.style.fontSize = "13px";
    toast.style.fontWeight = "600";
    toast.style.boxShadow = "0 4px 15px rgba(0,0,0,0.5)";
    toast.style.pointerEvents = "none";
    toast.style.transition = "opacity 0.5s ease";
    toast.style.display = "flex";
    toast.style.alignItems = "center";
    toast.style.gap = "8px";
    document.body.appendChild(toast);
  }
  
  toast.innerHTML = `<i class="fa-solid fa-circle-info" style="color: #10b981;"></i> ${message}`;
  toast.style.opacity = "1";
  
  setTimeout(() => {
    toast.style.opacity = "0";
  }, 5000);
}

// Initialize Departure Time Input to current time + set initial day toggle
function initDepartureTime() {
  const now = new Date();
  const hrs = now.getHours().toString().padStart(2, '0');
  const mins = now.getMinutes().toString().padStart(2, '0');
  document.getElementById("dep-time-input").value = `${hrs}:${mins}`;
  
  // 0=Sun, 1=Mon...6=Sat
  const dow = now.getDay();
  const isWeekend = (dow === 0 || dow === 6);
  setDayType(isWeekend ? 'weekend' : 'weekday');
}

// Set the active day type and update button UI
function setDayType(dayType) {
  departureDayType = dayType;
  document.querySelectorAll('.day-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.day === dayType);
  });
}

// Determine if a schedule applies to the given day type.
// Handles labels: 'Monday - Friday', 'Saturday - Sunday', 'Monday - Sunday',
// and direction-based labels like 'Departing from Oranjestad' (treated as all-day).
function scheduleMatchesDay(schedule, dayType) {
  const days = (schedule.days || '').toLowerCase().trim();
  
  if (!days || days === '' || days.includes('monday - sunday')) {
    return true; // Runs every day
  }
  if (days.includes('monday - friday') || days.includes('weekday')) {
    return dayType === 'weekday';
  }
  if (days.includes('saturday - sunday') || days.includes('weekend')) {
    return dayType === 'weekend';
  }
  // Direction-based labels (e.g. 'departing from oranjestad') — no day info,
  // treat as all-day (both weekday and weekend)
  if (days.startsWith('departing from') || days.startsWith('station')) {
    return true;
  }
  // Unknown format — include it to be safe
  return true;
}

// 2. User Location Marker
function updateUserMarker(lat, lon) {
  const blueDotHtml = `<div class="blue-dot-wrapper">
    <div class="blue-dot-pulse"></div>
    <div class="blue-dot-core"></div>
  </div>`;
  
  const customIcon = L.divIcon({
    html: blueDotHtml,
    className: 'custom-blue-dot-icon',
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });

  if (userMarker) {
    userMarker.setLatLng([lat, lon]);
  } else {
    userMarker = L.marker([lat, lon], { icon: customIcon }).addTo(map);
  }
}

// 3. Load Scraped Data
async function loadData() {
  try {
    const [routesRes, poisRes] = await Promise.all([
      fetch('routes_data.json'),
      fetch('pois.json')
    ]);

    routesData = await routesRes.json();
    poisData = await poisRes.json();

    // Extract unique stops
    let seenStops = new Set();
    routesData.forEach(route => {
      route.stops.forEach(stop => {
        let key = `${stop.lat.toFixed(5)},${stop.lon.toFixed(5)}`;
        if (!seenStops.has(key)) {
          seenStops.add(key);
          allUniqueStops.push(stop);
        }
      });
    });

    console.log(`Loaded ${routesData.length} routes, ${allUniqueStops.length} unique stops and ${poisData.length} POIs.`);
    
    // Add POIs to map
    renderPOIs("all");
    updateStopsVisibility();
    
    // Initialize Autocomplete lists
    setupAutocomplete();
  } catch (err) {
    console.error("Error loading transit or POI data:", err);
  }
}

// 4. Setup Event Listeners
function setupEventListeners() {
  // Find Route button click
  document.getElementById("find-route-btn").addEventListener("click", () => {
    calculateAndDisplayRoute();
  });

  // Clear button click
  document.getElementById("clear-route-btn").addEventListener("click", () => {
    clearRoute();
    setPinMode(null);
  });

  // Set Now button click
  document.getElementById("set-now-btn").addEventListener("click", () => {
    initDepartureTime();
  });

  // Day type toggle buttons
  document.querySelectorAll('.day-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setDayType(btn.dataset.day);
    });
  });

  // Geolocation button click
  document.getElementById("use-location-btn").addEventListener("click", () => {
    if (userCoords) {
      startCoords = userCoords;
      startLocationName = "Current Location";
      document.getElementById("start-input").value = "Current Location";
      map.setView([userCoords.lat, userCoords.lon], 15);
    } else {
      alert("Unable to fetch your current location. Please make sure location access is enabled.");
    }
  });

  // Category filter buttons
  const catButtons = document.querySelectorAll(".category-btn");
  catButtons.forEach(btn => {
    btn.addEventListener("click", (e) => {
      catButtons.forEach(b => b.classList.remove("active"));
      const target = e.currentTarget;
      target.classList.add("active");
      renderPOIs(target.dataset.category);
    });
  });
}

// 5. Render POIs as map markers
function renderPOIs(category) {
  poiLayerGroup.clearLayers();

  const filtered = category === "all" 
    ? poisData 
    : poisData.filter(poi => poi.category === category);

  filtered.forEach(poi => {
    let iconClass = "fa-location-dot";
    let color = "#2991d6"; // default blue

    if (poi.category === "beach") {
      iconClass = "fa-umbrella-beach";
      color = "#f59e0b"; // gold
    } else if (poi.category === "landmark") {
      iconClass = "fa-monument";
      color = "#10b981"; // emerald
    } else if (poi.category === "shop") {
      iconClass = "fa-cart-shopping";
      color = "#8b5cf6"; // purple
    } else if (poi.category === "restaurant") {
      iconClass = "fa-utensils";
      color = "#ef4444"; // red
    }

    const htmlIcon = `<div class="poi-marker-icon" style="background-color: ${color};">
      <i class="fa-solid ${iconClass}"></i>
    </div>`;

    const markerIcon = L.divIcon({
      html: htmlIcon,
      className: 'custom-poi-marker',
      iconSize: [30, 30],
      iconAnchor: [15, 15]
    });

    const marker = L.marker([poi.lat, poi.lon], { icon: markerIcon });
    
    // Popup Content
    const popupHtml = `
      <div class="popup-title">${poi.name}</div>
      <div class="popup-category">${poi.category}</div>
      <div class="popup-details">
        ${poi.tags.opening_hours ? `<div><i class="fa-regular fa-clock"></i> ${poi.tags.opening_hours}</div>` : ''}
        ${poi.tags.website ? `<div><i class="fa-solid fa-earth-americas"></i> <a href="${poi.tags.website}" target="_blank">Website</a></div>` : ''}
      </div>
      <button class="popup-route-btn" onclick="setDestinationFromPopup(${poi.lat}, ${poi.lon}, '${poi.name.replace(/'/g, "\\'")}')">
        <i class="fa-solid fa-route"></i> Set as Destination
      </button>
    `;
    
    marker.bindPopup(popupHtml);
    marker.bindTooltip(poi.name, {
      direction: 'top',
      offset: [0, -10],
      className: 'custom-poi-tooltip'
    });
    poiLayerGroup.addLayer(marker);
  });
}

// Render generic bus stops when zooming in to avoid cluttering
function updateStopsVisibility() {
  stopsLayerGroup.clearLayers();
  
  // Only show stops when zoomed in (zoom level >= 14)
  if (map.getZoom() >= 14) {
    allUniqueStops.forEach(stop => {
      L.circleMarker([stop.lat, stop.lon], {
        radius: 6,
        fillColor: '#9ca3af', // Subtle gray
        color: '#4b5563',
        weight: 1.5,
        fillOpacity: 0.8
      })
      .bindPopup(getStopPopupContent(stop.name, stop.lat, stop.lon))
      .addTo(stopsLayerGroup);
    });
  }
}

// Generate rich popup content detailing passing lines and estimated time lists
function getStopPopupContent(stopName, lat, lon) {
  let linesPassing = [];
  
  routesData.forEach(route => {
    route.paths.forEach((path, pathIdx) => {
      // Match by coordinates only (within ~50m). Name-only matching is unreliable
      // because generic names like "Bus Stop" appear at many different locations.
      let stopIdx = path.stops.findIndex(s =>
        Math.abs(s.lat - lat) < 0.0005 && Math.abs(s.lon - lon) < 0.0005
      );
      
      if (stopIdx !== -1) {
        let pathStop = path.stops[stopIdx];
        let offset = pathStop.time_offset_minutes;
        
        let passingTimes = [];
        // Only use schedules that match today's day type
        route.schedules
          .filter(s => scheduleMatchesDay(s, departureDayType))
          .forEach(schedule => {
            schedule.times.forEach(timeStr => {
              let [h, m] = timeStr.split(':').map(Number);
              let passingMins = h * 60 + m + offset;
              passingTimes.push(formatTime(passingMins));
            });
          });
        
        passingTimes = [...new Set(passingTimes)].sort();
        
        linesPassing.push({
          routeName: route.name,
          routeSlug: route.slug,
          pathIdx: pathIdx,
          passingTimes: passingTimes
        });
      }
    });
  });
  
  let html = `
    <div class="stop-popup" style="font-family: 'Outfit', sans-serif; min-width: 200px; max-width: 260px;">
      <div style="font-size: 13px; font-weight: 700; color: #fff; margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
        <i class="fa-solid fa-bus" style="color: var(--accent-color);"></i> ${stopName}
      </div>
      <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 600; margin-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 3px;">
        Passing Lines & Times
      </div>
      <div style="max-height: 160px; overflow-y: auto; padding-right: 4px;">
  `;
  
  if (linesPassing.length === 0) {
    html += `<div style="font-size: 11px; color: var(--text-muted);">No scheduled lines passing here.</div>`;
  } else {
    linesPassing.forEach(lp => {
      let shortLine = lp.routeName.split(" ")[0];
      html += `
        <div style="margin-bottom: 8px; border-bottom: 1px dashed rgba(255,255,255,0.04); padding-bottom: 6px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <span class="bus-pill" style="font-size: 9px; padding: 1px 5px; margin: 0;">${shortLine}</span>
            <button class="view-route-link" onclick="showSingleRoute('${lp.routeSlug}', ${lp.pathIdx})" style="background: none; border: none; color: var(--accent-green); font-family: inherit; font-size: 11px; font-weight: 600; cursor: pointer; padding: 0; display: flex; align-items: center; gap: 4px;">
              <i class="fa-solid fa-map-location-dot"></i> View Route
            </button>
          </div>
          <div style="font-size: 10px; color: var(--text-secondary); line-height: 1.3; max-height: 40px; overflow-y: auto;">
            ${lp.passingTimes.join(", ") || "No departures"}
          </div>
        </div>
      `;
    });
  }
  
  html += `</div></div>`;
  return html;
}

// Global viewer to highlight a single route on the map
window.showSingleRoute = function(routeSlug, pathIdx) {
  map.closePopup();
  
  const route = routesData.find(r => r.slug === routeSlug);
  if (!route || !route.paths || !route.paths[pathIdx]) return;
  
  const path = route.paths[pathIdx];
  
  // Clear any existing route layers
  routeLayerGroup.clearLayers();
  
  // Draw the entire LineString path coordinates
  const busLine = L.polyline(path.coordinates, {
    color: '#2991d6',
    weight: 6,
    opacity: 0.95
  }).addTo(routeLayerGroup);
  
  // Place markers at all stops along this route path
  path.stops.forEach((stop, index) => {
    const isTerminus = index === 0 || index === path.stops.length - 1;
    let color = isTerminus ? '#10b981' : '#2991d6';
    let radius = isTerminus ? 8 : 5;
    
    L.circleMarker([stop.lat, stop.lon], {
      radius: radius,
      fillColor: '#ffffff',
      color: color,
      weight: 2,
      fillOpacity: 1
    })
    .bindPopup(`
      <div style="font-family: 'Outfit', sans-serif;">
        <b style="color: #0e111d; font-size: 13px;">${stop.name}</b><br>
        <span style="color: #2991d6; font-size: 11px; font-weight: 500;">
          Time Offset: +${stop.time_offset_minutes} mins
        </span>
      </div>
    `)
    .addTo(routeLayerGroup);
  });
  
  // Zoom to fit the entire route shape
  if (path.coordinates.length > 0) {
    map.fitBounds(busLine.getBounds(), { padding: [50, 50] });
  }
  
  // Update Results panel details
  const totalOffset = path.stops[path.stops.length - 1].time_offset_minutes;
  document.getElementById("route-duration").innerText = `${totalOffset} min`;
  
  // Calculate total path distance
  let totalDist = 0;
  for (let i = 0; i < path.coordinates.length - 1; i++) {
    totalDist += haversine(path.coordinates[i][0], path.coordinates[i][1], path.coordinates[i+1][0], path.coordinates[i+1][1]);
  }
  document.getElementById("route-distance").innerText = `${(totalDist / 1000).toFixed(1)} km`;
  
  document.getElementById("route-summary-text").innerHTML = `
    <strong>Line View:</strong> ${route.name}<br>
    <small style="color: var(--text-muted);">Direction: ${path.name || "Default"}</small><br>
    <a href="https://arubus.com/routes-schedules-new/${route.slug}/" target="_blank" class="original-schedule-link" style="color: var(--accent-color); text-decoration: none; font-size: 11px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; margin-top: 6px;">
      <i class="fa-solid fa-arrow-up-right-from-square"></i> Original Arubus Page / PDF Schedule
    </a>
  `;
  
  // Populated timeline listing all stops sequentially
  const timelineEl = document.getElementById("directions-timeline");
  timelineEl.innerHTML = "";
  
  path.stops.forEach((stop, index) => {
    const isStart = index === 0;
    const isEnd = index === path.stops.length - 1;
    let type = "walk";
    let icon = '<i class="fa-solid fa-bus"></i>';
    let title = stop.name;
    
    if (isStart) {
      type = "start";
      icon = '<i class="fa-solid fa-play"></i>';
      title = `Start Terminus: ${stop.name}`;
    } else if (isEnd) {
      type = "end";
      icon = '<i class="fa-solid fa-flag-checkered"></i>';
      title = `End Terminus: ${stop.name}`;
    }
    
    addTimelineStep(
      timelineEl,
      type,
      title,
      `Passing offset: +${stop.time_offset_minutes} mins`,
      `+${stop.time_offset_minutes}m`
    );
  });
  
  // Reveal details panel
  document.getElementById("route-details").classList.remove("hidden");
  
  // Expand bottom drawer
  const sheet = document.getElementById("bottom-sheet");
  sheet.classList.remove("collapsed");
  sheet.classList.add("expanded");
};

// Set destination directly from map popup
window.setDestinationFromPopup = function(lat, lon, name) {
  destCoords = { lat, lon };
  destLocationName = name;
  document.getElementById("dest-input").value = name;
  map.closePopup();
  calculateAndDisplayRoute();
};

// 6. Autocomplete Setup
function setupAutocomplete() {
  const startInput = document.getElementById("start-input");
  const destInput = document.getElementById("dest-input");
  const startList = document.getElementById("start-autocomplete");
  const destList = document.getElementById("dest-autocomplete");

  setupAutocompleteInput(startInput, startList, (coords, name) => {
    startCoords = coords;
    startLocationName = name;
  });

  setupAutocompleteInput(destInput, destList, (coords, name) => {
    destCoords = coords;
    destLocationName = name;
  });

  // Hide autocomplete lists when clicking outside
  document.addEventListener("click", (e) => {
    if (!e.target.closest('.input-group')) {
      startList.style.display = 'none';
      destList.style.display = 'none';
    }
  });
}

function setupAutocompleteInput(input, listEl, selectCallback) {
  input.addEventListener("input", (e) => {
    const val = e.target.value.toLowerCase().trim();
    if (!val) {
      listEl.style.display = 'none';
      return;
    }

    // Accumulate suggestions (Unique stop names and POI names)
    const suggestions = [];

    // 1. Search POIs
    poisData.forEach(poi => {
      if (poi.name.toLowerCase().includes(val)) {
        suggestions.push({
          name: poi.name,
          category: poi.category,
          coords: { lat: poi.lat, lon: poi.lon },
          icon: getCategoryIcon(poi.category)
        });
      }
    });

    // 2. Search Bus Stops
    const addedStops = new Set();
    routesData.forEach(route => {
      route.stops.forEach(stop => {
        const lowerName = stop.name.toLowerCase();
        if (lowerName.includes(val) && !addedStops.has(lowerName)) {
          addedStops.add(lowerName);
          suggestions.push({
            name: stop.name,
            category: "bus_stop",
            coords: { lat: stop.lat, lon: stop.lon },
            icon: "fa-solid fa-bus"
          });
        }
      });
    });

    // Sort and limit results to 6
    const limited = suggestions.slice(0, 6);

    if (limited.length === 0) {
      listEl.style.display = 'none';
      return;
    }

    listEl.innerHTML = "";
    limited.forEach(sug => {
      const div = document.createElement("div");
      div.className = "autocomplete-item";
      div.innerHTML = `<i class="${sug.icon}"></i> <span>${sug.name} <small style="color: var(--text-muted);">(${sug.category.replace('_', ' ')})</small></span>`;
      div.addEventListener("click", () => {
        input.value = sug.name;
        selectCallback(sug.coords, sug.name);
        listEl.style.display = 'none';
      });
      listEl.appendChild(div);
    });

    listEl.style.display = 'block';
  });
}

function getCategoryIcon(cat) {
  switch(cat) {
    case 'beach': return 'fa-solid fa-umbrella-beach';
    case 'landmark': return 'fa-solid fa-monument';
    case 'shop': return 'fa-solid fa-cart-shopping';
    case 'restaurant': return 'fa-solid fa-utensils';
    default: return 'fa-solid fa-location-dot';
  }
}

// 7. Haversine Formula for Distance (meters)
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

// 8. Priority Queue (Min Heap) for Dijkstra
class MinHeap {
  constructor() {
    this.heap = [];
  }
  push(val) {
    this.heap.push(val);
    this.bubbleUp(this.heap.length - 1);
  }
  pop() {
    if (this.heap.length === 0) return null;
    const min = this.heap[0];
    const end = this.heap.pop();
    if (this.heap.length > 0) {
      this.heap[0] = end;
      this.sinkDown(0);
    }
    return min;
  }
  size() {
    return this.heap.length;
  }
  bubbleUp(idx) {
    while (idx > 0) {
      let parentIdx = Math.floor((idx - 1) / 2);
      if (this.heap[idx].time >= this.heap[parentIdx].time) break;
      let temp = this.heap[idx];
      this.heap[idx] = this.heap[parentIdx];
      this.heap[parentIdx] = temp;
      idx = parentIdx;
    }
  }
  sinkDown(idx) {
    const length = this.heap.length;
    const element = this.heap[idx];
    while (true) {
      let leftChildIdx = 2 * idx + 1;
      let rightChildIdx = 2 * idx + 2;
      let leftChild, rightChild;
      let swap = null;

      if (leftChildIdx < length) {
        leftChild = this.heap[leftChildIdx];
        if (leftChild.time < element.time) {
          swap = leftChildIdx;
        }
      }
      if (rightChildIdx < length) {
        rightChild = this.heap[rightChildIdx];
        if (
          (swap === null && rightChild.time < element.time) ||
          (swap !== null && rightChild.time < leftChild.time)
        ) {
          swap = rightChildIdx;
        }
      }
      if (swap === null) break;
      this.heap[idx] = this.heap[swap];
      this.heap[swap] = element;
      idx = swap;
    }
  }
}

// Multi-modal Routing Engine (Dijkstra)
function findBestTransitRoute(start, dest, startTimeMins, routes, dayType) {
  // Default to current day if not provided
  if (!dayType) dayType = departureDayType;
  let q = new MinHeap();
  
  // Track visited nodes with the minimum arrival time to prevent redundant expansions
  let minArrivalTime = new Map();
  
  const getStopId = (name, lat, lon) => `${name.toLowerCase()}_${lat.toFixed(5)},${lon.toFixed(5)}`;

  // Start Node
  const startState = {
    node: "Start",
    lat: start.lat,
    lon: start.lon,
    time: startTimeMins,
    mode: "walk",
    line: "Walking",
    stopsTravelled: 0,
    parent: null
  };
  
  q.push(startState);
  minArrivalTime.set("start", startTimeMins);

  let finalState = null;
  let iterations = 0;

  while (q.size() > 0) {
    iterations++;
    if (iterations > 15000) { // Safety break
      console.warn("Routing iterations limit reached.");
      break;
    }

    let curr = q.pop();

    let nodeId = curr.node === "Start" ? "start" : 
                 curr.node === "Destination" ? "destination" : 
                 getStopId(curr.node, curr.lat, curr.lon);

    // If we've already found a better or equal time for this node, skip
    if (minArrivalTime.has(nodeId) && minArrivalTime.get(nodeId) < curr.time) {
      continue;
    }

    // Goal reached
    if (curr.node === "Destination") {
      finalState = curr;
      break;
    }

    // 1. Direct walk from current position to Destination
    let distToDest = haversine(curr.lat, curr.lon, dest.lat, dest.lon);
    if ((curr.node === "Start" && distToDest < 3000) || (curr.node !== "Start" && distToDest < 3000)) {
      let walkTime = distToDest / WALKING_SPEED_M_PER_MIN;
      let nextTime = curr.time + walkTime;
      
      let bestDestTime = minArrivalTime.get("destination") || Infinity;
      if (nextTime < bestDestTime) {
        minArrivalTime.set("destination", nextTime);
        q.push({
          node: "Destination",
          lat: dest.lat,
          lon: dest.lon,
          time: nextTime,
          mode: "walk",
          line: "Walking",
          stopsTravelled: 0,
          parent: curr
        });
      }
    }

    // 2. If at Start, walk to all nearby bus stops (within 1.2km)
    if (curr.node === "Start") {
      routes.forEach(route => {
        route.stops.forEach(stop => {
          let dist = haversine(curr.lat, curr.lon, stop.lat, stop.lon);
          if (dist < MAX_WALK_TO_BUS_STOP_METERS) {
            let walkTime = dist / WALKING_SPEED_M_PER_MIN;
            let nextTime = curr.time + walkTime;
            let targetId = getStopId(stop.name, stop.lat, stop.lon);
            
            let bestTime = minArrivalTime.get(targetId) || Infinity;
            if (nextTime < bestTime) {
              minArrivalTime.set(targetId, nextTime);
              q.push({
                node: stop.name,
                lat: stop.lat,
                lon: stop.lon,
                time: nextTime,
                mode: "walk",
                line: "Walking",
                stopsTravelled: 0,
                parent: curr
              });
            }
          }
        });
      });
    }

    // 3. Boarding buses (if we are at a bus stop)
    if (curr.node !== "Start" && curr.node !== "Destination") {
      routes.forEach(route => {
        route.paths.forEach(path => {
          // Match by coordinates only (within ~50m). Name-only matching is unreliable
          // because generic stop names like "Bus Stop" appear at many different locations.
          let stopIdx = path.stops.findIndex(s =>
            Math.abs(s.lat - curr.lat) < 0.0005 && Math.abs(s.lon - curr.lon) < 0.0005
          );
          
          if (stopIdx !== -1) {
            let boardStop = path.stops[stopIdx];
            let offsetAtBoard = boardStop.time_offset_minutes;
            
            // Find next departure for this route direction, filtering by day type
            route.schedules
              .filter(s => scheduleMatchesDay(s, dayType))
              .forEach(schedule => {
              schedule.times.forEach(timeStr => {
                let [h, m] = timeStr.split(':').map(Number);
                let tTerminus = h * 60 + m;
                let tStopBoard = tTerminus + offsetAtBoard;
                
                // Next bus leaves stop after current arrival time + buffer
                if (tStopBoard >= curr.time + TRANSFER_BUFFER_MIN) {
                  // Ride to any subsequent stop along the path
                  for (let j = stopIdx + 1; j < path.stops.length; j++) {
                    let destStop = path.stops[j];
                    let rideTime = destStop.time_offset_minutes - offsetAtBoard;
                    let arrivalTime = tTerminus + destStop.time_offset_minutes;
                    let targetId = getStopId(destStop.name, destStop.lat, destStop.lon);
                    
                    let bestTime = minArrivalTime.get(targetId) || Infinity;
                    if (arrivalTime < bestTime) {
                      minArrivalTime.set(targetId, arrivalTime);
                      q.push({
                        node: destStop.name,
                        lat: destStop.lat,
                        lon: destStop.lon,
                        time: arrivalTime,
                        mode: "bus",
                        line: route.name,
                        lineSlug: route.slug,
                        stopsTravelled: j - stopIdx,
                        parent: curr,
                        boardTime: tStopBoard,
                        pathCoords: path.coordinates.slice(),
                        rideStops: path.stops.slice(stopIdx, j + 1)
                      });
                    }
                  }
                }
              });
            });
          }
        });
      });

      // 4. Transfer walk to other nearby stops of other lines (only if previous step was a bus ride, to avoid compounding walks)
      if (curr.mode === "bus") {
        routes.forEach(otherRoute => {
          otherRoute.stops.forEach(otherStop => {
            if (otherStop.name.toLowerCase() !== curr.node.toLowerCase()) {
              let dist = haversine(curr.lat, curr.lon, otherStop.lat, otherStop.lon);
              if (dist < 600) { // Walk to other stops up to 600m for transfers
                let walkTime = dist / WALKING_SPEED_M_PER_MIN;
                let nextTime = curr.time + walkTime;
                let targetId = getStopId(otherStop.name, otherStop.lat, otherStop.lon);
                
                let bestTime = minArrivalTime.get(targetId) || Infinity;
                if (nextTime < bestTime) {
                  minArrivalTime.set(targetId, nextTime);
                  q.push({
                    node: otherStop.name,
                    lat: otherStop.lat,
                    lon: otherStop.lon,
                    time: nextTime,
                    mode: "walk",
                    line: "Walking",
                    stopsTravelled: 0,
                    parent: curr
                  });
                }
              }
            }
          });
        });
      }
    }
  }

  // Reconstruct path
  if (!finalState) return null;

  let pathSteps = [];
  let u = finalState;
  while (u !== null) {
    pathSteps.unshift(u);
    u = u.parent;
  }

  return pathSteps;
}

// 9. Reconstruct path and display on map
function calculateAndDisplayRoute() {
  if (!startCoords || !destCoords) {
    alert("Please select both a start and destination location.");
    return;
  }

  // Get departure time in minutes since midnight from the input
  const timeVal = document.getElementById("dep-time-input").value;
  let searchTimeMins;
  if (timeVal) {
    const [h, m] = timeVal.split(':').map(Number);
    searchTimeMins = h * 60 + m;
  } else {
    const now = new Date();
    searchTimeMins = now.getHours() * 60 + now.getMinutes();
  }

  // Run Dijkstra Router, passing the active day type
  const path = findBestTransitRoute(startCoords, destCoords, searchTimeMins, routesData, departureDayType);

  if (!path || path.length < 2) {
    alert("No transit route found between these locations. Try entering coordinates closer to bus lines.");
    return;
  }

  displayRouteOnMap(path);
  displayRouteInstructions(path);
}

// Helper to extract path subsegment coordinates between start and end coordinates
function getPathSegment(coordinates, startPt, endPt) {
  if (!coordinates || coordinates.length === 0) {
    return [startPt, endPt];
  }
  
  let idxStart = 0;
  let idxEnd = coordinates.length - 1;
  let minDistStart = Infinity;
  let minDistEnd = Infinity;
  
  for (let i = 0; i < coordinates.length; i++) {
    let dStart = haversine(coordinates[i][0], coordinates[i][1], startPt[0], startPt[1]);
    if (dStart < minDistStart) {
      minDistStart = dStart;
      idxStart = i;
    }
    let dEnd = haversine(coordinates[i][0], coordinates[i][1], endPt[0], endPt[1]);
    if (dEnd < minDistEnd) {
      minDistEnd = dEnd;
      idxEnd = i;
    }
  }
  
  if (idxStart <= idxEnd) {
    return coordinates.slice(idxStart, idxEnd + 1);
  } else {
    // Loop route or reverse direction
    return coordinates.slice(idxEnd, idxStart + 1).reverse();
  }
}

// Draw polyline shapes on the map
function displayRouteOnMap(path) {
  routeLayerGroup.clearLayers();

  const bounds = [];
  const lineColorsMap = {};
  let busLegIndex = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const step1 = path[i];
    const step2 = path[i+1];

    if (step2.mode === "walk") {
      // Draw walking segment (dashed gray line)
      const walkLine = L.polyline([[step1.lat, step1.lon], [step2.lat, step2.lon]], {
        color: '#676e8a',
        dashArray: '5, 10',
        weight: 4,
        opacity: 0.8
      }).addTo(routeLayerGroup);
      
      bounds.push([step1.lat, step1.lon], [step2.lat, step2.lon]);
    } else if (step2.mode === "bus") {
      const shortLineName = step2.line.split(" ")[0];
      if (!lineColorsMap[shortLineName]) {
        lineColorsMap[shortLineName] = LINE_COLORS[shortLineName] || COLOR_PALETTE[busLegIndex % COLOR_PALETTE.length];
        busLegIndex++;
      }
      const routeColor = lineColorsMap[shortLineName];

      // Draw bus path using actual uMap coordinates if possible
      let busCoordinates = getPathSegment(step2.pathCoords, [step1.lat, step1.lon], [step2.lat, step2.lon]);
      
      // Let's draw thick solid colored line
      const busLine = L.polyline(busCoordinates, {
        color: routeColor,
        weight: 6,
        opacity: 0.95
      }).addTo(routeLayerGroup);

      busCoordinates.forEach(pt => bounds.push(pt));

      // Draw all intermediate stops
      if (step2.rideStops && step2.rideStops.length > 0) {
        step2.rideStops.forEach((stop, index) => {
          const isBoard = index === 0;
          const isAlight = index === step2.rideStops.length - 1;
          
          let color = routeColor;
          let radius = 6;
          let weight = 2;
          
          if (isBoard || isAlight) {
            color = isBoard ? '#10b981' : '#ef4444'; // Green for board, Red for alight
            radius = 8;
            weight = 3;
          }
          
          const timeOffset = stop.time_offset_minutes - step2.rideStops[0].time_offset_minutes;
          const stopTime = step2.boardTime + timeOffset;
          
          L.circleMarker([stop.lat, stop.lon], {
            radius: radius,
            fillColor: '#ffffff',
            color: color,
            weight: weight,
            fillOpacity: 1
          })
          .bindPopup(`
            <div style="font-family: 'Outfit', sans-serif; padding: 4px;">
              <b style="color: #0e111d; font-size: 13px;">${stop.name}</b><br>
              <span style="color: ${routeColor}; font-size: 11px; font-weight: 500;">
                ${isBoard ? 'Boarding' : isAlight ? 'Alighting' : 'Passing'} at ${formatTime(stopTime)}
              </span><br>
              <small style="color: #676e8a; font-size: 10px;">Route Offset: +${stop.time_offset_minutes} min</small>
            </div>
          `)
          .addTo(routeLayerGroup);
        });
      }
    }
  }

  // Place markers at Start & End
  const startIcon = L.divIcon({
    html: `<div class="route-marker-pin start"><i class="fa-solid fa-location-dot"></i></div>`,
    className: 'custom-route-pin',
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });
  
  const endIcon = L.divIcon({
    html: `<div class="route-marker-pin end"><i class="fa-solid fa-flag-checkered"></i></div>`,
    className: 'custom-route-pin',
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });

  L.marker([startCoords.lat, startCoords.lon], { icon: startIcon }).addTo(routeLayerGroup);
  L.marker([destCoords.lat, destCoords.lon], { icon: endIcon }).addTo(routeLayerGroup);

  // Zoom map to fit route
  if (bounds.length > 0) {
    map.fitBounds(L.latLngBounds(bounds), { padding: [50, 50] });
  }
}


// 10. Display timeline instructions in the bottom sheet
function displayRouteInstructions(path) {
  const finalState = path[path.length - 1];
  const startTime = path[0].time;
  const duration = finalState.time - startTime;
  
  // Format total duration
  document.getElementById("route-duration").innerText = `${Math.round(duration)} min`;
  
  const distanceKm = (haversine(startCoords.lat, startCoords.lon, destCoords.lat, destCoords.lon) / 1000).toFixed(1);
  document.getElementById("route-distance").innerText = `${distanceKm} km`;
  
  // Generate human summary with unique colors for transfers
  let transitLinesUsed = [];
  const lineColorsMap = {};
  let busLegIndex = 0;

  for(let i = 1; i < path.length; i++) {
    if(path[i].mode === "bus") {
      const shortName = path[i].line.split(" ")[0];
      if (!lineColorsMap[shortName]) {
        lineColorsMap[shortName] = LINE_COLORS[shortName] || COLOR_PALETTE[busLegIndex % COLOR_PALETTE.length];
        busLegIndex++;
      }
      if (!transitLinesUsed.some(item => item.shortName === shortName)) {
        transitLinesUsed.push({ shortName, color: lineColorsMap[shortName] });
      }
    }
  }
  
  let summaryText = "";
  if (transitLinesUsed.length > 0) {
    const pilledLines = transitLinesUsed.map(t => `<span class="bus-pill" style="background-color: ${t.color};">${t.shortName}</span>`).join(" &rarr; ");
    summaryText = `Take bus ${pilledLines}. Total travel time approx ${Math.round(duration)} mins.`;
  } else {
    summaryText = `Walk directly to destination. Total walk time approx ${Math.round(duration)} mins.`;
  }
  document.getElementById("route-summary-text").innerHTML = summaryText;

  // Build step-by-step instructions
  const timelineEl = document.getElementById("directions-timeline");
  timelineEl.innerHTML = "";

  // Add Start step
  addTimelineStep(timelineEl, "start", `Start Journey`, `Depart from ${startLocationName || "your start location"}`, formatTime(startTime));

  for (let i = 0; i < path.length - 1; i++) {
    const s1 = path[i];
    const s2 = path[i+1];

    if (s2.mode === "walk") {
      const dist = haversine(s1.lat, s1.lon, s2.lat, s2.lon);
      const walkTime = Math.round(s2.time - s1.time);
      const targetName = s2.node === "Destination" ? (destLocationName || "Destination") : s2.node;
      
      addTimelineStep(
        timelineEl,
        "walk",
        `Walk to ${targetName}`,
        `Walk ${Math.round(dist)}m (${walkTime} min)`,
        formatTime(s1.time)
      );
    } else if (s2.mode === "bus") {
      const waitTime = Math.round(s2.boardTime - s1.time);
      const rideTime = Math.round(s2.time - s2.boardTime);
      const shortLine = s2.line.split(" ")[0];
      const legColor = lineColorsMap[shortLine] || '#2991d6';

      // If there is waiting time at the stop, display a wait instruction
      if (waitTime > 0) {
        addTimelineStep(
          timelineEl,
          "walk",
          `Wait at ${s1.node}`,
          `Wait ${waitTime} min for bus ${shortLine}`,
          formatTime(s1.time)
        );
      }

      addTimelineStep(
        timelineEl,
        "bus",
        `Board Bus <span class="bus-pill" style="background-color: ${legColor};">${shortLine}</span>`,
        `Ride for ${s2.stopsTravelled} stops, get off at ${s2.node} (${rideTime} mins)`,
        formatTime(s2.boardTime),
        legColor
      );
    }
  }

  // Add End step
  addTimelineStep(timelineEl, "end", `Arrive at Destination`, destLocationName || "Your destination", formatTime(finalState.time));

  // Show details panel
  document.getElementById("route-details").classList.remove("hidden");
  
  // Expand bottom sheet
  const sheet = document.getElementById("bottom-sheet");
  sheet.classList.remove("collapsed");
  sheet.classList.add("expanded");
}

function addTimelineStep(parentEl, type, title, subtitle, timeStr, customColor) {
  const step = document.createElement("div");
  step.className = `timeline-step ${type}`;
  
  let iconHtml = '<i class="fa-solid fa-person-walking"></i>';
  if (type === "bus") iconHtml = '<i class="fa-solid fa-bus"></i>';
  else if (type === "start") iconHtml = '<i class="fa-solid fa-play"></i>';
  else if (type === "end") iconHtml = '<i class="fa-solid fa-flag-checkered"></i>';

  const iconStyle = customColor ? `style="border-color: ${customColor}; color: ${customColor};"` : '';

  step.innerHTML = `
    <div class="step-icon-wrapper" ${iconStyle}>${iconHtml}</div>
    <div class="step-details">
      <div class="step-title">${title}</div>
      <div class="step-instruction">${subtitle}</div>
      <div class="step-time">${timeStr}</div>
    </div>
  `;
  parentEl.appendChild(step);
}


function formatTime(mins) {
  const hrs = Math.floor(mins / 60) % 24;
  const m = Math.floor(mins % 60);
  return `${hrs.toString().zfill(2)}:${m.toString().zfill(2)}`;
}

// String pad helper for JS
String.prototype.zfill = function(size) {
  let s = this;
  while (s.length < size) s = "0" + s;
  return s;
};

// 11. Bottom Sheet Slide Gestures
function initBottomSheet() {
  const sheet = document.getElementById("bottom-sheet");
  const handle = document.getElementById("sheet-handle");
  
  handle.addEventListener("click", () => {
    if (sheet.classList.contains("collapsed")) {
      sheet.classList.remove("collapsed");
      sheet.classList.add("expanded");
    } else {
      sheet.classList.remove("expanded");
      sheet.classList.add("collapsed");
    }
  });
}

// 12. Clear Route
function clearRoute() {
  routeLayerGroup.clearLayers();
  document.getElementById("start-input").value = "";
  document.getElementById("dest-input").value = "";
  startCoords = null;
  destCoords = null;
  startLocationName = "";
  destLocationName = "";
  
  document.getElementById("route-duration").innerText = "-- min";
  document.getElementById("route-distance").innerText = "-- km";
  document.getElementById("route-summary-text").innerText = "Enter start & destination to see your transit path.";
  document.getElementById("route-details").classList.add("hidden");
  
  const sheet = document.getElementById("bottom-sheet");
  sheet.classList.remove("expanded");
  sheet.classList.add("collapsed");
}
