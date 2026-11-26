// Конфигурация RL Market (онлайн-режим по умолчанию + локальный кэш/очередь)
export const CONFIG = {
  OFFLINE_MODE: false,
  ALLOW_ANON_WRITE: true,

  SUPABASE_URL: 'https://fgbjglpdoirsdnkrgsqk.supabase.co',
  SUPABASE_REST_URL: 'https://fgbjglpdoirsdnkrgsqk.supabase.co/rest/v1/',
  SUPABASE_KEY: 'sb_publishable_VmMN054vVhhz-JCeEW4LJg_Tcp6w9zc',
  SUPABASE_TABLE: 'products',

  DEFAULT_WHATSAPP: '+7 (999) 000-00-00',
  WHATSAPP_PHONE: '79990000000',
  DEFAULT_CATEGORIES: ['Потолочные Панели', 'Подставки для Корана', 'Декор / Резьба', 'Панели (м²)']
};

window.RL_CONFIG = CONFIG;

let client = null;
try {
  if (
    CONFIG.SUPABASE_URL &&
    CONFIG.SUPABASE_KEY &&
    window.supabase &&
    typeof window.supabase.createClient === 'function'
  ) {
    client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }
} catch (err) {
  console.error('Ошибка инициализации Supabase:', err);
}

export const supabase = client;
