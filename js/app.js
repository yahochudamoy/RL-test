import { CONFIG } from '../config.js';
import { state, subscribe, notify } from './state.js';
import { initMasterAuth } from './admin.js';
import { fetchCatalogOnline, getPendingQueue, flushPendingQueueToSupabase } from './supabase-adapter.js';
import { renderCatalog } from './ui-catalog.js';
import { renderFavorites } from './ui-favorites.js';
import { renderCart } from './ui-cart.js';

export function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

export async function loadCatalogData() {
  state.pendingSyncCount = getPendingQueue().length;
  const result = await fetchCatalogOnline();

  state.products = result.products;
  state.isOnline = result.online;
  state.statusMessage = result.errorMessage || '';

  const modeBadge = document.getElementById('mode-badge');
  if (modeBadge && !state.isMaster) {
    modeBadge.textContent = state.isOnline ? 'ОНЛАЙН' : 'КЭШ';
  }

  const uniqueCats = new Set(['Все изделия', ...(CONFIG.DEFAULT_CATEGORIES || [])]);
  state.products.forEach((p) => {
    if (p && p.category && String(p.category).trim()) {
      uniqueCats.add(String(p.category).trim());
    }
  });
  state.categories = Array.from(uniqueCats);
  notify();
}

export async function syncOfflineQueueNow() {
  try {
    const res = await flushPendingQueueToSupabase();
    state.pendingSyncCount = getPendingQueue().length;
    showToast(`Отправлено в Supabase: ${res.flushed}`);
    await loadCatalogData();
  } catch (e) {
    showToast('Не удалось отправить очередь в Supabase');
  }
}

function updateNavBadges() {
  const favBadge = document.getElementById('badge-fav');
  const cartBadge = document.getElementById('badge-cart');

  if (favBadge) {
    const favCount = state.favorites.length;
    favBadge.textContent = String(favCount);
    favBadge.classList.toggle('hidden', favCount === 0);
  }

  if (cartBadge) {
    const cartCount = state.cart.reduce((sum, i) => sum + (Number(i.qty) || 0), 0);
    cartBadge.textContent = String(cartCount);
    cartBadge.classList.toggle('hidden', cartCount === 0);
  }

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });
}

function renderActiveTab() {
  const container = document.getElementById('app-content');
  if (!container) return;
  updateNavBadges();

  switch (state.activeTab) {
    case 'catalog':
      renderCatalog(container);
      break;
    case 'favorites':
      renderFavorites(container);
      break;
    case 'cart':
      renderCart(container);
      break;
    default:
      state.activeTab = 'catalog';
      renderCatalog(container);
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initMasterAuth();

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      state.activeTab = btn.dataset.tab;
      notify();
    };
  });

  subscribe(() => {
    renderActiveTab();
  });

  renderActiveTab();
  loadCatalogData();
});
