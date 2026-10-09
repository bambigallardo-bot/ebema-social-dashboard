// Almacenamiento compartido en Vercel Blob (gratis en Hobby). Soporta dos modos de auth:
//  - OIDC (lo nuevo de Vercel): inyecta BLOB_STORE_ID y el SDK se autentica solo (sin token).
//  - Token clásico: BLOB_READ_WRITE_TOKEN.
import { put, list, del } from "@vercel/blob";

const TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const NAME = "ebema-overrides.json";
// Si hay token estático se pasa; con OIDC se omite y el SDK usa las credenciales del runtime.
const auth = TOKEN ? { token: TOKEN } : {};

// ── Guardado versionado en Vercel Blob ──────────────────────────────────────────────
// Antes cada archivo (ej. "x-overrides.json") se sobrescribía en el mismo lugar, y Vercel
// tardaba entre 15 y 60 s en mostrar la versión nueva: si alguien guardaba dos cosas seguidas,
// la segunda leía la copia vieja y BORRABA la primera. Ahora cada guardado crea una versión
// nueva (nombre único) y siempre se lee la más reciente, así nunca se lee una copia vieja.
// El archivo fijo anterior se reconoce como la versión más antigua: no se pierde nada.
const KEEP_VERSIONS = 8; // versiones que se conservan como respaldo

const stem = (name) => name.replace(/\.json$/, "");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function versionsOf(name) {
  const base = stem(name);
  const re = new RegExp(`^${esc(base)}(-[A-Za-z0-9]+)?\\.json$`);
  const { blobs } = await list({ prefix: base, limit: 1000, ...auth });
  return blobs.filter((b) => re.test(b.pathname)).sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
}

async function readLatest(name) {
  try {
    const [latest] = await versionsOf(name);
    if (!latest) return {};
    const res = await fetch(latest.url, { cache: "no-store" });
    if (!res.ok) return {};
    return await res.json();
  } catch (_) {
    return {};
  }
}

async function writeVersion(name, obj) {
  await put(`${stem(name)}.json`, JSON.stringify(obj), {
    access: "public",
    contentType: "application/json",
    addRandomSuffix: true,
    cacheControlMaxAge: 60,
    ...auth,
  });
  try {
    const old = (await versionsOf(name)).slice(KEEP_VERSIONS).map((b) => b.url);
    if (old.length) await del(old, auth);
  } catch (_) {}
}

export function kvEnabled() {
  return !!(TOKEN || process.env.BLOB_STORE_ID);
}

export async function readStore(name = NAME) {
  if (!kvEnabled()) return {};
  return readLatest(name);
}

export async function writeStore(obj, name = NAME) {
  if (!kvEnabled()) throw new Error("Blob no configurado");
  await writeVersion(name, obj);
  return true;
}
