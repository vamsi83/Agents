if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/static/sw.js').catch(() => {});
  });
}

const state = {
  tab: 'home',
  user: null,
  meta: { airports: [], airlines: [], promos: [] },
  flights: [],
  hotels: [],
  packages: [],
  bookings: [],
  saved: [],
  flightQuery: {
    origin: 'DEL',
    dest: 'BOM',
    depDate: '2026-12-20',
    returnDate: '2026-12-24',
    tripType: 'oneway',
    travellers: 1,
    cabin: 'Economy',
    stops: 'all',
    sort: 'price',
  },
  hotelQuery: {
    city: 'All',
    checkIn: '2026-12-24',
    checkOut: '2026-12-27',
    guests: 2,
    rooms: 1,
    sort: 'popular',
    minRating: '',
  },
  pkgQuery: { theme: 'All', q: '' },
  tripsFilter: 'All',
  copiedPromo: '',
};

const NAV_TABS = [
  { id: 'home', label: 'Home', icon: '🏠' },
  { id: 'flights', label: 'Flights', icon: '✈️' },
  { id: 'hotels', label: 'Hotels', icon: '🏨' },
  { id: 'holidays', label: 'Holidays', icon: '🌴' },
  { id: 'trips', label: 'My Trips', icon: '🧳' },
];

function getUserId() {
  return localStorage.getItem('jr_user_id') || 'USR-1';
}

function setUserId(id) {
  if (id) localStorage.setItem('jr_user_id', id);
  else localStorage.removeItem('jr_user_id');
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': getUserId(),
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || data.error || 'Request failed');
  return data;
}

function inr(n) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);
}

