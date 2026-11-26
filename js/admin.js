import { CONFIG, supabase } from '../config.js';
import { state, notify, resolveProductUnit, resolveProductImage } from './state.js';
import { compressImage } from './editor.js';
import { createProductOnline, updateProductOnline, deleteProductOnline } from './supabase-adapter.js';
import { showToast, loadCatalogData } from './app.js';

export function initMasterAuth() {
  const logoBtn = document.getElementById('rl-logo-trigger');
  const ringCircle = document.getElementById('hold-ring-circle');
  const logoutBtn = document.getElementById('btn-logout-master');
  const quickToggleBtn = document.getElementById('btn-master-mode-toggle');

  let pressTimer = null;
  let animFrame = null;
  let startTime = 0;
  const HOLD_DURATION = 1200;

  if (supabase && supabase.auth) {
    supabase.auth.getSession().then(({ data }) => {
      if (data?.session?.user) {
        setMasterMode(true, data.session.user);
      }
    }).catch(() => {});
  }

  function updateRing() {
    if (!ringCircle) return;
    const elapsed = Date.now() - startTime;
    const progress = Math.min(elapsed / HOLD_DURATION, 1);
    ringCircle.style.strokeDashoffset = String(113 * (1 - progress));
    if (progress < 1) {
      animFrame = requestAnimationFrame(updateRing);
    }
  }

  function startHold(e) {
    if (e.type === 'touchstart') e.preventDefault();
    startTime = Date.now();
    if (ringCircle) ringCircle.style.opacity = '1';
    animFrame = requestAnimationFrame(updateRing);
    pressTimer = setTimeout(() => {
      cancelHold();
      if (state.isMaster) {
        showToast('Режим мастера уже активен');
      } else if (CONFIG.ALLOW_ANON_WRITE) {
        setMasterMode(true, { role: 'anon-master' });
        showToast('Режим мастера включён');
      } else {
        openLoginModal();
      }
    }, HOLD_DURATION);
  }

  function cancelHold() {
    clearTimeout(pressTimer);
    cancelAnimationFrame(animFrame);
    if (ringCircle) {
      ringCircle.style.strokeDashoffset = '113';
      ringCircle.style.opacity = '0';
    }
  }

  if (logoBtn) {
    logoBtn.addEventListener('mousedown', startHold);
    logoBtn.addEventListener('touchstart', startHold, { passive: false });
    logoBtn.addEventListener('mouseup', cancelHold);
    logoBtn.addEventListener('mouseleave', cancelHold);
    logoBtn.addEventListener('touchend', cancelHold);
  }

  if (quickToggleBtn) {
    quickToggleBtn.onclick = () => {
      if (state.isMaster) {
        setMasterMode(false, null);
        showToast('Вы вышли из режима мастера');
      } else if (CONFIG.ALLOW_ANON_WRITE) {
        setMasterMode(true, { role: 'anon-master' });
        showToast('Режим мастера включён');
      } else {
        openLoginModal();
      }
    };
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      try {
        if (supabase && supabase.auth) {
          await supabase.auth.signOut();
        }
      } catch (e) {}
      setMasterMode(false, null);
      showToast('Вы вышли из режима мастера');
    });
  }
}

export function setMasterMode(enabled, user = null) {
  state.isMaster = Boolean(enabled);
  state.user = user || null;

  const brandName = document.getElementById('app-brand-name');
  const modeBadge = document.getElementById('mode-badge');
  const logoutBtn = document.getElementById('btn-logout-master');

  if (state.isMaster) {
    if (brandName) brandName.textContent = 'RL MASTER';
    if (modeBadge) {
      modeBadge.textContent = 'МАСТЕР • ОНЛАЙН';
      modeBadge.className = 'mode-badge mode-edit';
    }
    if (logoutBtn) logoutBtn.classList.remove('hidden');
  } else {
    if (brandName) brandName.textContent = 'RL MARKET';
    if (modeBadge) {
      modeBadge.textContent = state.isOnline ? 'ОНЛАЙН' : 'КЭШ';
      modeBadge.className = 'mode-badge mode-view';
    }
    if (logoutBtn) logoutBtn.classList.add('hidden');
  }
  notify();
}

