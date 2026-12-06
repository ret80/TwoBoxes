import { mat4, vec3 } from 'gl-matrix';
import type { ProjectionMode } from '../../ports/IRenderer';

/** Пределы наклона: камера не уходит под уровень и не задирается за «вид сверху». */
export const MIN_PITCH = (16 * Math.PI) / 180;
export const MAX_PITCH = (86 * Math.PI) / 180;
export const DEFAULT_YAW = Math.PI / 4;
export const DEFAULT_PITCH = Math.PI / 5;
/**
 * Классический изометрический наклон: atan(1/√2) ≈ 35.264°. При нём все три оси
 * мира проецируются одинаково (одинаковое укорочение) — «правильная» изометрия,
 * без двусмысленности, из-за которой ортокамера читается как обратная перспектива.
 */
export const ISO_PITCH = Math.atan(1 / Math.SQRT2);

/**
 * Скорость плавного подъезда динамической камеры (1/с): доля оставшегося пути
 * до целевого масштаба за секунду. Около 10 — подъезд занимает треть секунды.
 */
const ZOOM_EASING = 10;

/**
 * Ортографическая изометрическая камера (док. раздел 12.4).
 * Оригинал: ортокамера size = 25.0, фиксированный ракурс через cam_point.
 * Теперь ракурс управляемый: рыскание вокруг Y уровня и наклон вокруг X.
 */
export class Camera {
  private proj = mat4.create();
  private view = mat4.create();
  private viewProj = mat4.create();
  private refView = mat4.create();
  private corner = vec3.create();

  private yaw = DEFAULT_YAW;
  private pitch = DEFAULT_PITCH;
  /**
   * Режим проекции (отладка). `ortho` — свободная ортокамера, `iso`/`isoReverse`
   * держат изометрический наклон; обратный ещё и «выворачивает» перспективу.
   */
  private mode: ProjectionMode = 'ortho';
  /**
   * Точка, вокруг которой вращается уровень. Без неё орбита крутила форму
   * вокруг центра всей карты, и уровни со смещённым путём (например 1-6)
   * уезжали вбок при вращении.
   */
  private pivotX = 0;
  private pivotZ = 0;
  /**
   * Динамический кадр: масштаб пересчитывается под текущий ракурс, поэтому
   * повёрнутый уровень остаётся максимально крупным, но целиком в экране.
   */
  private dynamic = false;
  /** Текущий сглаженный масштаб динамической камеры и время прошлого кадра. */
  private smoothScale: number | null = null;
  private smoothAt = 0;
  /** Ключ кадра: при смене уровня/вьюпорта масштаб считается заново и сразу. */
  private fitKey = '';

  constructor() {
    this.updateView();
  }

  /**
   * Орбита: рыскание свободное, наклон ограничен MIN_PITCH…MAX_PITCH.
   * Масштаб при этом не меняется — проекция уже зафиксирована в `frame()`.
   */
  orbit(dYaw: number, dPitch: number): void {
    this.setAngles(this.yaw + dYaw, this.pitch + dPitch);
  }

