import { CONFIG, supabase } from '../config.js';

const CACHE_PRODUCTS_KEY = 'rl_online_products_cache_v7';
const PENDING_QUEUE_KEY = 'rl_online_pending_queue_v7';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

function withTimeout(promise, ms = 7000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Таймаут запроса к Supabase')), ms))
  ]);
}

export function getSeedProducts() {
  return [
    {
      id: 'seed-1',
      title: '3D Потолочные панели "Ромб"',
      category: 'Потолочные Панели',
      material: 'МДФ 16мм',
      price: 7000,
      unit: 'м²',
      description: 'Фрезерованные панели с геометрическим рельефом для потолков и акцентных стен.',
      image_url: 'https://placehold.co/400x400/ea580c/ffffff?text=RL+Панели'
    },
    {
      id: 'seed-2',
      title: 'Резная подставка для Корана (Лаух)',
      category: 'Подставки для Корана',
      material: 'Берёзовая фанера 8мм',
      price: 1500,
      unit: 'шт.',
      description: 'Складная резная подставка из цельного листа фанеры без крепежа.',
      image_url: 'https://placehold.co/400x400/ea580c/ffffff?text=RL+Лаух'
    }
  ];
}

export function loadCachedProducts() {
  const existing = readJson(CACHE_PRODUCTS_KEY, null);
  if (Array.isArray(existing) && existing.length > 0) {
    return existing;
  }
  return getSeedProducts();
}

export function saveCachedProducts(list) {
  if (Array.isArray(list)) {
    writeJson(CACHE_PRODUCTS_KEY, list);
  }
}

export function getPendingQueue() {
  return readJson(PENDING_QUEUE_KEY, []);
}

function enqueueSupabaseOp(op) {
  const queue = getPendingQueue();
  queue.push({
    ...op,
    queuedAt: new Date().toISOString()
  });
  writeJson(PENDING_QUEUE_KEY, queue);
}

export function normalizeProductForSupabase(product) {
  return {
    title: String(product.title || '').trim(),
    category: String(product.category || 'Декор / Резьба').trim(),
    material: String(product.material || '').trim(),
    price: Number(product.price) || 0,
    unit: product.unit === 'м²' ? 'м²' : 'шт.',
    description: String(product.description || '').trim(),
    image_url: String(product.image_url || '').trim()
  };
}

export async function fetchCatalogOnline() {
  const fallbackList = loadCachedProducts();

  if (!supabase) {
    return {
      products: fallbackList,
      online: false,
      errorMessage: 'Supabase клиент не инициализирован'
    };
  }

  try {
    const { data, error } = await withTimeout(
      supabase
        .from(CONFIG.SUPABASE_TABLE || 'products')
        .select('*')
        .order('id', { ascending: false }),
      7000
    );

    if (error) throw error;
    const remoteList = Array.isArray(data) ? data : [];
    saveCachedProducts(remoteList);
    return {
      products: remoteList,
      online: true,
      errorMessage: ''
    };
  } catch (err) {
    return {
      products: fallbackList,
      online: false,
      errorMessage: err?.message || 'Ошибка запроса к Supabase'
    };
  }
}

export async function createProductOnline(productInput) {
  const normalized = normalizeProductForSupabase(productInput);
  const localTempId = `temp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const localItem = { ...normalized, id: localTempId };

  const current = loadCachedProducts();
  saveCachedProducts([localItem, ...current]);

  if (!supabase) {
    enqueueSupabaseOp({ type: 'insert', record: normalized });
    return { synced: false, errorMessage: 'Supabase клиент не инициализирован' };
  }

  const { data, error } = await withTimeout(
    supabase
      .from(CONFIG.SUPABASE_TABLE || 'products')
      .insert([normalized])
      .select()
      .single(),
    7000
  );

  if (error) {
    enqueueSupabaseOp({ type: 'insert', record: normalized });
    throw error;
  }

  const replaced = loadCachedProducts().map((item) => (item.id === localTempId ? (data || localItem) : item));
  saveCachedProducts(replaced);
  return { synced: true, record: data };
}

export async function updateProductOnline(id, productInput) {
  const normalized = normalizeProductForSupabase(productInput);
  const current = loadCachedProducts();
  const updatedLocal = current.map((item) =>
    String(item.id) === String(id) ? { ...item, ...normalized, id: item.id } : item
  );
  saveCachedProducts(updatedLocal);

  if (!supabase) {
    enqueueSupabaseOp({ type: 'update', id, record: normalized });
    return { synced: false };
  }

  const { error } = await withTimeout(
    supabase
      .from(CONFIG.SUPABASE_TABLE || 'products')
      .update(normalized)
      .eq('id', id),
    7000
  );

  if (error) {
    enqueueSupabaseOp({ type: 'update', id, record: normalized });
    throw error;
  }

  return { synced: true };
}

export async function deleteProductOnline(id) {
  const current = loadCachedProducts();
  const filtered = current.filter((item) => String(item.id) !== String(id));
  saveCachedProducts(filtered);

  if (!supabase) {
    enqueueSupabaseOp({ type: 'delete', id });
    return { synced: false };
  }

  const { error } = await withTimeout(
    supabase
      .from(CONFIG.SUPABASE_TABLE || 'products')
      .delete()
      .eq('id', id),
    7000
  );

  if (error) {
    enqueueSupabaseOp({ type: 'delete', id });
    throw error;
  }

  return { synced: true };
}

export async function flushPendingQueueToSupabase() {
  if (!supabase) {
    return { flushed: 0, remaining: getPendingQueue().length };
  }

  const queue = getPendingQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const table = CONFIG.SUPABASE_TABLE || 'products';
  const remaining = [];
  let flushed = 0;

  for (const op of queue) {
    try {
      if (op.type === 'insert') {
        const { error } = await withTimeout(supabase.from(table).insert([op.record]), 7000);
        if (error) throw error;
      } else if (op.type === 'update') {
        const { error } = await withTimeout(supabase.from(table).update(op.record).eq('id', op.id), 7000);
        if (error) throw error;
      } else if (op.type === 'delete') {
        const { error } = await withTimeout(supabase.from(table).delete().eq('id', op.id), 7000);
        if (error) throw error;
      }
      flushed += 1;
    } catch (e) {
      remaining.push(op);
    }
  }

  writeJson(PENDING_QUEUE_KEY, remaining);
  return { flushed, remaining: remaining.length };
}