function fmtDur(mins) {
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

function calcDiscount(promo, subtotal, cat) {
  if (!promo) return 0;
  if (promo.category !== 'all' && promo.category !== cat) return 0;
  if (promo.type === 'flat') return Math.min(promo.value, subtotal);
  return Math.min(Math.round((subtotal * promo.value) / 100), promo.maxDiscount || subtotal, subtotal);
}

function getNights() {
  const d1 = new Date(state.hotelQuery.checkIn);
  const d2 = new Date(state.hotelQuery.checkOut);
  const diff = Math.round((d2 - d1) / 86400000);
  return diff > 0 ? diff : 1;
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderNav() {
  document.getElementById('desktop-nav').innerHTML = NAV_TABS.map(
    (t) => `
    <button onclick="switchTab('${t.id}')" class="px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
      state.tab === t.id ? 'bg-[#008cff] text-white shadow-sm' : 'text-slate-300 hover:text-white hover:bg-white/10'
    }">${t.icon} ${t.label}</button>`
  ).join('');

  document.getElementById('mobile-nav').innerHTML = `
    <div class="grid grid-cols-5 h-14 max-w-lg mx-auto">
      ${NAV_TABS.map(
        (t) => `
        <button onclick="switchTab('${t.id}')" class="flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${
          state.tab === t.id ? 'text-[#008cff]' : 'text-slate-500'
        }">
          <span class="px-3 py-0.5 rounded-full ${state.tab === t.id ? 'bg-sky-50' : ''}">${t.icon}</span>
          <span>${t.label}</span>
        </button>`
      ).join('')}
    </div>`;

  const pill = document.getElementById('user-pill');
  if (state.user) {
    pill.innerHTML = `
      <span class="w-6 h-6 rounded-full bg-sky-500 flex items-center justify-center text-[10px] font-extrabold uppercase">${esc(
        state.user.name.slice(0, 2)
      )}</span>
      <span class="text-left leading-tight">
        <span class="block text-[11px] font-bold">${esc(state.user.name.split(' ')[0])}</span>
        <span class="block text-[9px] text-amber-300">${inr(state.user.walletBalance)}</span>
      </span>`;
  } else {
    pill.innerHTML = `<span>Login / Join</span>`;
  }
}

window.switchTab = async function (tab, payload = null) {
  state.tab = tab;
  if (tab === 'flights' && payload) {
    Object.assign(state.flightQuery, payload);
    await loadFlights();
  } else if (tab === 'hotels' && payload?.city) {
    state.hotelQuery.city = payload.city;
    await loadHotels();
  }
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

async function loadUserData() {
  try {
    const [me, bk, sv] = await Promise.all([
      api('/api/auth/me'),
      api('/api/bookings'),
      api('/api/saved'),
    ]);
    state.user = me.user;
    state.bookings = bk.bookings || [];
    state.saved = sv.saved || [];
  } catch {
    state.user = null;
    state.bookings = [];
    state.saved = [];
  }
}

async function loadFlights() {
  const q = state.flightQuery;
  const params = new URLSearchParams({
    origin: q.origin,
    dest: q.dest,
    cabin: q.cabin,
    stops: q.stops,
    sort: q.sort,
  });
  const data = await api(`/api/flights?${params.toString()}`);
  state.flights = data.flights || [];
}

async function loadHotels() {
  const q = state.hotelQuery;
  const params = new URLSearchParams({ sort: q.sort });
  if (q.city && q.city !== 'All') params.set('city', q.city);
  if (q.minRating) params.set('minRating', q.minRating);
  const data = await api(`/api/hotels?${params.toString()}`);
  state.hotels = data.hotels || [];
}

async function loadPackages() {
  const q = state.pkgQuery;
  const params = new URLSearchParams();
  if (q.theme && q.theme !== 'All') params.set('theme', q.theme);
  if (q.q) params.set('q', q.q);
  const data = await api(`/api/packages?${params.toString()}`);
  state.packages = data.packages || [];
}

function renderHome() {
  const upcoming = state.bookings.filter((b) => b.status === 'Confirmed').length;
  const apOpts = (sel, disabled) =>
    state.meta.airports
      .map(
        (a) =>
          `<option value="${a.code}" ${a.code === sel ? 'selected' : ''} ${
            a.code === disabled ? 'disabled' : ''
          }>${esc(a.city)} (${a.code})</option>`
      )
      .join('');

  return `
  <div class="space-y-5">
    <section class="jr-hero rounded-3xl p-4 sm:p-6 text-white shadow-lg space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <span class="inline-block px-2.5 py-0.5 rounded-full bg-white/10 text-amber-300 text-[10px] font-bold uppercase tracking-wider">joyrides.com · Super Travel App</span>
          <h1 class="text-xl sm:text-2xl font-extrabold mt-1.5">Where to next?</h1>
          <p class="text-xs text-slate-300">Flights, curated stays & holiday packages powered by Python.</p>
        </div>
        ${
          upcoming > 0
            ? `<button onclick="switchTab('trips')" class="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-left shrink-0">
                <div class="text-[10px] text-sky-300 font-bold uppercase">Upcoming</div>
                <div class="text-xs font-extrabold">${upcoming} Active Trip${upcoming > 1 ? 's' : ''} →</div>
              </button>`
            : ''
        }
      </div>

      <div class="grid grid-cols-4 gap-2">
        ${NAV_TABS.slice(1)
          .map(
            (t) => `
          <button onclick="switchTab('${t.id}')" class="bg-white/10 hover:bg-white/15 border border-white/10 rounded-2xl p-2.5 flex flex-col items-center gap-1 transition">
            <span class="text-xl">${t.icon}</span>
            <span class="text-[11px] font-bold">${t.label}</span>
          </button>`
          )
          .join('')}
      </div>

      <div class="bg-white text-slate-900 rounded-2xl p-3 shadow-md space-y-2.5">
        <div class="grid grid-cols-2 gap-2">
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-2">
            <span class="block text-[10px] font-bold text-slate-400 uppercase">From</span>
            <select id="home-from" onchange="state.flightQuery.origin=this.value; render();" class="w-full bg-transparent text-xs sm:text-sm font-extrabold focus:outline-none">${apOpts(
              state.flightQuery.origin,
              state.flightQuery.dest
            )}</select>
          </div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-2">
            <span class="block text-[10px] font-bold text-slate-400 uppercase">To</span>
            <select id="home-to" onchange="state.flightQuery.dest=this.value; render();" class="w-full bg-transparent text-xs sm:text-sm font-extrabold focus:outline-none">${apOpts(
              state.flightQuery.dest,
              state.flightQuery.origin
            )}</select>
          </div>
        </div>
        <button onclick="switchTab('flights', {origin: state.flightQuery.origin, dest: state.flightQuery.dest})" class="w-full jr-btn text-white font-bold text-xs sm:text-sm py-2.5 rounded-xl shadow-sm">
          Search Flights on joyrides.com →
        </button>
      </div>
    </section>

    <section class="space-y-2.5">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">🔥 Exclusive joyrides.com Offers</h2>
        <span class="text-[11px] text-slate-500">Tap to copy</span>
      </div>
      <div class="flex gap-3 overflow-x-auto no-scrollbar pb-1">
        ${state.meta.promos
          .map(
            (p) => `
          <div class="min-w-[235px] bg-white rounded-2xl border border-slate-200 p-3 shadow-sm flex flex-col justify-between gap-2">
            <div>
              <span class="text-[10px] font-extrabold uppercase text-sky-700">${esc(
                p.category === 'all' ? 'Flights & Hotels' : p.category
              )}</span>
              <p class="text-xs font-bold text-slate-900 mt-1">${esc(p.label)}</p>
            </div>
            <button onclick="copyPromo('${p.code}')" class="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-amber-50 border border-dashed border-amber-300">
              <span class="font-mono text-xs font-extrabold text-amber-950">${p.code}</span>
              <span class="text-[11px] font-bold text-sky-700">${
                state.copiedPromo === p.code ? '✓ Copied' : 'Copy'
              }</span>
            </button>
          </div>`
          )
          .join('')}
      </div>
    </section>

    <section class="space-y-2.5">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">Top Rated Stays</h2>
        <button onclick="switchTab('hotels')" class="text-xs font-bold text-[#008cff]">Explore All →</button>
      </div>
      <div class="flex gap-3 overflow-x-auto no-scrollbar pb-1">
        ${state.hotels
          .slice(0, 5)
          .map(
            (h) => `
          <button onclick="switchTab('hotels', {city: '${esc(h.city)}'})" class="min-w-[215px] text-left bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm shrink-0">
            <div class="h-28 relative bg-slate-800">
              <img src="${esc(h.image)}" alt="${esc(h.name)}" class="w-full h-full object-cover" onerror="this.style.display='none'" />
              <span class="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold">${h.rating} ★</span>
            </div>
            <div class="p-2.5">
              <div class="text-xs font-extrabold text-slate-900 truncate">${esc(h.name)}</div>
              <div class="text-[11px] text-slate-500">${esc(h.city)}</div>
              <div class="text-xs font-black text-slate-900 mt-1">${inr(h.pricePerNight)} <span class="font-normal text-slate-500">/ night</span></div>
            </div>
          </button>`
          )
          .join('')}
      </div>
    </section>

    <section class="space-y-2.5">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">Trending Holiday Escapes</h2>
        <button onclick="switchTab('holidays')" class="text-xs font-bold text-[#008cff]">View Packages →</button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        ${state.packages
          .slice(0, 3)
          .map(
            (pkg) => `
          <button onclick="switchTab('holidays')" class="text-left bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <div class="h-32 relative bg-slate-800">
              <img src="${esc(pkg.image)}" alt="${esc(pkg.title)}" class="w-full h-full object-cover" onerror="this.style.display='none'" />
              <div class="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent"></div>
              <div class="absolute bottom-2 left-2.5 right-2.5 text-white">
                <div class="text-[10px] font-bold text-amber-300">${pkg.nights}N/${pkg.days}D · ${esc(pkg.theme)}</div>
                <div class="text-xs font-extrabold truncate">${esc(pkg.title)}</div>
              </div>
            </div>
            <div class="p-2.5 flex items-center justify-between">
              <span class="text-[11px] text-slate-500">${esc(pkg.destination)}</span>
              <span class="text-xs font-black text-slate-900">${inr(pkg.pricePerPerson)}</span>
            </div>
          </button>`
          )
          .join('')}
      </div>
    </section>
  </div>`;
}

function renderFlights() {
  const q = state.flightQuery;
  const apOpts = (sel, dis) =>
    state.meta.airports
      .map(
        (a) =>
          `<option value="${a.code}" ${a.code === sel ? 'selected' : ''} ${
            a.code === dis ? 'disabled' : ''
          }>${esc(a.city)} (${a.code})</option>`
      )
      .join('');

  return `
  <div class="space-y-4">
    <section class="bg-white rounded-2xl shadow-sm border border-slate-200 p-3.5 sm:p-5 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="inline-flex bg-slate-100 p-1 rounded-full">
          <button onclick="state.flightQuery.tripType='oneway'; render()" class="px-3 py-1 rounded-full text-xs font-bold ${
            q.tripType === 'oneway' ? 'bg-[#008cff] text-white' : 'text-slate-600'
          }">One Way</button>
          <button onclick="state.flightQuery.tripType='roundtrip'; render()" class="px-3 py-1 rounded-full text-xs font-bold ${
            q.tripType === 'roundtrip' ? 'bg-[#008cff] text-white' : 'text-slate-600'
          }">Round Trip</button>
        </div>
        <select onchange="state.flightQuery.cabin=this.value; loadFlights().then(render)" class="px-2.5 py-1 rounded-full bg-sky-50 border border-sky-200 text-xs font-bold text-sky-800">
          ${['Economy', 'Premium Economy', 'Business']
            .map((c) => `<option value="${c}" ${q.cabin === c ? 'selected' : ''}>${c}</option>`)
            .join('')}
        </select>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-11 gap-2 items-center">
        <div class="sm:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
          <span class="block text-[10px] font-bold text-slate-400 uppercase">From</span>
          <select onchange="state.flightQuery.origin=this.value; loadFlights().then(render)" class="w-full bg-transparent text-sm font-extrabold focus:outline-none">${apOpts(
            q.origin,
            q.dest
          )}</select>
        </div>
        <div class="sm:col-span-1 flex justify-center">
          <button onclick="const t=state.flightQuery.origin; state.flightQuery.origin=state.flightQuery.dest; state.flightQuery.dest=t; loadFlights().then(render)" class="w-9 h-9 rounded-full bg-white border border-sky-200 shadow-sm text-[#008cff] font-bold">⇄</button>
        </div>
        <div class="sm:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
          <span class="block text-[10px] font-bold text-slate-400 uppercase">To</span>
          <select onchange="state.flightQuery.dest=this.value; loadFlights().then(render)" class="w-full bg-transparent text-sm font-extrabold focus:outline-none">${apOpts(
            q.dest,
            q.origin
          )}</select>
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
          <span class="block text-[10px] font-bold text-slate-400 uppercase">Departure</span>
          <input type="date" value="${q.depDate}" onchange="state.flightQuery.depDate=this.value" class="w-full bg-transparent text-xs font-bold mt-0.5 focus:outline-none" />
        </div>
        <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
          <span class="block text-[10px] font-bold text-slate-400 uppercase">Travellers</span>
          <div class="flex items-center justify-between mt-0.5">
            <span class="text-xs font-bold">${q.travellers} Adult(s)</span>
            <div class="flex gap-1">
              <button onclick="state.flightQuery.travellers=Math.max(1, state.flightQuery.travellers-1); render()" class="w-6 h-6 rounded-full bg-white border text-xs font-bold">-</button>
              <button onclick="state.flightQuery.travellers=Math.min(6, state.flightQuery.travellers+1); render()" class="w-6 h-6 rounded-full bg-white border text-xs font-bold">+</button>
            </div>
          </div>
        </div>
        <div class="col-span-2 sm:col-span-1 flex items-center gap-1.5">
          <button onclick="state.flightQuery.stops = state.flightQuery.stops==='nonstop'?'all':'nonstop'; loadFlights().then(render)" class="w-full py-3 rounded-xl text-xs font-bold border ${
            q.stops === 'nonstop' ? 'bg-sky-600 text-white border-sky-600' : 'bg-slate-50 text-slate-700 border-slate-200'
          }">Non-stop Only</button>
        </div>
      </div>
    </section>

    <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
      ${[
        ['price', 'Cheapest'],
        ['duration', 'Fastest'],
        ['departure', 'Early Departure'],
      ]
        .map(
          ([id, lbl]) => `
        <button onclick="state.flightQuery.sort='${id}'; loadFlights().then(render)" class="px-3 py-1.5 rounded-full text-xs font-semibold border ${
          q.sort === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
        }">${lbl}</button>`
        )
        .join('')}
    </div>

    <div class="space-y-3">
      ${
        state.flights.length === 0
          ? `<div class="bg-white rounded-2xl p-8 text-center text-sm text-slate-500 border">No flights found for these filters.</div>`
          : state.flights
              .map((f) => {
                const mult = q.tripType === 'roundtrip' ? 1.9 : 1;
                const price = Math.round(f.price * mult);
                return `
              <article class="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-sm space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2.5">
                    <div class="w-8 h-8 rounded-lg flex items-center justify-center text-white font-black text-xs" style="background:${
                      f.airlineInfo?.color || '#1b3c88'
                    }">${esc(f.airlineCode)}</div>
                    <div>
                      <div class="text-sm font-bold text-slate-900">${esc(f.airline)}</div>
                      <div class="text-[11px] text-slate-500">${esc(f.flightNumber)} · ${esc(f.aircraft)}</div>
                    </div>
                  </div>
                  <div class="flex gap-1.5">
                    ${
                      f.refundable
                        ? '<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">Refundable</span>'
                        : ''
                    }
                    ${
                      f.mealIncluded
                        ? '<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold">Free Meal</span>'
                        : ''
                    }
                  </div>
                </div>

                <div class="grid grid-cols-12 items-center gap-2">
                  <div class="col-span-3">
                    <div class="text-lg font-extrabold text-slate-900">${esc(f.depTime)}</div>
                    <div class="text-xs font-semibold text-slate-500">${esc(f.from)}</div>
                  </div>
                  <div class="col-span-4 text-center">
                    <div class="text-[11px] font-semibold text-slate-500">${fmtDur(f.durationMins)}</div>
                    <div class="w-full h-[2px] bg-slate-200 my-1"></div>
                    <div class="text-[10px] font-bold ${
                      f.stops === 0 ? 'text-emerald-700' : 'text-amber-700'
                    }">${f.stops === 0 ? 'Non-stop' : `1 Stop (${esc(f.stopCity)})`}</div>
                  </div>
                  <div class="col-span-2">
                    <div class="text-lg font-extrabold text-slate-900">${esc(f.arrTime)}</div>
                    <div class="text-xs font-semibold text-slate-500">${esc(f.to)}</div>
                  </div>
                  <div class="col-span-3 text-right">
                    <div class="text-lg font-black text-slate-900">${inr(price)}</div>
                    <div class="text-[10px] text-slate-500">per adult</div>
                  </div>
                </div>

                <div class="pt-2.5 border-t border-slate-100 flex items-center justify-between">
                  <span class="text-[11px] text-slate-500">🧳 ${esc(f.baggage)}</span>
                  <button onclick='openFlightModal(${JSON.stringify(f).replace(/'/g, '&#39;')})' class="jr-btn text-white text-xs font-bold px-4 py-2 rounded-full">Select Seats & Book</button>
                </div>
              </article>`;
              })
              .join('')
      }
    </div>
  </div>`;
}

function renderHotels() {
  const q = state.hotelQuery;
  const cities = ['All', 'Goa', 'Mumbai', 'New Delhi', 'Bengaluru', 'Jaipur', 'Dubai'];
  const nights = getNights();

  return `
  <div class="space-y-4">
    <section class="bg-white rounded-2xl shadow-sm border border-slate-200 p-3.5 sm:p-5 space-y-3">
      <div class="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        ${cities
          .map(
            (c) => `
          <button onclick="state.hotelQuery.city='${c}'; loadHotels().then(render)" class="px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${
            q.city === c ? 'bg-[#008cff] text-white' : 'bg-slate-100 text-slate-700'
          }">${c === 'All' ? 'All Destinations' : c}</button>`
          )
          .join('')}
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div class="bg-slate-50 border rounded-xl p-2">
          <span class="block text-[10px] font-bold text-slate-400 uppercase">Check-in</span>
          <input type="date" value="${q.checkIn}" onchange="state.hotelQuery.checkIn=this.value; render()" class="w-full bg-transparent text-xs font-bold mt-0.5" />
        </div>
        <div class="bg-slate-50 border rounded-xl p-2">
          <span class="block text-[10px] font-bold text-slate-400 uppercase">Check-out (${nights}N)</span>
          <input type="date" value="${q.checkOut}" onchange="state.hotelQuery.checkOut=this.value; render()" class="w-full bg-transparent text-xs font-bold mt-0.5" />
        </div>
        <div class="col-span-2 sm:col-span-1 flex items-center gap-1.5">
          <button onclick="state.hotelQuery.sort='popular'; loadHotels().then(render)" class="flex-1 py-2.5 rounded-xl text-xs font-bold border ${
            q.sort === 'popular' ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-700'
          }">Popular</button>
          <button onclick="state.hotelQuery.sort='price_asc'; loadHotels().then(render)" class="flex-1 py-2.5 rounded-xl text-xs font-bold border ${
            q.sort === 'price_asc' ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-700'
          }">Price Low</button>
        </div>
      </div>
    </section>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
      ${state.hotels
        .map((h) => {
          const isSaved = state.saved.some((s) => s.kind === 'hotel' && s.itemId === h.id);
          return `
        <article class="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm flex flex-col">
          <div class="relative h-44 bg-slate-800">
            <img src="${esc(h.image)}" alt="${esc(h.name)}" class="w-full h-full object-cover" onerror="this.style.display='none'" />
            <div class="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-black/20"></div>
            <button onclick="toggleSave('hotel', '${h.id}')" class="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/90 flex items-center justify-center shadow text-sm">${
            isSaved ? '❤️' : '🤍'
          }</button>
            <div class="absolute bottom-2.5 left-3 right-3 flex items-end justify-between text-white">
              <span class="text-[11px] font-semibold">📍 ${esc(h.city)} · ${esc(h.area)}</span>
              <span class="px-2 py-0.5 rounded-lg bg-emerald-600 text-xs font-extrabold">${h.rating} ★</span>
            </div>
          </div>
          <div class="p-3.5 flex-1 flex flex-col justify-between space-y-3">
            <div>
              <span class="text-[10px] font-bold uppercase text-sky-700">${h.stars}★ ${esc(h.propertyType)}</span>
              <h3 class="text-base font-extrabold text-slate-900 mt-0.5">${esc(h.name)}</h3>
              <p class="text-xs text-slate-500 mt-0.5">${esc(h.distanceText)}</p>
            </div>
            <div class="pt-2.5 border-t border-slate-100 flex items-end justify-between">
              <div>
                <span class="text-xs text-slate-400 line-through">${inr(h.originalPrice)}</span>
                <div class="text-lg font-black text-slate-900">${inr(h.pricePerNight)} <span class="text-xs font-normal text-slate-500">/ night</span></div>
              </div>
              <button onclick='openHotelModal(${JSON.stringify(h).replace(/'/g, '&#39;')})' class="jr-btn text-white text-xs font-bold px-4 py-2 rounded-full">Select Room</button>
            </div>
          </div>
        </article>`;
        })
        .join('')}
    </div>
  </div>`;
}

function renderHolidays() {
  const themes = ['All', 'Beach', 'Honeymoon', 'Nature', 'Heritage', 'International', 'Family'];
  return `
  <div class="space-y-4">
    <section class="bg-white rounded-2xl shadow-sm border border-slate-200 p-3.5 sm:p-5 space-y-3">
      <input type="text" value="${esc(state.pkgQuery.q)}" oninput="state.pkgQuery.q=this.value; loadPackages().then(render)" placeholder="Search Goa, Kashmir, Dubai, Kerala..." class="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:outline-none focus:border-sky-500" />
      <div class="flex gap-1.5 overflow-x-auto no-scrollbar">
        ${themes
          .map(
            (t) => `
          <button onclick="state.pkgQuery.theme='${t}'; loadPackages().then(render)" class="px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${
            state.pkgQuery.theme === t ? 'bg-[#008cff] text-white' : 'bg-slate-100 text-slate-700'
          }">${t}</button>`
          )
          .join('')}
      </div>
    </section>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
      ${state.packages
        .map((p) => {
          const isSaved = state.saved.some((s) => s.kind === 'package' && s.itemId === p.id);
          return `
        <article class="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm flex flex-col">
          <div class="relative h-44 bg-slate-800">
            <img src="${esc(p.image)}" alt="${esc(p.title)}" class="w-full h-full object-cover" onerror="this.style.display='none'" />
            <div class="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-black/20"></div>
            <span class="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">${p.discountPercent}% OFF</span>
            <button onclick="toggleSave('package', '${p.id}')" class="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/90 flex items-center justify-center shadow text-sm">${
            isSaved ? '❤️' : '🤍'
          }</button>
            <div class="absolute bottom-2.5 left-3 right-3 flex items-end justify-between text-white">
              <span class="px-2 py-0.5 rounded bg-white/20 text-[11px] font-bold">${p.nights}N / ${p.days}D</span>
              <span class="px-2 py-0.5 rounded-lg bg-emerald-600 text-xs font-extrabold">${p.rating} ★</span>
            </div>
          </div>
          <div class="p-3.5 flex-1 flex flex-col justify-between space-y-3">
            <div>
              <span class="text-[10px] font-bold uppercase text-sky-700">${esc(p.theme)}</span>
              <h3 class="text-base font-extrabold text-slate-900 mt-0.5">${esc(p.title)}</h3>
              <p class="text-xs text-slate-500 mt-0.5">${esc(p.destination)} · Ex ${esc(p.startingCity)}</p>
              <div class="flex flex-wrap gap-1 mt-2">
                ${p.inclusions
                  .slice(0, 4)
                  .map(
                    (i) => `<span class="px-2 py-0.5 rounded bg-sky-50 text-sky-800 text-[10px] font-semibold">✓ ${esc(i)}</span>`
                  )
                  .join('')}
              </div>
            </div>
            <div class="pt-2.5 border-t border-slate-100 flex items-end justify-between">
              <div>
                <span class="text-xs text-slate-400 line-through">${inr(p.originalPrice)}</span>
                <div class="text-lg font-black text-slate-900">${inr(p.pricePerPerson)} <span class="text-xs font-normal text-slate-500">/ person</span></div>
              </div>
              <button onclick='openPkgModal(${JSON.stringify(p).replace(/'/g, '&#39;')})' class="jr-btn text-white text-xs font-bold px-4 py-2 rounded-full">View Itinerary</button>
            </div>
          </div>
        </article>`;
        })
        .join('')}
    </div>
  </div>`;
}

function renderTrips() {
  if (!state.user) {
    return `
    <div class="bg-white rounded-2xl border p-6 text-center space-y-3">
      <div class="text-3xl">👑</div>
      <h3 class="text-base font-extrabold">Sign in to view My Trips on joyrides.com</h3>
      <p class="text-xs text-slate-500">Access boarding passes, hotel vouchers & JoyClub wallet.</p>
      <button onclick="openAuthModal()" class="jr-btn text-white text-xs font-bold px-5 py-2.5 rounded-full">Login / Create Account</button>
    </div>`;
  }

  const list = state.bookings.filter((b) =>
    state.tripsFilter === 'All' ? true : b.status === state.tripsFilter
  );

  return `
  <div class="space-y-4">
    <section class="jr-hero text-white rounded-2xl p-4 flex items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <h2 class="font-extrabold text-sm">${esc(state.user.name)}</h2>
          <span class="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-[10px] font-bold">${esc(state.user.tier)}</span>
        </div>
        <p class="text-[11px] text-slate-300">${esc(state.user.email)}</p>
        <p class="text-[11px] text-sky-300 font-semibold mt-0.5">JoyCash Wallet: ${inr(state.user.walletBalance)}</p>
      </div>
      <button onclick="logout()" class="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold">Logout</button>
    </section>

    <div class="flex items-center justify-between">
      <h3 class="text-sm font-extrabold">My Bookings (${list.length})</h3>
      <div class="flex gap-1.5">
        ${['All', 'Confirmed', 'Cancelled']
          .map(
            (f) => `
          <button onclick="state.tripsFilter='${f}'; render()" class="px-3 py-1 rounded-full text-xs font-semibold border ${
            state.tripsFilter === f ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
          }">${f}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="space-y-3">
      ${
        list.length === 0
          ? `<div class="bg-white rounded-2xl border p-6 text-center text-xs text-slate-500">No bookings in this view.</div>`
          : list
              .map(
                (b) => `
            <article class="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="text-[10px] font-mono font-bold text-slate-500">${esc(b.id)}</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      b.status === 'Cancelled' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'
                    }">${esc(b.status)}</span>
                  </div>
                  <h4 class="text-sm font-extrabold text-slate-900 mt-0.5">${esc(b.title)}</h4>
                  <p class="text-xs text-slate-500">${esc(b.subtitle)}</p>
                </div>
                <div class="text-right">
                  <div class="text-sm font-black text-slate-900">${inr(b.totalAmount)}</div>
                  ${
                    b.discountApplied > 0
                      ? `<div class="text-[10px] font-semibold text-emerald-600">Saved ${inr(b.discountApplied)}</div>`
                      : ''
                  }
                </div>
              </div>
              <div class="bg-slate-50 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>📅 Travel Date: <strong>${esc(b.travelDate)}</strong></span>
                ${
                  b.details?.pnr
                    ? `<span>PNR: <strong class="font-mono">${esc(b.details.pnr)}</strong> · Seats: <strong>${esc(
                        (b.details.seats || []).join(', ')
                      )}</strong></span>`
                    : ''
                }
                ${
                  b.details?.confirmationNo
                    ? `<span>Voucher: <strong class="font-mono">${esc(b.details.confirmationNo)}</strong></span>`
                    : ''
                }
                ${
                  b.status !== 'Cancelled'
                    ? `<button onclick="cancelBooking('${esc(b.id)}')" class="text-rose-600 font-bold hover:underline">Cancel Booking</button>`
                    : ''
                }
              </div>
            </article>`
              )
              .join('')
      }
    </div>
  </div>`;
}

