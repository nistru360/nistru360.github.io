// Nistru360: сервер редакции (Cloudflare Worker).
// Хранит секретный ключ GitHub, проверяет пароль и публикует новости в файл news.json.
//
// Настройки (Settings → Variables and Secrets):
//   REPO            (текст)    nistru360/nistru360.github.io
//   ALLOWED_ORIGIN  (текст)    https://nistru360.github.io
//   ADMIN_PASSWORD  (секрет)   ваш пароль для входа в редакцию
//   GITHUB_TOKEN    (секрет)   ключ GitHub с правом Contents: Read and write

const enc = new TextEncoder();
const dec = new TextDecoder();
const GH = "https://api.github.com";
const SESSION_DAYS = 60;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- вспомогательное ----------
function b64u(buf) {
  let s = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64u(str) {
  str = str.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function utf8ToB64(text) {
  const b = enc.encode(text);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
function b64ToUtf8(b64) {
  const s = atob(b64.replace(/\s/g, "")), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return dec.decode(out);
}
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b))),
  ]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- сессии (подписанные токены) ----------
function signKey(env) {
  // ключ подписи зависит от обоих секретов: подобрать пароль по токену нельзя
  return crypto.subtle.importKey(
    "raw", enc.encode(env.GITHUB_TOKEN + "|" + env.ADMIN_PASSWORD),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function makeToken(env) {
  const payload = b64u(enc.encode(JSON.stringify({ exp: Date.now() + SESSION_DAYS * 864e5 })));
  const sig = await crypto.subtle.sign("HMAC", await signKey(env), enc.encode(payload));
  return payload + "." + b64u(sig);
}
async function isAuthed(env, request) {
  const m = /^Bearer (.+)$/.exec(request.headers.get("Authorization") || "");
  if (!m) return false;
  const parts = m[1].split(".");
  if (parts.length !== 2) return false;
  try {
    const ok = await crypto.subtle.verify("HMAC", await signKey(env), unb64u(parts[1]), enc.encode(parts[0]));
    if (!ok) return false;
    return JSON.parse(dec.decode(unb64u(parts[0]))).exp > Date.now();
  } catch { return false; }
}

// ---------- GitHub ----------
function ghHeaders(env) {
  return {
    Authorization: "Bearer " + env.GITHUB_TOKEN,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "nistru360-admin",
  };
}
async function readNews(env) {
  const r = await fetch(`${GH}/repos/${env.REPO}/contents/news.json`, { headers: ghHeaders(env) });
  if (r.status === 404) return { news: [], sha: undefined };
  if (!r.ok) throw new HttpError(502, "GitHub не отвечает (код " + r.status + "). Проверьте ключ GitHub и название репозитория.");
  const j = await r.json();
  let news = [];
  try { news = JSON.parse(b64ToUtf8(j.content)); } catch {}
  return { news: Array.isArray(news) ? news : [], sha: j.sha };
}
async function writeNews(env, news, sha, message) {
  const body = { message, content: utf8ToB64(JSON.stringify(news, null, 2) + "\n") };
  if (sha) body.sha = sha;
  const r = await fetch(`${GH}/repos/${env.REPO}/contents/news.json`, {
    method: "PUT", headers: { ...ghHeaders(env), "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (r.status === 409 || r.status === 422) throw new HttpError(409, "conflict");
  if (!r.ok) throw new HttpError(502, "Не удалось сохранить на GitHub (код " + r.status + "). У ключа должно быть право Contents: Read and write.");
}
async function mutate(env, change, message) {
  for (let i = 0; i < 3; i++) {
    const { news, sha } = await readNews(env);
    const next = change(news);
    try { await writeNews(env, next, sha, message); return next; }
    catch (e) { if (!(e instanceof HttpError && e.status === 409 && e.message === "conflict")) throw e; }
  }
  throw new HttpError(409, "Файл только что изменился. Нажмите ещё раз.");
}

// ---------- проверка новости ----------
function clean(raw, limit) { return String(raw == null ? "" : raw).trim().slice(0, limit); }
function readItem(i) {
  if (!i || typeof i !== "object") throw new HttpError(400, "Нет данных новости.");
  const item = {
    id: clean(i.id, 80),
    date: clean(i.date, 10),
    category: clean(i.category, 40) || "Новости",
    emoji: clean(i.emoji, 12),
    title: clean(i.title, 300),
    text: String(i.text == null ? "" : i.text).replace(/\r/g, "").trim().slice(0, 60000),
    source: clean(i.source, 200),
  };
  if (!item.title || !item.text) throw new HttpError(400, "Заполните заголовок и текст.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date)) item.date = new Date().toISOString().slice(0, 10);
  if (item.id && !/^[\w-]{1,80}$/.test(item.id)) throw new HttpError(400, "Недопустимый номер новости.");
  return item;
}

// ---------- сервер ----------
export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
    const reply = (status, data) => new Response(JSON.stringify(data), {
      status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      for (const k of ["GITHUB_TOKEN", "ADMIN_PASSWORD", "REPO"]) {
        if (!env[k]) throw new HttpError(500, "Сервер не настроен: не хватает значения " + k + ".");
      }
      const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";

      if (path === "/login" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!(await sameSecret(body.password || "", env.ADMIN_PASSWORD))) {
          await sleep(900);
          throw new HttpError(401, "Неверный пароль.");
        }
        return reply(200, { token: await makeToken(env) });
      }

      if (!(await isAuthed(env, request))) throw new HttpError(401, "Нужно войти заново.");

      if (path === "/news" && request.method === "GET") {
        return reply(200, { news: (await readNews(env)).news });
      }
      if (path === "/save" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const item = readItem(body.item);
        let updated = false;
        const news = await mutate(env, (list) => {
          if (item.id) {
            const idx = list.findIndex((n) => n.id === item.id);
            if (idx >= 0) { list[idx] = item; updated = true; return list; }
          }
          if (!item.id) item.id = item.date + "-" + Math.random().toString(36).slice(2, 6);
          return [item, ...list];
        }, "Сайт: новость — " + item.title.slice(0, 60));
        return reply(200, { news, updated });
      }
      if (path === "/delete" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const id = clean(body.id, 80);
        if (!id) throw new HttpError(400, "Не указана новость.");
        const news = await mutate(env, (list) => list.filter((n) => n.id !== id), "Сайт: удалена новость " + id);
        return reply(200, { news });
      }
      throw new HttpError(404, "Не найдено.");
    } catch (e) {
      if (e instanceof HttpError) return reply(e.status, { error: e.message });
      return reply(500, { error: "Внутренняя ошибка сервера." });
    }
  },
};
