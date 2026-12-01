import { CellType } from '../../types/cell';
import type { RouteCell } from './types';

export interface TrapGateChoice {
  index: number;
  cell: CellType;
  /** Есть ли на будущем пути запертого кубика клетка, которую посещает другой. */
  crosses: boolean;
  /** Кубик, который проезжает клетку; клетка принадлежит ровно одному. */
  box: number;
  /** Первый ход, в котором кубик проехал клетку. */
  step: number;
}

/**
 * Клетки-кандидаты в «ворота» — ловушку, которая паркует кубик.
 *
 * Кандидат должен лежать на пути ровно одного кубика и быть полом. Первыми
 * идут клетки, после которых путь этого кубика пересекается с путём второго:
 * задержка там меняет их относительный порядок, а не просто добавляет два
 * пустых хода.
 *
 * Рядом с клеткой возвращаются кубик и ход входа: по ним выбирается кнопка,
 * поэтому критерии ворот и кнопки живут в одном месте и не могут разъехаться.
 */
export function gateCandidates(
  route: RouteCell[],
  floor: Uint8Array,
  progress: number,
): TrapGateChoice[] {
  const entries = new Map<number, RouteCell[]>();
  for (const cell of route) {
    const list = entries.get(cell.index) ?? [];
    list.push(cell);
    entries.set(cell.index, list);
  }

  const candidates: TrapGateChoice[] = [];
  for (const [index, visits] of entries) {
    if (floor[index] !== 1) continue;
    // Без номера кубика нельзя понять, кто застрянет и кто должен нажать
    // кнопку: такая клетка воротами не годится.
    if (visits.some((visit) => visit.box === undefined)) continue;
    const boxes = new Set(visits.map((visit) => visit.box));
    if (boxes.size !== 1) continue;
    const box = [...boxes][0] as number;
    const step = Math.min(...visits.map((visit) => visit.step ?? 0));

    const future = new Set(
      route
        .filter((visit) => (visit.box ?? 0) === box && (visit.step ?? 0) > step)
        .map((visit) => visit.index),
    );
    const crosses = route.some((visit) => (visit.box ?? 0) !== box && future.has(visit.index));
    candidates.push({
      index,
      // На ранних уровнях даже ворота щадят одним ходом; к концу эпизода
      // пересечение путей требует уже двухходовой задержки.
      cell: crosses && progress >= 0.35 ? CellType.TRAP_2 : CellType.TRAP_1,
      crosses,
      box,
      step,
    });
  }

  // Сначала настоящие пересечения: задержка в таком месте меняет порядок
  // кубиков. Остальные идут следом как запасной вариант — если у ворот нет
  // ни одной кнопки партнёра, пара не собирается, и пробовать больше нечего.
  const crossing = candidates.filter((candidate) => candidate.crosses);
  const rest = candidates.filter((candidate) => !candidate.crosses);
  return [...crossing, ...rest];
}

/** Ворота для ловушки: детерминированный выбор из приоритетного списка. */
export function chooseGate(
  route: RouteCell[],
  floor: Uint8Array,
  progress: number,
  rng: () => number,
): TrapGateChoice | null {
  const candidates = gateCandidates(route, floor, progress);
  if (candidates.length === 0) return null;
  const crossing = candidates.filter((candidate) => candidate.crosses);
  const pool = crossing.length > 0 ? crossing : candidates;
  return pool[Math.floor(rng() * pool.length)] ?? null;
}