  setAngles(yaw: number, pitch: number): void {
    const twoPi = Math.PI * 2;
    this.yaw = (((yaw % twoPi) + twoPi) % twoPi);
    // Наклон свободен во всех режимах: раньше в изометрии он жёстко
    // приравнивался к ISO_PITCH, и на тач-экране вертикальный жест (два
    // пальца) не давал никакого эффекта — казалось, что наклон сломан.
    // Режим задаёт только стартовый угол (см. setProjection).
    this.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, pitch));
    this.updateView();
    this.rebuildViewProj();
  }

  /** Статическая или динамическая камера (настройка «Камера»). */
  setDynamic(dynamic: boolean): void {
    if (this.dynamic === dynamic) return;
    this.dynamic = dynamic;
    // Переключение режима не должно допроходить сглаживание от старого кадра.
    this.smoothScale = null;
    this.smoothAt = 0;
    // Следующий кадр пересчитает кадр: в статике вернётся опорный масштаб.
    this.rebuildViewProj();
  }

  isDynamic(): boolean {
    return this.dynamic;
  }

  /**
   * Переключить режим проекции (отладочное меню). Изометрические режимы
   * стартуют с канонического наклона ISO_PITCH, но дальше его можно менять.
   */
  setProjection(mode: ProjectionMode): void {
    this.mode = mode;
    this.setAngles(this.yaw, mode === 'ortho' ? this.pitch : ISO_PITCH);
  }

  getProjection(): ProjectionMode {
    return this.mode;
  }

  /**
   * Искажение глубины для вершинных шейдеров (`uWarp`).
   *
   * • `ortho` — 0: чистая аксонометрия, одинаковые предметы всегда одного размера.
   * • `iso` — небольшая **прямая** перспектива: дальние части уровня чуть уже,
   *   ближние чуть шире. В строгой аксонометрии укорочения нет вовсе, и глаз,
   *   ожидая его, читает дальние предметы как «раздутые» — отсюда ощущение
   *   обратной перспективы. Минус даёт нормальный знак.
   * • `isoReverse` — вывернутая перспектива в плюс (экспериментальный режим).
   */
  getWarp(): number {
    if (this.mode === 'isoReverse') return 0.42;
    if (this.mode === 'iso') return -0.45;
    return 0;
  }

  getAngles(): { yaw: number; pitch: number } {
    return { yaw: this.yaw, pitch: this.pitch };
  }

  /** Сброс вида к стартовому ракурсу (как при запуске уровня). */
  resetView(): void {
    const pitch = this.mode === 'ortho' ? DEFAULT_PITCH : ISO_PITCH;
    this.setAngles(DEFAULT_YAW, pitch);
  }

  /**
   * Ориентация из рыскания и наклона.
   * ⚠️ Наклон ПОЛОЖИТЕЛЬНЫЙ: взгляд камеры f = Rx(-θ)·(0,0,-1) = (0, -sinθ, -cosθ)
   * направлен вниз (f.y < 0) только при θ > 0 — камера смотрит сверху вниз.
   */
  private updateView(): void {
    const rx = mat4.fromXRotation(mat4.create(), this.pitch);
    const ry = mat4.fromYRotation(mat4.create(), this.yaw);
    const rotation = mat4.multiply(mat4.create(), rx, ry);
    // Сначала переносим центр формы в начало координат, потом вращаем:
    // view = R · T(−pivot)
    const shift = mat4.fromTranslation(mat4.create(), [-this.pivotX, 0, -this.pivotZ]);
    mat4.multiply(this.view, rotation, shift);
  }

  /**
   * Кадр уровня. В статическом режиме дальность считается по **опорному**
   * ракурсу и при вращении не меняется — орбита только поворачивает сцену.
   * В динамическом кадр каждый раз считается по текущим углам: камера сама
   * подъезжает и отъезжает, чтобы повёрнутый уровень целиком помещался в
   * свободную полосу между панелями и не выходил за края экрана.
   */
  frame(
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    viewportW: number,
    viewportH: number,
    safeTop = 0,
    safeBottom = 0,
  ): void {
    const pitch = this.dynamic
      ? this.pitch
      : this.mode === 'ortho'
        ? DEFAULT_PITCH
        : ISO_PITCH;
    const yaw = this.dynamic ? this.yaw : DEFAULT_YAW;
    const rx = mat4.fromXRotation(mat4.create(), pitch);
    const ry = mat4.fromYRotation(mat4.create(), yaw);
    mat4.multiply(this.refView, rx, ry);

    // Вращаем и кадрируем вокруг центра именно видимых плит.
    this.pivotX = (bounds.minX + bounds.maxX) / 2;
    this.pivotZ = (bounds.minZ + bounds.maxZ) / 2;

    const yBottom = -0.05; // низ плит
    const yTop = 1.45; // верх кубика на приподнятой плите

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    // Глубина сцены в пространстве взгляда: нужна, чтобы near/far шли вплотную
    // по уровню — от этого зависит разброс ndc-z для «обратной перспективы».
    let minD = Number.POSITIVE_INFINITY;
    let maxD = Number.NEGATIVE_INFINITY;

    for (const sx of [bounds.minX, bounds.maxX]) {
      for (const sz of [bounds.minZ, bounds.maxZ]) {
        for (const sy of [yBottom, yTop]) {
          vec3.set(this.corner, sx - this.pivotX, sy, sz - this.pivotZ);
          vec3.transformMat4(this.corner, this.corner, this.refView);
          if (this.corner[0] < minX) minX = this.corner[0];
          if (this.corner[0] > maxX) maxX = this.corner[0];
          if (this.corner[1] < minY) minY = this.corner[1];
          if (this.corner[1] > maxY) maxY = this.corner[1];
          const d = -this.corner[2];
          if (d < minD) minD = d;
          if (d > maxD) maxD = d;
        }
      }
    }
    // Запас под ореолы и стрелки, которые выходят за габариты плит.
    const near = minD - 2.5;
    const far = maxD + 2.5;

    const width = Math.max(1, viewportW);
    const height = Math.max(1, viewportH);
    const fieldW = maxX - minX;
    const fieldH = maxY - minY;
    const air = 0.4; // поля вокруг поля в клетках

    // Свободная полоса между панелями HUD. Вписываем поле равномерно в неё,
    // а не в урезанный вьюпорт — иначе при скрытых панелях кадр сплющивается.
    const usableW = width;
    const usableH = Math.max(1, height - safeTop - safeBottom);
    const scale = Math.min(
      usableW / Math.max(0.001, fieldW + air * 2),
      usableH / Math.max(0.001, fieldH + air * 2),
    );
    // Пикселей на единицу мира: одинаковая по обеим осям.
    const shown = this.easedScale(scale, bounds, width, height, safeTop, safeBottom);
    const halfW = width / (2 * shown);
    const halfH = height / (2 * shown);

    const cx = (minX + maxX) / 2;
    // Сдвиг центра: положительный safeTop опускает картинку под верхнюю панель.
    const shiftPx = (safeTop - safeBottom) / 2;
    const cy = (minY + maxY) / 2 - shiftPx / shown;

    mat4.ortho(this.proj, cx - halfW, cx + halfW, cy - halfH, cy + halfH, near, far);
    this.updateView();
    this.rebuildViewProj();
  }

  /**
   * Масштаб кадра с плавным подъездом. Отъезд (нужно уменьшить масштаб)
   * выполняется сразу — иначе в момент поворота плиты успели бы вылезти за
   * край; подъезд — плавно, чтобы камера не рывком прыгала к новому кадру.
   * В статическом режиме и при смене карты/вьюпорта масштаб берётся как есть.
   */
  private easedScale(
    target: number,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    width: number,
    height: number,
    safeTop: number,
    safeBottom: number,
  ): number {
    const key = `${bounds.minX},${bounds.maxX},${bounds.minZ},${bounds.maxZ},${width},${height},${safeTop},${safeBottom}`;
    const changed = key !== this.fitKey;
    this.fitKey = key;
    const now = performance.now();
    const prev = this.smoothScale;
    let shown = target;
    if (this.dynamic && !changed && prev !== null) {
      const dt = Math.min(0.05, Math.max(0, (now - this.smoothAt) / 1000));
      shown = target <= prev ? target : prev + (target - prev) * (1 - Math.exp(-ZOOM_EASING * dt));
    }
    this.smoothAt = now;
    this.smoothScale = shown;
    return shown;
  }

  private rebuildViewProj(): void {
    mat4.multiply(this.viewProj, this.proj, this.view);
  }

  getViewProj(): mat4 {
    return this.viewProj;
  }
}
