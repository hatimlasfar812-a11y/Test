import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { collection, doc, query, onSnapshot, serverTimestamp, writeBatch } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

/* ===== TEXT: [ar, fr, en] ===== */
const TEXT = {
  title: ["أين نوصّل طلبك؟", "Où livrer votre commande ?", "Where should we deliver?"],
  mine: ["موقعي الحالي", "Ma position actuelle", "My current location"],
  picked: ["الموقع المحدد على الخريطة", "Point choisi sur la carte", "Point selected on map"],
  loading: ["جاري تحديد الموقع…", "Localisation en cours…", "Locating…"],
  denied: ["إذن الموقع مرفوض. حرّك الخريطة لتحديد موقعك.", "Accès refusé. Déplacez la carte.", "Permission denied. Move the map instead."],
  failed: ["تعذر تحديد الموقع. اضغط لإعادة المحاولة.", "Localisation impossible. Touchez pour réessayer.", "Could not locate. Tap to retry."],
  noName: ["تعذر جلب العنوان. اضغط لإعادة المحاولة.", "Adresse introuvable. Touchez pour réessayer.", "Address lookup failed. Tap to retry."],
  add: ["إضافة عنوان جديد", "Ajouter une adresse", "Add new address"],
  edit: ["تعديل العنوان", "Modifier l’adresse", "Edit address"],
  empty: ["لا توجد عناوين محفوظة", "Aucune adresse enregistrée", "No saved addresses"],
  loadErr: ["تعذر تحميل العناوين", "Chargement des adresses impossible", "Could not load addresses"],
  searchPh: ["ابحث عن منطقة أو شارع…", "Quartier ou rue…", "Search area or street…"],
  search: ["بحث", "Rechercher", "Search"],
  noResults: ["لا توجد نتائج", "Aucun résultat", "No results"],
  searchErr: ["تعذر البحث. حاول مجدداً.", "Recherche impossible. Réessayez.", "Search failed. Try again."],
  hint: ["اسحب الدبوس أو المس الخريطة لتحديد الموقع", "Glissez le repère ou touchez la carte", "Drag the pin or tap the map"],
  home: ["المنزل", "Domicile", "Home"], work: ["العمل", "Travail", "Work"], other: ["آخر", "Autre", "Other"],
  full: ["العنوان الكامل *", "Adresse complète *", "Full address *"],
  details: ["تفاصيل إضافية (اختياري)", "Détails (facultatif)", "Details (optional)"],
  phone: ["رقم الهاتف (اختياري)", "Téléphone (facultatif)", "Phone (optional)"],
  def: ["تعيين كعنوان افتراضي", "Adresse par défaut", "Set as default"],
  cancel: ["إلغاء", "Annuler", "Cancel"], save: ["حفظ", "Enregistrer", "Save"], close: ["إغلاق", "Fermer", "Close"],
  required: ["أدخل العنوان", "Saisissez l’adresse", "Enter the address"],
  saved: ["تم الحفظ بنجاح", "Enregistré", "Saved"],
  saveErr: ["فشل الحفظ", "Échec de l’enregistrement", "Save failed"]
};
const lang = (document.documentElement.lang || "ar").slice(0, 2);
const t = key => TEXT[key][{ ar: 0, fr: 1, en: 2 }[lang] ?? 0];

const $ = id => document.getElementById(id);
const OUJDA = [34.6814, -1.9086];
const TILES = "https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png";
const refreshIcons = () => { try { window.lucide?.createIcons(); } catch (e) {} };
const escapeHtml = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let user = null, addresses = [], unsubscribe = null;
let mainMap = null, pickerMap = null, marker = null;
let pick = { lat: OUJDA[0], lng: OUJDA[1] };   // إحداثيات النافذة فقط
let selectedType = "home", editingId = null, autoFilled = "";

function showToast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  $("toastContainer").appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

/* ===== GEO SERVICES ===== */
async function nominatim(path) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/${path}&format=json&accept-language=${lang}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error("geocode " + res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}
const shortName = name => String(name || "").split(",").slice(0, 3).join(",");
async function reverse(lat, lng) {
  const name = shortName((await nominatim(`reverse?lat=${lat}&lon=${lng}`)).display_name);
  if (!name) throw new Error("no address");
  return name;
}
const getPosition = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject({ code: 0 });
  const guard = setTimeout(() => reject({ code: 3 }), 15000); // سفاري قد لا يرد أبداً
  navigator.geolocation.getCurrentPosition(
    p => { clearTimeout(guard); resolve([p.coords.latitude, p.coords.longitude]); },
    e => { clearTimeout(guard); reject(e); },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
});

/* ===== CURRENT / MAP-PICKED SPOT ===== */
let spot = null, seq = 0, retry = locate, busy = false;
function showSpot(label, text) { $("currentLabel").textContent = t(label); $("currentAddressText").textContent = text; }

