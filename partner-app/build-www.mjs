// ينسخ إلى www/ ملفات لوحة الشريك فقط (partner.html وكل ما تستدعيه)
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, rmSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const SRC = process.env.SRC_DIR;
if (!SRC || !existsSync(join(SRC, "partner.html"))) throw new Error("partner.html غير موجود");
rmSync("www", { recursive: true, force: true });

const seen = new Set();
const queue = ["partner.html"];
const REF = /["'(]((?:\.\/)?[\w\-./]+\.(?:js|css|png|jpe?g|webp|svg|ico|mp3|json))(?:\?[^"')]*)?["')]/g;

while (queue.length) {
  const file = queue.shift();
  if (seen.has(file) || !existsSync(join(SRC, file))) continue;
  seen.add(file);
  const out = join("www", file === "partner.html" ? "index.html" : file);
  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(join(SRC, file), out);
  if (/\.(html|js|css)$/.test(file)) {
    for (const m of readFileSync(join(SRC, file), "utf8").matchAll(REF)) {
      queue.push(normalize(join(dirname(file), m[1])));
    }
  }
}

// صفحة تتبع الزبون غير موجودة في تطبيق الشريك: الضغط على الإشعار يفتح الرئيسية
const notif = "www/notifications.js";
if (existsSync(notif)) {
  writeFileSync(notif, readFileSync(notif, "utf8")
    .replace('"track-order.html?id=" + encodeURIComponent(d.orderId)', '"index.html"'));
}
console.log("www/ ready:", [...seen].join(", "));
