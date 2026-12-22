// نسخة وهمية من Firestore REST + Identity Toolkit في الذاكرة، لتشغيل الـ Worker كاملاً بدون شبكة
export function createMock({ projectId = "p" } = {}) {
  const docs = new Map();            // "orders/abc" -> fields (بصيغة Firestore)
  const users = new Map();           // idToken -> { localId, email, lastLoginAt }
  const calls = [];
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const prefix = `projects/${projectId}/databases/(default)/documents/`;

  const enc = (v) => {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === "boolean") return { booleanValue: v };
    if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === "string") return { stringValue: v };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
    return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  };
  const dec = (v) => {
    if ("stringValue" in v) return v.stringValue;
    if ("integerValue" in v) return Number(v.integerValue);
    if ("doubleValue" in v) return v.doubleValue;
    if ("booleanValue" in v) return v.booleanValue;
    if ("timestampValue" in v) return v.timestampValue;
    if ("nullValue" in v) return null;
    if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
    if ("arrayValue" in v) return (v.arrayValue.values || []).map(dec);
    return undefined;
  };
  const toPlain = (fields) => Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, dec(v)]));

  const api = {
    docs, users, calls,
    set(path, obj) { docs.set(path, Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, enc(v)]))); },
    get(path) { return docs.has(path) ? toPlain(docs.get(path)) : null; },
    list(col) { return [...docs.keys()].filter((k) => k.startsWith(col + "/") && k.split("/").length === col.split("/").length + 1); },
    all(prefixPath) { return [...docs.keys()].filter((k) => k.startsWith(prefixPath)); }
  };

  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  const nameOf = (path) => prefix + path;

  function matches(fieldsMap, where) {
    if (!where) return true;
    if (where.compositeFilter) return where.compositeFilter.filters.every((f) => matches(fieldsMap, f));
    const f = where.fieldFilter;
    const have = fieldsMap[f.field.fieldPath];
    return have && JSON.stringify(dec(have)) === JSON.stringify(dec(f.value));
  }

  api.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const body = init.body ? (typeof init.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init.body) : null;
    calls.push(url.split("?")[0].replace(base, "") + " " + (init.method || "GET"));

    if (url.startsWith("https://oauth2.googleapis.com/token")) return json({ access_token: "admin-token", expires_in: 3600 });

    if (url.startsWith("https://identitytoolkit.googleapis.com/v1/accounts:lookup")) {
      const u = users.get(body.idToken);
      return u ? json({ users: [u] }) : json({ error: { message: "INVALID_ID_TOKEN" } }, 400);
    }
    if (url.startsWith("https://identitytoolkit.googleapis.com/v1/accounts:delete")) {
      if (!users.has(body.idToken)) return json({ error: { message: "INVALID_ID_TOKEN" } }, 400);
      users.delete(body.idToken); return json({});
    }
    if (url.startsWith("https://fcm.googleapis.com")) return json({ name: "msg" });
    if (!url.startsWith(base)) return json({ error: "unmocked " + url }, 404);

    const rest = url.slice(base.length).split("?")[0];

    if (rest === ":beginTransaction") return json({ transaction: "tx-" + Math.random().toString(36).slice(2) });
    if (rest === ":rollback") return json({});

    if (rest === ":batchGet") {
      return json(body.documents.map((n) => {
        const path = n.slice(prefix.length);
        return docs.has(path) ? { found: { name: n, fields: docs.get(path) } } : { missing: n };
      }));
    }

    if (rest.endsWith(":runQuery")) {
      const parent = rest.slice(1, -":runQuery".length); // "" أو "users/uid"
      const q = body.structuredQuery;
      const col = (parent ? parent + "/" : "") + q.from[0].collectionId;
      const depth = col.split("/").length + 1;
      const out = [...docs.keys()]
        .filter((k) => k.startsWith(col + "/") && k.split("/").length === depth)
        .filter((k) => matches(docs.get(k), q.where))
        .slice(0, q.limit || 1000)
        .map((k) => ({ document: { name: nameOf(k), fields: docs.get(k) } }));
      return json(out.length ? out : [{ readTime: "now" }]);
    }

    if (rest === ":commit") {
      const staged = new Map(docs);
      for (const w of body.writes) {
        if (w.delete) { staged.delete(w.delete.slice(prefix.length)); continue; }
        const path = w.update.name.slice(prefix.length);
        const exists = staged.has(path);
        if (w.currentDocument?.exists === true && !exists) return json({ error: { status: "NOT_FOUND" } }, 404);
        if (w.currentDocument?.exists === false && exists) return json({ error: { status: "ALREADY_EXISTS" } }, 409);
        let fields;
        if (w.updateMask) {
          fields = { ...(staged.get(path) || {}) };
          for (const f of w.updateMask.fieldPaths) if (f in (w.update.fields || {})) fields[f] = w.update.fields[f];
        } else fields = { ...(w.update.fields || {}) };
        for (const t of w.updateTransforms || []) {
          if (t.increment) {
            const cur = fields[t.fieldPath] ? Number(dec(fields[t.fieldPath])) : 0;
            const add = Number(t.increment.integerValue ?? t.increment.doubleValue);
            fields[t.fieldPath] = enc(cur + add);
          } else fields[t.fieldPath] = { timestampValue: new Date().toISOString() };
        }
        staged.set(path, fields);
      }
      docs.clear(); for (const [k, v] of staged) docs.set(k, v);
      return json({ writeResults: body.writes.map(() => ({})) });
    }

    // GET وثيقة
    const path = decodeURIComponent(rest.slice(1));
    return docs.has(path) ? json({ name: nameOf(path), fields: docs.get(path) }) : json({ error: { status: "NOT_FOUND" } }, 404);
  };
  return api;
}
