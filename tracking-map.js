/* ═══════════════════════════════════════════════════════
   BLINK — خريطة تتبع السائق لتطبيق الزبون (الإصدار 2)
   OpenFreeMap (نمط Positron) + MapLibre GL — مجانية، بدون مفتاح API
   أسماء الشوارع وأرقام المباني والمحلات مخفية عمداً
   تتطلب تحميل maplibre-gl قبل هذا الملف
═══════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

  // خريطة احتياطية (بلاطات OSM العادية) إن لم تُحمَّل خريطة OpenFreeMap خلال 8 ثوانٍ
  // ملاحظة: هذه الخريطة الاحتياطية تُظهر أسماء الشوارع لأنها مرسومة داخل الصور
  var FALLBACK_AFTER_MS = 8000;
  var FALLBACK_STYLE = {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
      }
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }]
  };

  var DEFAULT_CENTER = [-1.9, 34.68];
  var KINDS = ["restaurant", "customer", "driver"];
  var Z_INDEX = { restaurant: 1, customer: 2, driver: 3 };
  // أيقونات Lucide (نفس مكتبة الموقع): utensils / house / bike
  var PINS = {
    restaurant: {
      color: "#F59E0B",
      svg: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>'
    },
    customer: {
      color: "#3B2A1A",
      svg: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'
    },
    driver: {
      color: "#111827",
      svg: '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>'
    }
  };

  // طبقات تُخفى بالكامل (أسماء الشوارع، أرقام المباني، المحلات)
  var HIDDEN_SOURCE_LAYERS = ["transportation_name", "housenumber", "poi"];
  var STREET_LABEL_ID = /(road|highway|street|motorway|trunk|primary|secondary|tertiary|tunnel|bridge|path|ferry).*(label|name|shield|ref)|housenumber/i;

  var state = {
    map: null,
    containerId: null,
    loaded: false,
    want: { restaurant: null, customer: null, driver: null },
    markers: { restaurant: null, customer: null, driver: null },
    driverPos: null,
    anim: null,
    timer: null,
    sig: "",
    getPadding: null,
    styleInjected: false,
  route: null
  };

  /* ---------- أدوات مساعدة ---------- */

  // يقبل {lat,lng} أو {latitude,longitude} أو [lat,lng] ويعيد [lng,lat] أو null (الصفر قيمة صحيحة)
  function toLngLat(p) {
    if (!p) return null;
    var lat, lng;
    if (Array.isArray(p)) {
      lat = Number(p[0]); lng = Number(p[1]);
    } else if (typeof p === "object") {
      lat = Number(p.lat !== undefined ? p.lat : (p.latitude !== undefined ? p.latitude : p._lat));
      lng = Number(p.lng !== undefined ? p.lng : (p.lon !== undefined ? p.lon : (p.longitude !== undefined ? p.longitude : p._long)));
    } else {
      return null;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return [lng, lat];
  }

  function injectStyle() {
    if (state.styleInjected) return;
    state.styleInjected = true;
    var css =
      ".blink-pin{width:40px;height:40px;border-radius:50%;background:#fff;border:3px solid var(--c,#3B2A1A);" +
      "display:flex;align-items:center;justify-content:center;font-size:20px;line-height:1;" +
     
            "box-shadow:0 2px 8px rgba(0,0,0,.28);box-sizing:border-box;user-select:none}" +
      ".blink-pin svg{display:block;flex:none;pointer-events:none}" +
      ".blink-pin.driver{animation:blinkPulse 2s infinite}" +
      "@keyframes blinkPulse{0%{box-shadow:0 0 0 0 rgba(17,24,39,.55)}70%{box-shadow:0 0 0 14px rgba(17,24,39,0)}100%{box-shadow:0 0 0 0 rgba(17,24,39,0)}}";
    var el = document.createElement("style");
    el.textContent = css;
    document.head.appendChild(el);
  }

  function makePin(kind) {
    var d = document.createElement("div");
    d.className = "blink-pin " + kind;
    d.style.setProperty("--c", PINS[kind].color);
    d.style.zIndex = String(Z_INDEX[kind]);
    d.innerHTML =
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" ' +
      'fill="none" stroke="' + PINS[kind].color + '" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + PINS[kind].svg + '</svg>';
    return d;
  }

  function normPadding(p) {
    if (typeof p === "number") return { top: p, bottom: p, left: p, right: p };
    if (p && typeof p === "object") {
      return {
        top: Number(p.top) || 0, bottom: Number(p.bottom) || 0,
        left: Number(p.left) || 0, right: Number(p.right) || 0
      };
    }
    return { top: 60, bottom: 60, left: 60, right: 60 };
  }

  function hideStreetNames(map) {
    var layers = (map.getStyle() || {}).layers || [];
    layers.forEach(function (l) {
      if (l.type !== "symbol") return;
      var hide = HIDDEN_SOURCE_LAYERS.indexOf(l["source-layer"]) !== -1 || STREET_LABEL_ID.test(l.id || "");
      if (hide) {
        try { map.setLayoutProperty(l.id, "visibility", "none"); } catch (e) { /* تجاهل */ }
      }
    });
  }

  function stopAnim() {
    if (state.anim) { cancelAnimationFrame(state.anim); state.anim = null; }
  }
  function clearTimer() {
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
  }
  function clearMarkers() {
    KINDS.forEach(function (k) {
      if (state.markers[k]) { try { state.markers[k].remove(); } catch (e) { /* تجاهل */ } }
      state.markers[k] = null;
    });
    state.driverPos = null;
    state.sig = "";
  }

  /* ---------- العلامات والحركة ---------- */

  function placeMarker(kind, lngLat) {
    if (!lngLat) {
      if (state.markers[kind]) { state.markers[kind].remove(); state.markers[kind] = null; }
      return;
    }
    if (!state.markers[kind]) {
      state.markers[kind] = new window.maplibregl.Marker({ element: makePin(kind) })
        .setLngLat(lngLat)
        .addTo(state.map);
    } else {
      state.markers[kind].setLngLat(lngLat);
    }
  }

  function moveDriver(to) {
    if (!to) {
      stopAnim();
      if (state.markers.driver) { state.markers.driver.remove(); state.markers.driver = null; }
      state.driverPos = null;
      return;
    }
    if (!state.markers.driver || !state.driverPos) {
      stopAnim();
      placeMarker("driver", to);
      state.driverPos = to;
      return;
    }
    var from = state.driverPos;
    if (from[0] === to[0] && from[1] === to[1]) return;

    stopAnim();
    var start = performance.now();
    var DURATION = 1000;
    function step(now) {
      var t = Math.min(1, (now - start) / DURATION);
      var cur = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      if (state.markers.driver) state.markers.driver.setLngLat(cur);
      state.driverPos = cur;
      if (t < 1) {
        state.anim = requestAnimationFrame(step);
      } else {
        state.anim = null;
        state.driverPos = to;
        // إن خرج السائق من حدود الشاشة نعيد ضبط العرض
        if (state.map && !state.map.getBounds().contains(to)) fit(true);
      }
    }
    state.anim = requestAnimationFrame(step);
  }
  /* ---------- مسار التوصيل ---------- */
  function applyRoute() {
    var map = state.map;
    if (!map || !state.loaded) return;
    try {
      var src = map.getSource("blink-route");
      var coords = state.route;

      if (!coords || coords.length < 2) {
        if (map.getLayer("blink-route-line")) map.removeLayer("blink-route-line");
        if (map.getLayer("blink-route-casing")) map.removeLayer("blink-route-casing");
        if (src) map.removeSource("blink-route");
        return;
      }

      var data = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } };
      if (src) { src.setData(data); return; }

      map.addSource("blink-route", { type: "geojson", data: data });
      map.addLayer({
        id: "blink-route-casing", type: "line", source: "blink-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.9 }
      });
      map.addLayer({
        id: "blink-route-line", type: "line", source: "blink-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#3B2A1A", "line-width": 4 }
      });
    } catch (e) {
      console.warn("BlinkTrackingMap: route", e);
    }
  }

  function setRoute(coords) {
    state.route = Array.isArray(coords) ? coords : null;
    applyRoute();
  }
  function apply() {
    if (!state.map || !state.loaded) return;
    placeMarker("restaurant", state.want.restaurant);
    
    placeMarker("customer", state.want.customer);
    moveDriver(state.want.driver);
    applyRoute();

    // نعيد ضبط العرض فقط عند ظهور/اختفاء نقطة (وليس مع كل حركة للسائق)
    var sig = KINDS.map(function (k) { return state.want[k] ? 1 : 0; }).join("");
    if (sig !== state.sig) {
      var first = state.sig === "";
      state.sig = sig;
      fit(!first);
    }
  }

  // يعرض كل النقاط (ويحترم الجزء الذي تغطيه الورقة السفلية عبر getPadding)
  function fit(animate) {
    var map = state.map;
    if (!map || !state.loaded) return;
    var pts = KINDS.map(function (k) {
      return (k === "driver" && state.driverPos) ? state.driverPos : state.want[k];
    }).filter(Boolean);
    if (!pts.length) return;

    var pad;
    try { pad = normPadding(state.getPadding ? state.getPadding() : 60); } catch (e) { pad = normPadding(60); }
    var duration = animate === false ? 0 : 600;

    if (pts.length === 1) {
      map.easeTo({ center: pts[0], zoom: 15, padding: pad, duration: duration });
      return;
    }
    var b = new window.maplibregl.LngLatBounds(pts[0], pts[0]);
    pts.forEach(function (p) { b.extend(p); });
    map.fitBounds(b, { padding: pad, maxZoom: 16, duration: duration });
  }

  /* ---------- إنشاء الخريطة ---------- */

  function buildMap(container, style, isFallback) {
    var center = state.want.driver || state.want.customer || state.want.restaurant || DEFAULT_CENTER;
    var map;
    try {
      map = new window.maplibregl.Map({
        container: container,
        style: style,
        center: center,
        zoom: 14,
        attributionControl: false
      });
    } catch (err) {
      console.warn("BlinkTrackingMap: تعذر إنشاء الخريطة", err);
      state.map = null;
      return false;
    }
    state.map = map;
    state.loaded = false;

    // الإسناد (OpenStreetMap/OpenMapTiles) مطلوب، ونضعه أعلى الخريطة حتى لا تغطيه الورقة السفلية
    map.addControl(new window.maplibregl.AttributionControl({ compact: true }), "top-right");
    map.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", function () {
      if (state.map !== map) return;
      state.loaded = true;
      clearTimer();
      if (!isFallback) hideStreetNames(map);
      apply();
    });
    map.on("error", function (e) {
      console.warn("BlinkTrackingMap:", e && e.error ? e.error.message : e);
    });

    if (!isFallback) {
      clearTimer();
      state.timer = setTimeout(function () {
        if (state.map !== map || state.loaded) return;
        console.warn("BlinkTrackingMap: لم تُحمَّل OpenFreeMap، سيتم استخدام الخريطة الاحتياطية");
        switchToFallback();
      }, FALLBACK_AFTER_MS);
    }
    return true;
  }

  function switchToFallback() {
    var container = document.getElementById(state.containerId);
    if (!container || !state.map) return;
    stopAnim();
    clearMarkers();
    try { state.map.remove(); } catch (e) { /* تجاهل */ }
    state.map = null;
    buildMap(container, FALLBACK_STYLE, true);
  }

  /* ---------- الواجهة العامة ---------- */

  // ينشئ الخريطة. يعيد true عند النجاح و false عند الفشل (مثلاً بدون WebGL)
  // opts: { customer, restaurant, driver, getPadding }
  function create(containerId, opts) {
    opts = opts || {};
    destroy();

    var container = document.getElementById(containerId);
    if (!container || !window.maplibregl) {
      console.warn("BlinkTrackingMap: الحاوية أو مكتبة maplibre-gl غير موجودة");
      return false;
    }
    injectStyle();
    state.containerId = containerId;
    state.getPadding = typeof opts.getPadding === "function" ? opts.getPadding : null;
    KINDS.forEach(function (k) { state.want[k] = toLngLat(opts[k]); });

    return buildMap(container, STYLE_URL, false);
  }

  // يحدّث نقاطاً (أي مفتاح غير مذكور يبقى كما هو، وقيمة null أو غير صالحة تحذف العلامة)
  function update(opts) {
    if (!opts) return;
    KINDS.forEach(function (k) {
      if (opts[k] !== undefined) state.want[k] = toLngLat(opts[k]);
    });
    apply();
  }

  function updateDriver(p) { update({ driver: p }); }

  function destroy() {
    stopAnim();
    clearTimer();
    clearMarkers();
    if (state.map) { try { state.map.remove(); } catch (e) { /* تجاهل */ } }
    state.map = null;
    state.loaded = false;
    state.want = { restaurant: null, customer: null, driver: null };
    state.route = null;
  }

  function isReady() { return !!(state.map && state.loaded); }

  window.BlinkTrackingMap = {
    create: create,
    update: update,
    updateDriver: updateDriver,
    setRoute: setRoute,
    fit: function (animate) { fit(animate); },
    destroy: destroy,
    isReady: isReady
  };
})();