async function resolveSpot(lat, lng, label, id) {
  showSpot(label, t("loading"));
  try {
    const address = await reverse(lat, lng);
    if (id !== seq) return;
    spot = { lat, lng, address };
    showSpot(label, address);
  } catch (e) {
    if (id !== seq) return;
    retry = () => resolveSpot(lat, lng, label, ++seq);
    showSpot(label, t("noName"));
  }
  busy = false;
}
async function locate() {
  const id = ++seq;
  spot = null; busy = true; retry = locate;
  showSpot("mine", t("loading"));
  try {
    const [lat, lng] = await getPosition();
    if (id !== seq) return;
    mainMap?.setView([lat, lng], 16);
    await resolveSpot(lat, lng, "mine", id);
  } catch (e) {
    if (id !== seq) return;
    busy = false;
    showSpot("mine", t(e.code === 1 ? "denied" : "failed"));
  }
}
function choose({ address, lat, lng }) {
  localStorage.setItem("selectedAddress", address);
  if (lat && lng) {
    localStorage.setItem("latitude", String(lat));
    localStorage.setItem("longitude", String(lng));
  } else {
    localStorage.removeItem("latitude");
    localStorage.removeItem("longitude");
  }
  window.location.href = "index.html";
}
window.useCurrentLocation = () => { if (spot) choose(spot); else if (!busy) retry(); };

/* ===== MAIN MAP ===== */
function initMainMap() {
  if (typeof L === "undefined") return;
  mainMap = L.map("mapContainer", { center: OUJDA, zoom: 15, zoomControl: false, attributionControl: false });
  L.tileLayer(TILES, { maxZoom: 19 }).addTo(mainMap);
  mainMap.on("dragstart", () => { seq++; spot = null; busy = true; showSpot("picked", t("loading")); });
  mainMap.on("dragend", () => { const c = mainMap.getCenter(); resolveSpot(c.lat, c.lng, "picked", ++seq); });
  new ResizeObserver(() => mainMap.invalidateSize()).observe($("mapContainer"));
}

/* ===== SAVED ADDRESSES ===== */
function listen() {
  unsubscribe?.();
  unsubscribe = onSnapshot(query(collection(db, "users", user.uid, "addresses")), snap => {
    addresses = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
    render();
  }, err => {
    console.error("addresses:", err.code);
    $("addressesList").innerHTML = `<p class="list-note">${t("loadErr")}</p>`;
  });
}
function render() {
  const icon = { home: "home", work: "briefcase" };
  $("addressesList").innerHTML = addresses.length ? addresses.map(a => `
    <div class="address-item-sheet" onclick="selectAddress('${a.id}')">
      <div class="item-icon"><i data-lucide="${icon[a.type] || "map-pin"}"></i></div>
      <div class="item-text"><strong>${TEXT[a.type] ? t(a.type) : escapeHtml(a.title)}</strong><span>${escapeHtml(a.address)}</span></div>
      <button class="edit-btn" aria-label="${t("edit")}" onclick="event.stopPropagation(); editAddress('${a.id}')"><i data-lucide="pencil"></i></button>
    </div>`).join("") : `<p class="list-note">${t("empty")}</p>`;
  refreshIcons();
}
window.selectAddress = id => { const a = addresses.find(x => x.id === id); if (a) choose(a); };

/* ===== MODAL ===== */
function movePin(lat, lng) {
  pick = { lat, lng };
  marker?.setLatLng([lat, lng]);
  pickerMap?.setView([lat, lng], 16);
}
function fillAddress(name) {
  const input = $("addressInput");
  if (!input.value.trim() || input.value === autoFilled) input.value = autoFilled = name;
}
async function pinMoved(lat, lng) {
  movePin(lat, lng);
  try {
    const name = await reverse(lat, lng);
    if (pick.lat === lat && pick.lng === lng) fillAddress(name);
  } catch (e) { showToast(t("noName")); }
}
function setType(type) {
  selectedType = type;
  document.querySelectorAll(".type-tab").forEach(b => b.classList.toggle("active", b.dataset.type === type));
}
function openModal(addr) {
  editingId = addr?.id || null;
  autoFilled = "";
  $("modalTitle").textContent = t(addr ? "edit" : "add");
  $("addressInput").value = addr?.address || "";
  $("detailsInput").value = addr?.details || "";
  $("phoneInput").value = addr?.phone || "";
  $("defaultToggle").checked = !!addr?.isDefault;
  $("addressSearchInput").value = "";
  $("searchSuggestions").classList.add("hidden");
  setType(addr?.type || "home");
  const center = mainMap?.getCenter() || { lat: OUJDA[0], lng: OUJDA[1] };
  pick = { lat: addr?.lat || center.lat, lng: addr?.lng || center.lng };
  $("addressModal").classList.remove("hidden");
  setTimeout(() => {
    if (typeof L === "undefined") return;
    if (!pickerMap) {
      pickerMap = L.map("mapPicker", { center: [pick.lat, pick.lng], zoom: 16 });
      L.tileLayer(TILES, { maxZoom: 19 }).addTo(pickerMap);
      marker = L.marker([pick.lat, pick.lng], { draggable: true }).addTo(pickerMap);
      marker.on("dragend", () => { const p = marker.getLatLng(); pinMoved(p.lat, p.lng); });
      pickerMap.on("click", e => pinMoved(e.latlng.lat, e.latlng.lng));
    }
    pickerMap.invalidateSize();
    movePin(pick.lat, pick.lng);
  }, 300);
}
window.editAddress = id => { const a = addresses.find(x => x.id === id); if (a) openModal(a); };
window.closeAddressModal = () => { $("addressModal").classList.add("hidden"); editingId = null; };

