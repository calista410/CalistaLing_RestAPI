// ─────────────────────────────────────────────────────
//  ATMOSPHERA — Weather Dashboard
//  APIs used (both free, no key required):
//    - Open-Meteo: weather + hourly + 7-day forecast
//    - Open-Meteo Geocoding: city search
//    - Nominatim (OpenStreetMap): reverse geocoding
// ─────────────────────────────────────────────────────

const GEO_API     = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_API = 'https://api.open-meteo.com/v1/forecast';
const REVERSE_API = 'https://nominatim.openstreetmap.org/reverse';

// WMO Weather Interpretation Codes → label + emoji
const WMO = {
  0:  { desc: 'Clear sky',            icon: '☀️'  },
  1:  { desc: 'Mainly clear',         icon: '🌤️'  },
  2:  { desc: 'Partly cloudy',        icon: '⛅'  },
  3:  { desc: 'Overcast',            icon: '☁️'  },
  45: { desc: 'Foggy',               icon: '🌫️'  },
  48: { desc: 'Rime fog',            icon: '🌫️'  },
  51: { desc: 'Light drizzle',       icon: '🌦️'  },
  53: { desc: 'Drizzle',             icon: '🌦️'  },
  55: { desc: 'Dense drizzle',       icon: '🌧️'  },
  56: { desc: 'Freezing drizzle',    icon: '🌨️'  },
  57: { desc: 'Heavy freezing drizzle', icon: '🌨️' },
  61: { desc: 'Light rain',          icon: '🌧️'  },
  63: { desc: 'Rain',                icon: '🌧️'  },
  65: { desc: 'Heavy rain',          icon: '🌧️'  },
  66: { desc: 'Light freezing rain', icon: '🌨️'  },
  67: { desc: 'Freezing rain',       icon: '🌨️'  },
  71: { desc: 'Light snow',          icon: '❄️'  },
  73: { desc: 'Snow',                icon: '❄️'  },
  75: { desc: 'Heavy snow',          icon: '❄️'  },
  77: { desc: 'Snow grains',         icon: '🌨️'  },
  80: { desc: 'Light showers',       icon: '🌦️'  },
  81: { desc: 'Showers',             icon: '🌧️'  },
  82: { desc: 'Violent showers',     icon: '⛈️'  },
  85: { desc: 'Snow showers',        icon: '🌨️'  },
  86: { desc: 'Heavy snow showers',  icon: '🌨️'  },
  95: { desc: 'Thunderstorm',        icon: '⛈️'  },
  96: { desc: 'Thunderstorm + hail', icon: '⛈️'  },
  99: { desc: 'Thunderstorm + hail', icon: '⛈️'  },
};

const DAYS  = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

function weatherInfo(code) {
  return WMO[code] ?? { desc: 'Unknown', icon: '🌡️' };
}

function windDegToDir(deg) {
  const dirs = ['N','NE','E','SE','S','SW','W','NW'];
  return dirs[Math.round((deg % 360) / 45) % 8];
}

function uvCategory(uv) {
  if (uv <= 2)  return 'Low';
  if (uv <= 5)  return 'Moderate';
  if (uv <= 7)  return 'High';
  if (uv <= 10) return 'Very High';
  return 'Extreme';
}

// ── DOM refs ────────────────────────────────────────
const $  = id => document.getElementById(id);
const searchInput  = $('searchInput');
const suggestionsEl = $('suggestions');
const geoBtn       = $('geoBtn');
const dashboard    = $('dashboard');
const loadingState = $('loadingState');
const errorState   = $('errorState');
const errorMsg     = $('errorMsg');

function showState(state) {
  loadingState.classList.toggle('hidden', state !== 'loading');
  errorState.classList.toggle('hidden',   state !== 'error');
  dashboard.classList.toggle('hidden',    state !== 'dashboard');
}

// ── Search / Geocoding ──────────────────────────────
let searchTimer = null;

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (q.length < 2) { hideSuggestions(); return; }
  searchTimer = setTimeout(() => fetchSuggestions(q), 320);
});

searchInput.addEventListener('keydown', e => {
  if (e.key === 'Escape') { hideSuggestions(); searchInput.blur(); }
});

document.addEventListener('click', e => {
  if (!e.target.closest('.search-wrapper')) hideSuggestions();
});