function render() {
  renderNav();
  const root = document.getElementById('main-content');
  if (state.tab === 'home') root.innerHTML = renderHome();
  else if (state.tab === 'flights') root.innerHTML = renderFlights();
  else if (state.tab === 'hotels') root.innerHTML = renderHotels();
  else if (state.tab === 'holidays') root.innerHTML = renderHolidays();
  else root.innerHTML = renderTrips();
}

window.copyPromo = function (code) {
  navigator.clipboard?.writeText(code).catch(() => {});
  state.copiedPromo = code;
  render();
  setTimeout(() => {
    state.copiedPromo = '';
    render();
  }, 1600);
};

window.toggleSave = async function (kind, itemId) {
  if (!state.user) return openAuthModal();
  const res = await api('/api/saved/toggle', {
    method: 'POST',
    body: JSON.stringify({ kind, itemId }),
  });
  state.saved = res.saved || [];
  render();
};

window.cancelBooking = async function (id) {
  const res = await api(`/api/bookings/${id}/cancel`, { method: 'PATCH' });
  state.bookings = state.bookings.map((b) => (b.id === id ? res.booking : b));
  render();
};

window.logout = function () {
  setUserId('');
  state.user = null;
  state.bookings = [];
  state.saved = [];
  render();
};

// Modals
function openModal(title, subtitle, bodyHtml) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-subtitle').textContent = subtitle;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-root').classList.remove('hidden');
}

