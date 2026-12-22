// ينسخ ملفات تطبيق الزبون فقط إلى www/ (بدون الإدارة والسائق والشريك والـ Worker وقواعد Firestore)
import { readdirSync, mkdirSync, rmSync, copyFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(ROOT, "www");
const EXCLUDE_PREFIX = ["admin", "driver", "partner", "worker", "firebase-admin", "firestpre", "firebase-messaging-sw", "package", "capacitor", "node_modules", "www", "android", "ios", "scripts", "resources", "BUILD", "README"];
const EXT = new Set([".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico"]);
// ملفات الصور اسمها يبدأ بـ package.png => نستثني package.json فقط
const KEEP_EXACT = new Set(["package.png", "driver-firebase.js", "hypermarket-core.js"]);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

function copyDir(src, dst, top) {
  for (const name of readdirSync(src)) {
    const p = join(src, name);
    if (top && !KEEP_EXACT.has(name) && EXCLUDE_PREFIX.some((x) => name.startsWith(x))) continue;
    if (statSync(p).isDirectory()) {
      if (name === "images") { mkdirSync(join(dst, name), { recursive: true }); copyDir(p, join(dst, name), false); }
      continue;
    }
    const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
    if (!EXT.has(ext)) continue;
    copyFileSync(p, join(dst, name));
  }
}
function copyDirInner(src, dst) {
  mkdirSync(dst, { recursive: true });
  for (const name of readdirSync(src)) {
    const p = join(src, name);
    if (statSync(p).isDirectory()) copyDirInner(p, join(dst, name));
    else copyFileSync(p, join(dst, name));
  }
}
copyDir(ROOT, OUT, true);
if (existsSync(join(ROOT, "images"))) copyDirInner(join(ROOT, "images"), join(OUT, "images"));
console.log("www/ ready:", readdirSync(OUT).length, "entries");
