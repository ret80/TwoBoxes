/**
 * Навигация фокуса по элементам меню для геймпада и клавиатуры.
 *
 * Экраны (выбор уровня, настройки, помощь, отладка) не имеют собственной
 * логики навигации — только кнопка «Назад». Эти функции дают геймпаду
 * возможность двигаться по фокусируемым элементам (кнопки, селекты, поля)
 * стрелками и активировать их кнопкой A/× (Enter).
 */

let lastMoveAt = 0;
const COOLDOWN_MS = 120;

function focusables(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  return [...nodes].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

function activeScreen(): HTMLElement | null {
  // Всплывающий диалог (пауза, победа, обучение) поверх всего: навигация
  // геймпадом идёт по его кнопкам, а не по экрану под ним.
  const dialog = document.querySelector<HTMLElement>('.dialog:not(.dialog--hidden)');
  if (dialog) return dialog;
  // Игровой экран (.screen--game) и главное меню часто остаются видимыми
  // под всплывающим подменю, поэтому выбираем именно подменю.
  const visible = [...document.querySelectorAll<HTMLElement>('.screen:not(.screen--hidden)')];
  const sub = visible.find((s) => {
    const name = s.dataset.screen ?? '';
    return name !== 'game' && name !== 'mmenu';
  });
  return sub ?? visible[0] ?? null;
}

export function moveMenuFocus(dir: 'up' | 'down' | 'left' | 'right'): void {
  const now = performance.now();
  if (now - lastMoveAt < COOLDOWN_MS) return;

  const container = activeScreen();
  if (!container) return;
  const items = focusables(container);
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !items.includes(cur)) {
    items[0].focus();
    lastMoveAt = now;
    return;
  }

  // Ползунок (range) и выпадающий список (select): влево/вправо меняют
  // значение/выбранный пункт, а не двигают фокус — иначе настройки
  // нельзя регулировать геймпадом.
  if (dir === 'left' || dir === 'right') {
    const step = dir === 'right' ? 1 : -1;
    if (cur instanceof HTMLInputElement && cur.type === 'range') {
      const min = Number(cur.min || 0);
      const max = Number(cur.max || 100);
      const inc = Number(cur.step) > 0 ? Number(cur.step) : 1;
      const next = Math.min(max, Math.max(min, Number(cur.value) + step * inc));
      if (next !== Number(cur.value)) {
        cur.value = String(next);
        cur.dispatchEvent(new Event('input', { bubbles: true }));
        cur.dispatchEvent(new Event('change', { bubbles: true }));
        lastMoveAt = now;
      }
      return;
    }
    if (cur instanceof HTMLSelectElement) {
      const idx = cur.selectedIndex;
      const next = idx + step;
      if (next >= 0 && next < cur.options.length) {
        cur.selectedIndex = next;
        cur.dispatchEvent(new Event('change', { bubbles: true }));
        lastMoveAt = now;
      }
      return;
    }
  }

  const curRect = cur.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2;
    const ey = r.top + r.height / 2;
    const dx = ex - cx;
    const dy = ey - cy;
    let inDir = false;
    if (dir === 'up') inDir = dy < -4;
    else if (dir === 'down') inDir = dy > 4;
    else if (dir === 'left') inDir = dx < -4;
    else inDir = dx > 4;
    if (!inDir) continue;
    const primary = dir === 'up' || dir === 'down' ? Math.abs(dy) : Math.abs(dx);
    const perp = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    const score = primary + perp * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best) {
    best.focus();
    lastMoveAt = now;
  } else {
    // Некуда двигаться в этом направлении — скроллим контейнер.
    const panel = container.querySelector<HTMLElement>('.panel--screen, .settings-panel');
    const target = panel ?? container;
    const step = dir === 'up' ? -80 : dir === 'down' ? 80 : 0;
    if (step !== 0) target.scrollBy({ top: step, behavior: 'smooth' });
  }
}

export function activateMenuFocus(): void {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return;
  if (typeof el.click === 'function' && (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button')) {
    el.click();
  } else if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') {
    (el as HTMLInputElement).click();
  } else if (el.tagName === 'SELECT') {
    // Открыть выпадающий список кликом.
    el.click();
  }
}