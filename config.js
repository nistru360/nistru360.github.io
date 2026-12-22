// ===== НАСТРОЙКИ SUPABASE =====
// Впишите только две строки ниже (их даёт Supabase: Project Settings → API).
window.N360 = {
  SUPABASE_URL: "https://ВАШ-ПРОЕКТ.supabase.co",
  SUPABASE_ANON_KEY: "ВАШ-КЛЮЧ"   // Publishable key (или anon key). Это НЕ секретный ключ, его можно хранить на сайте.
};

// ===== дальше ничего менять не нужно =====
(function () {
  var c = window.N360;
  c.configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(c.SUPABASE_URL) &&
                 !!c.SUPABASE_ANON_KEY && c.SUPABASE_ANON_KEY.indexOf("ВАШ") < 0;
  c.client = function () {
    if (!c.configured || !window.supabase) return null;
    if (!c._c) c._c = window.supabase.createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY);
    return c._c;
  };
})();
