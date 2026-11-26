import { CONFIG } from '../config.js';

const STORAGE_KEYS = {
  CART: 'rl_cart_v7',
  FAV: 'rl_fav_v7'
};

function safeParse(raw, fallback) {
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (e) {
    return fallback;
  }
}

export function resolveProductImage(product) {
  if (!product) return '';
  return product.image_url || product.image || '';
}

export function resolveProductUnit(product) {
  if (!product) return 'шт.';
  if (product.unit === 'м²' || product.unit === 'шт.') {
    return product.unit;
  }
  const cat = (product.category || '').toLowerCase();
  const title = (product.title || '').toLowerCase();
  if (cat.includes('панел') || title.includes('панел')) {
    return 'м²';
  }
  return 'шт.';
}

export const state = {
  isMaster: false,
  user: null,
  isOnline: true,
  pendingSyncCount: 0,
  statusMessage: '',
  activeTab: 'catalog',
  products: [],
  categories: ['Все изделия', ...(CONFIG.DEFAULT_CATEGORIES || [])],
  selectedCategory: 'Все изделия',
  searchQuery: '',
  cart: safeParse(localStorage.getItem(STORAGE_KEYS.CART), []),
  favorites: safeParse(localStorage.getItem(STORAGE_KEYS.FAV), [])
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  listeners.forEach((fn) => {
    try {
      fn(state);
    } catch (e) {
      console.error('Ошибка подписчика состояния:', e);
    }
  });
}

export function saveCart() {
  try {
    localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(state.cart));
  } catch (e) {}
  notify();
}

export function addToCart(product) {
  const existing = state.cart.find((item) => String(item.id) === String(product.id));
  const unit = resolveProductUnit(product);
  const img = resolveProductImage(product);
  if (existing) {
    existing.qty += 1;
    existing.unit = unit;
  } else {
    state.cart.push({
      id: product.id,
      title: product.title || 'Изделие',
      price: Number(product.price) || 0,
      material: product.material || '',
      image_url: img,
      unit,
      qty: 1
    });
  }
  saveCart();
}

export function updateCartQty(id, delta) {
  const idx = state.cart.findIndex((i) => String(i.id) === String(id));
  if (idx === -1) return;
  state.cart[idx].qty += delta;
  if (state.cart[idx].qty <= 0) {
    state.cart.splice(idx, 1);
  }
  saveCart();
}

export function clearCart() {
  state.cart = [];
  saveCart();
}

export function toggleFavorite(productId) {
  const strId = String(productId);
  const idx = state.favorites.findIndex((id) => String(id) === strId);
  if (idx === -1) {
    state.favorites.push(productId);
  } else {
    state.favorites.splice(idx, 1);
  }
  try {
    localStorage.setItem(STORAGE_KEYS.FAV, JSON.stringify(state.favorites));
  } catch (e) {}
  notify();
}