async function fetchSuggestions(query) {
  try {
    const url = `${GEO_API}?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
    const res  = await fetch(url);
    const data = await res.json();
    renderSuggestions(data.results ?? []);
  } catch {
    hideSuggestions();
  }
}

function renderSuggestions(results) {
  if (!results.length) { hideSuggestions(); return; }

  suggestionsEl.innerHTML = results.map(r => {
    const region = [r.admin1, r.country].filter(Boolean).join(' · ');
    return `
      <div class="suggestion-item"
           data-lat="${r.latitude}"
           data-lon="${r.longitude}"
           data-city="${r.name}"
           data-region="${[r.admin1, r.country].filter(Boolean).join(', ')}">
        <span class="suggestion-city">${r.name}</span>
        <span class="suggestion-region">${region}</span>
      </div>`;
  }).join('');

  suggestionsEl.classList.add('visible');

  suggestionsEl.querySelectorAll('.suggestion-item').forEach(item => {
    item.addEventListener('click', () => {
      const { lat, lon, city, region } = item.dataset;
      searchInput.value = city;
      hideSuggestions();
      loadWeather(parseFloat(lat), parseFloat(lon), city, region);
    });
  });
}

function hideSuggestions() {
  suggestionsEl.classList.remove('visible');
  suggestionsEl.innerHTML = '';
}

// ── Geolocation ─────────────────────────────────────
geoBtn.addEventListener('click', () => {
  if (!navigator.geolocation) {
    alert('Geolocation is not supported by your browser.');
    return;
  }
  geoBtn.classList.add('loading');
  navigator.geolocation.getCurrentPosition(
    pos => handleGeoSuccess(pos),
    ()  => { geoBtn.classList.remove('loading'); loadDefaultCity(); },
    { timeout: 8000 }
  );
});

async function handleGeoSuccess(pos) {
  geoBtn.classList.remove('loading');
  const { latitude: lat, longitude: lon } = pos.coords;
  try {
    const res  = await fetch(`${REVERSE_API}?lat=${lat}&lon=${lon}&format=json`);
    const data = await res.json();
    const addr = data.address ?? {};
    const city   = addr.city || addr.town || addr.village || addr.hamlet || 'Your Location';
    const region = [addr.state, addr.country].filter(Boolean).join(', ');
    searchInput.value = city;
    loadWeather(lat, lon, city, region);
  } catch {
    loadWeather(lat, lon, 'Your Location', '');
  }
}

// ── Weather fetch ────────────────────────────────────
async function loadWeather(lat, lon, city, region) {
  showState('loading');
  try {
    const params = new URLSearchParams({
      latitude:  lat,
      longitude: lon,
      current: [
        'temperature_2m',
        'relative_humidity_2m',
        'apparent_temperature',
        'is_day',
        'precipitation',
        'weather_code',
        'cloud_cover',
        'wind_speed_10m',
        'wind_direction_10m',
        'uv_index',
      ].join(','),
      hourly: 'temperature_2m,weather_code,precipitation_probability',
      daily:  'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum',
      timezone:        'auto',
      forecast_days:   7,
      wind_speed_unit: 'kmh',
    });

    const res  = await fetch(`${WEATHER_API}?${params}`);
    if (!res.ok) throw new Error('API error');
    const data = await res.json();

    renderDashboard(data, city, region);
    showState('dashboard');
  } catch (err) {
    errorMsg.textContent = 'Could not load weather data. Please check your connection.';
    showState('error');
  }
}

// ── Render ───────────────────────────────────────────
function renderDashboard(data, city, region) {
  const c    = data.current;
  const info = weatherInfo(c.weather_code);

  // Hero
  $('cityName').textContent     = city;
  $('regionName').textContent   = region || '—';
  $('conditionIcon').textContent = info.icon;
  $('tempValue').textContent    = Math.round(c.temperature_2m);
  $('conditionDesc').textContent = info.desc;
  $('feelsLike').textContent    = `${Math.round(c.apparent_temperature)}°C`;

  const now = new Date();
  const hh  = now.getHours().toString().padStart(2, '0');
  const mm  = now.getMinutes().toString().padStart(2, '0');
  $('lastUpdated').textContent  = `${hh}:${mm}`;

  // Stats — humidity
  const hum = c.relative_humidity_2m;
  $('humidity').textContent    = `${hum}%`;
  // Delay bar fill so CSS transition fires after render
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      $('humidityBar').style.width = `${hum}%`;
    });
  });

  // Stats — wind
  const spd = Math.round(c.wind_speed_10m);
  const deg  = c.wind_direction_10m;
  $('wind').textContent         = `${spd} km/h`;
  $('compassNeedle').style.transform =
    `translate(-50%, -100%) rotate(${deg}deg)`;
  $('windDirLabel').textContent = windDegToDir(deg);

  // Stats — UV
  const uv = Math.round(c.uv_index);
  $('uvIndex').textContent = uv;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      $('uvMarker').style.left = `${Math.min((uv / 11) * 100, 98)}%`;
    });
  });
  $('uvRisk').textContent = uvCategory(uv);

  // Stats — precipitation + cloud
  $('precipitation').textContent = `${c.precipitation} mm`;
  $('cloudCover').textContent    = `${c.cloud_cover}%`;

  // Hourly & weekly
  renderHourly(data.hourly);
  renderWeekly(data.daily);
}

function renderHourly(hourly) {
  const container = $('hourlyScroll');
  const nowMs     = Date.now();

  // Find the index of the current hour
  let startIdx = 0;
  for (let i = 0; i < hourly.time.length; i++) {
    if (new Date(hourly.time[i]).getTime() >= nowMs) { startIdx = i; break; }
  }

  const cards = [];
  const end   = Math.min(startIdx + 25, hourly.time.length);

  for (let i = startIdx; i < end; i++) {
    const t     = new Date(hourly.time[i]);
    const hh    = t.getHours().toString().padStart(2, '0');
    const label = i === startIdx ? 'Now' : `${hh}:00`;
    const info  = weatherInfo(hourly.weather_code[i]);
    const pop   = hourly.precipitation_probability?.[i] ?? 0;
    const delay = (i - startIdx) * 0.03;

    cards.push(`
      <div class="hourly-card ${i === startIdx ? 'current' : ''}"
           style="animation-delay: ${delay}s">
        <span class="hourly-time">${label}</span>
        <span class="hourly-icon">${info.icon}</span>
        <span class="hourly-temp">${Math.round(hourly.temperature_2m[i])}°</span>
        ${pop > 10 ? `<span class="hourly-pop">💧 ${pop}%</span>` : ''}
      </div>`);
  }

  container.innerHTML = cards.join('');
}

function renderWeekly(daily) {
  const container = $('weeklyGrid');

  const cards = daily.time.map((dateStr, i) => {
    const date  = new Date(dateStr + 'T12:00:00');
    const info  = weatherInfo(daily.weather_code[i]);
    const label = i === 0 ? 'Today' : DAYS[date.getDay()].slice(0, 3);
    const delay = i * 0.05;

    return `
      <div class="weekly-card ${i === 0 ? 'today' : ''}"
           style="animation-delay: ${delay}s">
        <span class="weekly-day">${label}</span>
        <span class="weekly-icon">${info.icon}</span>
        <div class="weekly-temps">
          <span class="weekly-max">${Math.round(daily.temperature_2m_max[i])}°</span>
          <span class="weekly-min">${Math.round(daily.temperature_2m_min[i])}°</span>
        </div>
      </div>`;
  });

  container.innerHTML = cards.join('');
}

// ── Retry (exposed to inline onclick) ───────────────
window.retryLoad = function () {
  showState('loading');
  setTimeout(loadDefaultCity, 200);
};

// ── Default city fallback ────────────────────────────
async function loadDefaultCity() {
  try {
    const res  = await fetch(`${GEO_API}?name=New+York&count=1&language=en&format=json`);
    const data = await res.json();
    const r    = data.results?.[0];
    if (!r) throw new Error('No results');
    searchInput.value = r.name;
    await loadWeather(
      r.latitude, r.longitude,
      r.name,
      [r.admin1, r.country].filter(Boolean).join(', ')
    );
  } catch {
    errorMsg.textContent = 'Could not connect. Check your internet connection.';
    showState('error');
  }
}

// ── Init ─────────────────────────────────────────────
(function init() {
  showState('loading');

  if (!navigator.geolocation) {
    loadDefaultCity();
    return;
  }

  geoBtn.classList.add('loading');

  navigator.geolocation.getCurrentPosition(
    pos => {
      geoBtn.classList.remove('loading');
      handleGeoSuccess(pos);
    },
    () => {
      geoBtn.classList.remove('loading');
      loadDefaultCity();
    },
    { timeout: 6000 }
  );
})();