window.closeModal = function () {
  document.getElementById('modal-root').classList.add('hidden');
};

window.openAuthModal = function () {
  openModal(
    'Sign In to joyrides.com',
    'Demo account: aarav@joyrides.com / demo',
    `
    <form onsubmit="submitLogin(event)" class="space-y-3">
      <input id="auth-email" type="email" value="aarav@joyrides.com" required class="w-full px-3 py-2.5 rounded-xl border text-sm" placeholder="Email" />
      <input id="auth-pass" type="password" value="demo" required class="w-full px-3 py-2.5 rounded-xl border text-sm" placeholder="Password" />
      <p id="auth-err" class="text-xs text-rose-600 font-semibold hidden"></p>
      <button type="submit" class="w-full jr-btn text-white font-bold py-3 rounded-xl text-sm">Sign In</button>
    </form>
    <hr />
    <form onsubmit="submitRegister(event)" class="space-y-2.5">
      <div class="text-xs font-bold text-slate-700">New to joyrides.com? Create Account</div>
      <input id="reg-name" type="text" required class="w-full px-3 py-2 rounded-xl border text-sm" placeholder="Full Name" />
      <input id="reg-email" type="email" required class="w-full px-3 py-2 rounded-xl border text-sm" placeholder="Email" />
      <input id="reg-pass" type="password" required class="w-full px-3 py-2 rounded-xl border text-sm" placeholder="Password" />
      <button type="submit" class="w-full py-2.5 rounded-xl border border-sky-600 text-sky-700 font-bold text-sm">Register & Get ₹1,500 JoyCash</button>
    </form>`
  );
};