export function openLoginModal() {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="login-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">Вход в режим мастера</div>
          <button class="btn-secondary" id="close-login-btn" style="padding:4px 10px;">✕</button>
        </div>
        <form id="master-login-form" style="display:flex; flex-direction:column; gap:10px;">
          <div>
            <label class="field-label">Email мастера (Supabase Auth)</label>
            <input type="email" id="login-email" class="input-field" placeholder="master@example.com" required />
          </div>
          <div>
            <label class="field-label">Пароль</label>
            <input type="password" id="login-password" class="input-field" placeholder="••••••••" required />
          </div>
          <button type="submit" class="btn-primary" id="login-submit-btn">Войти в режим мастера</button>
        </form>
      </div>
    </div>
  `;

  const close = () => { modalRoot.innerHTML = ''; };
  document.getElementById('close-login-btn').onclick = close;
  document.getElementById('login-backdrop').onclick = (e) => {
    if (e.target.id === 'login-backdrop') close();
  };

  document.getElementById('master-login-form').onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const btn = document.getElementById('login-submit-btn');

    btn.disabled = true;
    btn.textContent = 'Вход...';

    try {
      if (!supabase || !supabase.auth) {
        throw new Error('Клиент Supabase не настроен');
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;

      setMasterMode(true, data.user);
      close();
      showToast('Режим мастера включён');
      await loadCatalogData();
    } catch (err) {
      showToast('Ошибка входа: ' + (err.message || 'проверьте данные'));
      btn.disabled = false;
      btn.textContent = 'Войти в режим мастера';
    }
  };
}

export function openProductEditorModal(product = null) {
  const isEdit = Boolean(product);
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;

  let currentImage = product ? resolveProductImage(product) : '';
  const currentUnit = product ? resolveProductUnit(product) : 'шт.';

  const catOptions = state.categories
    .filter((c) => c !== 'Все изделия')
    .map((c) => `<option value="${c.replace(/"/g, '&quot;')}" ${product?.category === c ? 'selected' : ''}>${c}</option>`)
    .join('');

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="prod-editor-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">${isEdit ? 'Редактировать карточку' : 'Новая карточка товара'}</div>
          <button class="btn-secondary" id="close-prod-modal" style="padding:4px 10px;">✕</button>
        </div>
        <form id="product-editor-form" style="display:flex; flex-direction:column; gap:10px;">
          <div>
            <label class="field-label">Название изделия</label>
            <input type="text" id="prod-title" class="input-field" value="${(product?.title || '').replace(/"/g, '&quot;')}" required />
          </div>
          <div class="grid-2">
            <div>
              <label class="field-label">Цена (₽)</label>
              <input type="number" id="prod-price" class="input-field" value="${product?.price ?? ''}" min="0" required />
            </div>
            <div>
              <label class="field-label">Единица измерения</label>
              <select id="prod-unit" class="input-field">
                <option value="шт." ${currentUnit === 'шт.' ? 'selected' : ''}>За штуку (шт.)</option>
                <option value="м²" ${currentUnit === 'м²' ? 'selected' : ''}>За кв. метр (м²)</option>
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div>
              <label class="field-label">Материал / Толщина</label>
              <input type="text" id="prod-material" class="input-field" value="${(product?.material || 'МДФ / Фанера').replace(/"/g, '&quot;')}" />
            </div>
            <div>
              <label class="field-label">Категория</label>
              <input type="text" id="prod-category" list="cat-list" class="input-field" value="${(product?.category || 'Декор / Резьба').replace(/"/g, '&quot;')}" required />
              <datalist id="cat-list">${catOptions}</datalist>
            </div>
          </div>
          <div>
            <label class="field-label">Описание</label>
            <textarea id="prod-description" rows="2" class="input-field">${product?.description || ''}</textarea>
          </div>
          <div>
            <label class="field-label">Фото изделия</label>
            <input type="file" id="prod-file" accept="image/*" class="input-field" />
            <img id="prod-preview" src="${currentImage}" style="margin-top:8px; max-height:130px; width:100%; object-fit:contain; border-radius:8px; background:#f8fafc; display:${currentImage ? 'block' : 'none'};" />
          </div>
          <button type="submit" class="btn-primary" id="save-prod-btn">Сохранить в Supabase</button>
        </form>
      </div>
    </div>
  `;

  const close = () => { modalRoot.innerHTML = ''; };
  document.getElementById('close-prod-modal').onclick = close;
  document.getElementById('prod-editor-backdrop').onclick = (e) => {
    if (e.target.id === 'prod-editor-backdrop') close();
  };

  if (!isEdit) {
    document.getElementById('prod-category').oninput = (e) => {
      const val = e.target.value.toLowerCase();
      document.getElementById('prod-unit').value = val.includes('панел') ? 'м²' : 'шт.';
    };
  }

  document.getElementById('prod-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      currentImage = await compressImage(file);
      const prev = document.getElementById('prod-preview');
      prev.src = currentImage;
      prev.style.display = 'block';
    } catch (err) {
      showToast('Не удалось обработать фото');
    }
  };

  document.getElementById('product-editor-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById('save-prod-btn');
    btn.disabled = true;
    btn.textContent = 'Сохранение...';

    const payload = {
      title: document.getElementById('prod-title').value.trim(),
      price: Number(document.getElementById('prod-price').value) || 0,
      unit: document.getElementById('prod-unit').value,
      material: document.getElementById('prod-material').value.trim(),
      category: document.getElementById('prod-category').value.trim(),
      description: document.getElementById('prod-description').value.trim(),
      image_url: currentImage
    };

    try {
      const result = isEdit
        ? await updateProductOnline(product.id, payload)
        : await createProductOnline(payload);

      if (result.synced) {
        showToast(isEdit ? 'Карточка обновлена в Supabase' : 'Карточка добавлена в Supabase');
      } else {
        showToast('Добавлено в очередь синхронизации с Supabase');
      }

      close();
      await loadCatalogData();
    } catch (err) {
      showToast('Ошибка Supabase: ' + (err.message || 'проверьте ключ и RLS') + ' — сохранено в очередь');
      close();
      await loadCatalogData();
    }
  };
}

export async function deleteProduct(id) {
  if (!confirm('Удалить эту карточку из витрины и Supabase?')) return;
  try {
    const res = await deleteProductOnline(id);
    if (res.synced) {
      showToast('Карточка удалена из Supabase');
    } else {
      showToast('Удаление добавлено в очередь Supabase');
    }
    await loadCatalogData();
  } catch (err) {
    showToast('Ошибка удаления в Supabase: ' + (err.message || 'проверьте права доступа'));
    await loadCatalogData();
  }
}