/* البحث عند الضغط فقط: Nominatim يمنع الإكمال التلقائي */
async function search() {
  const q = $("addressSearchInput").value.trim(), box = $("searchSuggestions");
  if (q.length < 2) return;
  box.classList.remove("hidden");
  box.innerHTML = `<p>${t("loading").replace(/.*/, "…")}</p>`;
  try {
    const results = await nominatim(`search?q=${encodeURIComponent(q)}&countrycodes=ma&limit=5`);
    box.innerHTML = results.length ? "" : `<p>${t("noResults")}</p>`;
    results.forEach(r => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = shortName(r.display_name);
      b.onclick = () => { movePin(+r.lat, +r.lon); $("addressInput").value = autoFilled = b.textContent; box.classList.add("hidden"); };
      box.appendChild(b);
    });
  } catch (e) { box.innerHTML = `<p>${t("searchErr")}</p>`; }
}

/* ===== SAVE ===== */
async function save() {
  const address = $("addressInput").value.trim();
  if (!address) return showToast(t("required"));
  if (!user || !navigator.onLine) return showToast(t("saveErr"));
  const data = {
    title: TEXT[selectedType][0], address,
    details: $("detailsInput").value.trim(), phone: $("phoneInput").value.trim(),
    type: selectedType, lat: pick.lat, lng: pick.lng,
    isDefault: $("defaultToggle").checked, updatedAt: serverTimestamp()
  };
  $("saveAddressBtn").disabled = true;
  try {
    const col = collection(db, "users", user.uid, "addresses");
    const ref = editingId ? doc(col, editingId) : doc(col);
    const batch = writeBatch(db);
    if (editingId) batch.update(ref, data);
    else batch.set(ref, { ...data, createdAt: serverTimestamp() });
    if (data.isDefault) addresses.filter(a => a.isDefault && a.id !== ref.id)
      .forEach(a => batch.update(doc(col, a.id), { isDefault: false }));
    await batch.commit();
    if (data.isDefault) {
      localStorage.setItem("selectedAddress", address);
      localStorage.setItem("latitude", String(pick.lat));
      localStorage.setItem("longitude", String(pick.lng));
    }
    window.closeAddressModal();
    showToast(t("saved"));
  } catch (err) {
    console.error("save:", err.code);
    showToast(t("saveErr"));
  } finally { $("saveAddressBtn").disabled = false; }
}

/* ===== BOOT ===== */
document.querySelectorAll("[data-t]").forEach(el => el.textContent = t(el.dataset.t));
document.querySelectorAll("[data-ph]").forEach(el => el.placeholder = t(el.dataset.ph));
document.querySelectorAll("[data-label]").forEach(el => el.setAttribute("aria-label", t(el.dataset.label)));
$("addAddressBtn").addEventListener("click", () => openModal());
$("saveAddressBtn").addEventListener("click", save);
$("searchGoBtn").addEventListener("click", search);
$("addressSearchInput").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); search(); } });
$("locateBtn").addEventListener("click", locate);
$("gpsBtn").addEventListener("click", async () => {
  try { const [lat, lng] = await getPosition(); await pinMoved(lat, lng); }
  catch (e) { showToast(t(e.code === 1 ? "denied" : "failed")); }
});
document.querySelectorAll(".type-tab").forEach(b => b.addEventListener("click", () => setType(b.dataset.type)));
let startY = null;
$("sheetHandle").addEventListener("pointerdown", e => { startY = e.clientY; e.target.setPointerCapture(e.pointerId); });
$("sheetHandle").addEventListener("pointerup", e => {
  const dy = e.clientY - startY, sheet = $("bottomSheet");
  if (Math.abs(dy) < 10) sheet.classList.toggle("collapsed");
  else sheet.classList.toggle("collapsed", dy > 0);
});
refreshIcons();
initMainMap();
locate();
onAuthStateChanged(auth, u => {
  if (!u) { location.href = "login.html"; return; }
  user = u;
  listen();
});