window.submitLogin = async function (e) {
  e.preventDefault();
  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('auth-email').value,
        password: document.getElementById('auth-pass').value,
      }),
    });
    setUserId(res.user.id);
    await loadUserData();
    closeModal();
    render();
  } catch (err) {
    const el = document.getElementById('auth-err');
    el.textContent = err.message;
    el.classList.remove('hidden');
  }
};

window.submitRegister = async function (e) {
  e.preventDefault();
  try {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('reg-name').value,
        email: document.getElementById('reg-email').value,
        password: document.getElementById('reg-pass').value,
      }),
    });
    setUserId(res.user.id);
    await loadUserData();
    closeModal();
    render();
  } catch (err) {
    alert(err.message);
  }
};

let modalCtx = {};

window.openFlightModal = function (flight) {
  const promo = state.meta.promos.find((p) => p.code === 'JOYFLY800');
  modalCtx = { flight, seats: [], promo };
  drawFlightModal();
};

function drawFlightModal() {
  const { flight, seats, promo } = modalCtx;
  const q = state.flightQuery;
  const mult = q.tripType === 'roundtrip' ? 1.9 : 1;
  const base = Math.round(flight.price * mult) * q.travellers;
  const seatFee = seats.reduce((sum, s) => {
    const r = parseInt(s, 10);
    const c = s.replace(/\d+/g, '');
    return sum + (r <= 2 ? 450 : ['A', 'C', 'D', 'F'].includes(c) ? 250 : 0);
  }, 0);
  const taxes = Math.round(base * 0.12);
  const gross = base + seatFee + taxes;
  const disc = calcDiscount(promo, gross, 'flight');
  const total = Math.max(0, gross - disc);

  const cols = ['A', 'B', 'C', 'AISLE', 'D', 'E', 'F'];
  let seatGrid = '';
  for (let r = 1; r <= 10; r++) {
    seatGrid += `<div class="grid grid-cols-7 gap-1 items-center">${cols
      .map((c) => {
        if (c === 'AISLE') return `<span class="text-[10px] text-center text-slate-400">${r}</span>`;
        const sid = `${r}${c}`;
        const occ = (flight.occupiedSeats || []).includes(sid);
        const picked = seats.includes(sid);
        return `<button type="button" ${occ ? 'disabled' : ''} onclick="pickSeat('${sid}')" class="h-7 rounded text-[10px] font-bold border ${
          occ
            ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
            : picked
            ? 'bg-[#008cff] text-white border-[#0066cc]'
            : 'bg-emerald-50 border-emerald-300 text-emerald-800'
        }">${sid}</button>`;
      })
      .join('')}</div>`;
  }

  openModal(
    `${flight.airline} · ${flight.from} → ${flight.to}`,
    `${flight.flightNumber} · ${q.depDate} · ${q.travellers} Traveller(s)`,
    `
    <div class="bg-slate-50 rounded-2xl p-3 border space-y-2">
      <div class="flex justify-between text-xs font-bold">
        <span>Pick ${q.travellers} Seat(s)</span>
        <span class="text-sky-700">${seats.length ? seats.join(', ') : 'Auto-assign free'}</span>
      </div>
      <div class="bg-white rounded-xl p-2 border max-h-48 overflow-y-auto space-y-1">${seatGrid}</div>
    </div>
    <input id="fl-pax" type="text" value="${esc(state.user?.name || 'Aarav Sharma')}" class="w-full px-3 py-2 rounded-xl border text-sm" placeholder="Primary Passenger Name" />
    <div class="bg-slate-900 text-white rounded-2xl p-3.5 text-xs space-y-1">
      <div class="flex justify-between text-slate-300"><span>Base + Taxes</span><span>${inr(base + taxes)}</span></div>
      <div class="flex justify-between text-slate-300"><span>Seat Fee</span><span>${seatFee ? inr(seatFee) : 'Free'}</span></div>
      ${disc > 0 ? `<div class="flex justify-between text-emerald-400 font-semibold"><span>Promo (${promo.code})</span><span>-${inr(disc)}</span></div>` : ''}
      <div class="pt-2 border-t border-white/15 flex justify-between font-extrabold text-sm"><span>Total</span><span class="text-sky-300 text-base">${inr(total)}</span></div>
    </div>
    <button onclick="confirmFlightBooking(${total}, ${disc})" class="w-full jr-btn text-white font-bold py-3 rounded-xl text-sm">${
      state.user ? `Pay ${inr(total)} & Confirm` : 'Sign In to Book'
    }</button>`
  );
}

window.pickSeat = function (sid) {
  const max = state.flightQuery.travellers;
  const idx = modalCtx.seats.indexOf(sid);
  if (idx >= 0) modalCtx.seats.splice(idx, 1);
  else {
    if (modalCtx.seats.length >= max) modalCtx.seats.shift();
    modalCtx.seats.push(sid);
  }
  drawFlightModal();
};

window.confirmFlightBooking = async function (total, disc) {
  if (!state.user) return openAuthModal();
  const f = modalCtx.flight;
  const q = state.flightQuery;
  const seats = modalCtx.seats.length ? modalCtx.seats : ['12A'];
  const pnr = Math.random().toString(36).substring(2, 8).toUpperCase();
  const res = await api('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      type: 'flight',
      title: `${f.from} → ${f.to}`,
      subtitle: `${f.airline} ${f.flightNumber} · ${f.stops === 0 ? 'Non-stop' : '1 Stop'} · ${q.cabin}`,
      travelDate: q.depDate,
      totalAmount: total,
      discountApplied: disc,
      promoCode: modalCtx.promo?.code || null,
      details: { pnr, seats, passenger: document.getElementById('fl-pax').value },
    }),
  });
  state.bookings.unshift(res.booking);
  closeModal();
  switchTab('trips');
};

window.openHotelModal = function (hotel) {
  const promo = state.meta.promos.find((p) => p.code === 'JOYSTAY15');
  modalCtx = { hotel, room: hotel.rooms[0], promo };
  drawHotelModal();
};

function drawHotelModal() {
  const { hotel, room, promo } = modalCtx;
  const nights = getNights();
  const gross = Math.round(room.price * nights * 1.12);
  const disc = calcDiscount(promo, gross, 'hotel');
  const total = Math.max(0, gross - disc);

  openModal(
    hotel.name,
    `${hotel.area} · ${nights} Night(s)`,
    `
    <p class="text-xs text-slate-600">${esc(hotel.description)}</p>
    <div class="space-y-2">
      ${hotel.rooms
        .map(
          (r) => `
        <button type="button" onclick="selectHotelRoom('${r.id}')" class="w-full text-left p-3 rounded-xl border ${
            room.id === r.id ? 'border-[#008cff] bg-sky-50' : 'border-slate-200'
          }">
          <div class="flex justify-between font-bold text-sm"><span>${esc(r.name)}</span><span>${inr(r.price)}/N</span></div>
          <div class="text-[11px] text-slate-500 mt-0.5">${esc(r.size)} · ${esc(r.mealPlan)}</div>
        </button>`
        )
        .join('')}
    </div>
    <div class="bg-slate-900 text-white rounded-2xl p-3.5 text-xs space-y-1">
      <div class="flex justify-between text-slate-300"><span>Stay + 12% Taxes</span><span>${inr(gross)}</span></div>
      ${disc > 0 ? `<div class="flex justify-between text-emerald-400 font-semibold"><span>Promo (${promo.code})</span><span>-${inr(disc)}</span></div>` : ''}
      <div class="pt-2 border-t border-white/15 flex justify-between font-extrabold text-sm"><span>Total</span><span class="text-sky-300 text-base">${inr(total)}</span></div>
    </div>
    <button onclick="confirmHotelBooking(${total}, ${disc})" class="w-full jr-btn text-white font-bold py-3 rounded-xl text-sm">${
      state.user ? `Pay ${inr(total)} & Reserve` : 'Sign In to Reserve'
    }</button>`
  );
}

window.selectHotelRoom = function (rid) {
  modalCtx.room = modalCtx.hotel.rooms.find((r) => r.id === rid) || modalCtx.hotel.rooms[0];
  drawHotelModal();
};

window.confirmHotelBooking = async function (total, disc) {
  if (!state.user) return openAuthModal();
  const { hotel, room, promo } = modalCtx;
  const nights = getNights();
  const res = await api('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      type: 'hotel',
      title: hotel.name,
      subtitle: `${hotel.city} · ${room.name} · ${nights} Night(s)`,
      travelDate: state.hotelQuery.checkIn,
      totalAmount: total,
      discountApplied: disc,
      promoCode: promo?.code || null,
      details: { confirmationNo: `JR-HT-${Math.floor(1000 + Math.random() * 9000)}` },
    }),
  });
  state.bookings.unshift(res.booking);
  closeModal();
  switchTab('trips');
};

window.openPkgModal = function (pkg) {
  const promo = state.meta.promos.find((p) => p.code === 'JOYHOLIDAY');
  modalCtx = { pkg, travellers: 2, promo };
  drawPkgModal();
};

function drawPkgModal() {
  const { pkg, travellers, promo } = modalCtx;
  const gross = pkg.pricePerPerson * travellers;
  const disc = calcDiscount(promo, gross, 'package');
  const total = Math.max(0, gross - disc);

  openModal(
    pkg.title,
    `${pkg.nights}N/${pkg.days}D · ${pkg.destination}`,
    `
    <div class="space-y-2 max-h-56 overflow-y-auto">
      ${pkg.itinerary
        .map(
          (i) => `
        <div class="p-2.5 rounded-xl bg-slate-50 border text-xs">
          <div class="font-bold text-sky-800">Day ${i.day}: ${esc(i.title)}</div>
          <div class="text-slate-600 mt-0.5">${esc(i.desc)}</div>
        </div>`
        )
        .join('')}
    </div>
    <div class="flex items-center justify-between bg-slate-50 border rounded-xl p-2.5 text-xs font-bold">
      <span>Travellers: ${travellers} Adults</span>
      <div class="flex gap-1.5">
        <button type="button" onclick="modalCtx.travellers=Math.max(1,modalCtx.travellers-1); drawPkgModal()" class="w-7 h-7 rounded-full bg-white border">-</button>
        <button type="button" onclick="modalCtx.travellers=Math.min(8,modalCtx.travellers+1); drawPkgModal()" class="w-7 h-7 rounded-full bg-white border">+</button>
      </div>
    </div>
    <div class="bg-slate-900 text-white rounded-2xl p-3.5 text-xs space-y-1">
      <div class="flex justify-between text-slate-300"><span>${travellers} × ${inr(pkg.pricePerPerson)}</span><span>${inr(gross)}</span></div>
      ${disc > 0 ? `<div class="flex justify-between text-emerald-400 font-semibold"><span>Promo (${promo.code})</span><span>-${inr(disc)}</span></div>` : ''}
      <div class="pt-2 border-t border-white/15 flex justify-between font-extrabold text-sm"><span>Total</span><span class="text-sky-300 text-base">${inr(total)}</span></div>
    </div>
    <button onclick="confirmPkgBooking(${total}, ${disc})" class="w-full jr-btn text-white font-bold py-3 rounded-xl text-sm">${
      state.user ? `Pay ${inr(total)} & Book Holiday` : 'Sign In to Book'
    }</button>`
  );
}

window.confirmPkgBooking = async function (total, disc) {
  if (!state.user) return openAuthModal();
  const { pkg, travellers, promo } = modalCtx;
  const res = await api('/api/bookings', {
    method: 'POST',
    body: JSON.stringify({
      type: 'package',
      title: pkg.title,
      subtitle: `${pkg.nights}N/${pkg.days}D · ${pkg.destination} · ${travellers} Adults`,
      travelDate: '2026-12-28',
      totalAmount: total,
      discountApplied: disc,
      promoCode: promo?.code || null,
      details: { travellers },
    }),
  });
  state.bookings.unshift(res.booking);
  closeModal();
  switchTab('trips');
};

(async function init() {
  state.meta = await api('/api/meta');
  await Promise.all([loadUserData(), loadFlights(), loadHotels(), loadPackages()]);
  render();
})();
