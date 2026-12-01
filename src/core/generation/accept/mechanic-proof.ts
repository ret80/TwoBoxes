import { CellType, trapLockTurns } from '../../types/cell';
import type { Box } from '../../types/entity';
import { Level } from '../../types/level';
import { createMechanicState } from '../../types/mechanic-state';
import { Position } from '../../types/position';
import { moveBoxes } from '../../rules/move';
import { analyzeLevel } from '../check/analyzer';
import { getMechanic, type MechanicId, type MechanicModule } from '../mechanics';

/**
 * Механики, которые кратчайшее решение реально задело.
 *
 * Это ещё не доказательство, что механика **нужна** (см. `stripMechanics` и
 * проверку `mechanic-not-required`), но уже не «механика нарисована где
 * угодно»: клетка должна лежать на траектории кубика.
 */
export function mechanicsInSolution(
  level: Level,
  solution: Position[],
  modules: MechanicModule[],
): MechanicModule[] {
  if (modules.length === 0) return [];
  const used = new Set<MechanicId>();
  let boxes: Box[] = level.boxes.map((box) => ({
    pos: box.pos.clone(),
    color: box.color,
  }));
  let state = createMechanicState(boxes.length);

  for (const dir of solution) {
    const next = moveBoxes(level, boxes, dir, 0, 0, state);
    if (!next) break;
    for (const path of next.paths ?? []) {
      for (const point of path) {
        const cell = level.grid.get(point.pos);
        for (const module of modules) {
          if (module.owns(cell)) used.add(module.id);
        }
      }
    }
    boxes = next.boxes;
    state = next.mechanicState ?? state;
  }

  return modules.filter((module) => used.has(module.id));
}

export interface TrapMetrics {
  /** Сколько раз кубики въехали в ловушку на кратчайшем решении. */
  hits: number;
  /** Сколько ходов задержки дали эти входы (1 или 2 за вход). */
  waits: number;
}

/** Посчитать использование ловушек на уже найденном решении. */
export function trapMetrics(level: Level, solution: Position[]): TrapMetrics {
  let hits = 0;
  let waits = 0;
  let boxes: Box[] = level.boxes.map((box) => ({
    pos: box.pos.clone(),
    color: box.color,
  }));
  let state = createMechanicState(boxes.length);

  for (const dir of solution) {
    const next = moveBoxes(level, boxes, dir, 0, 0, state);
    if (!next) break;
    for (const path of next.paths ?? []) {
      for (let i = 1; i < path.length; i++) {
        const turns = trapLockTurns(level.grid.get(path[i].pos));
        if (turns > 0) {
          hits++;
          waits += turns;
        }
      }
    }
    boxes = next.boxes;
    state = next.mechanicState ?? state;
  }

  return { hits, waits };
}

/**
 * Копия уровня, где выбранные клетки стали обычным полом.
 *
 * Условие — функция от типа клетки, а не список механик: для прототипа
 * «ловушка + кнопка» нужно убрать только ловушку, оставив кнопку, и наоборот.
 */
export function stripCells(
  level: Level,
  isStripped: (cell: CellType) => boolean,
): Level {
  const grid = level.grid.duplicate();
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const pos = new Position(x, y);
      const cell = grid.get(pos);
      if (isStripped(cell)) grid.set(pos, CellType.EMPTY);
    }
  }
  return new Level(
    level.episodeId,
    level.levelId,
    grid,
    level.boxes.map((box) => ({ pos: box.pos.clone(), color: box.color })),
    level.ends.map((end) => ({ pos: end.pos.clone(), color: end.color })),
  );
}

/**
 * Копия уровня, где клетки указанных механик стали обычным полом.
 *
 * Нужна для честной проверки «механика обязательна»: если уровень без неё
 * решается за то же число ходов, механика — декорация. Решатель не меняется:
 * это другой `Level` и тот же `analyze`.
 */
export function stripMechanics(level: Level, ids: MechanicId[]): Level {
  const modules = ids.map(getMechanic);
  return stripCells(level, (cell) => modules.some((module) => module.owns(cell)));
}

/**
 * Обязательна ли механика: без её клеток уровень не должен решаться за
 * `maxSolutionLength` ходов или быстрее.
 *
 * Единственная реализация правила для приёмки генератора и для регрессионных
 * тестов: тест не должен переписывать ту же проверку по-своему, иначе они
 * разойдутся при первой же правке критерия.
 *
 * `tooLarge` — не доказательство необходимости: обход не дошёл до победы в
 * пределах предохранителя, и утверждать «без механики нельзя» нельзя.
 */
export function isMechanicRequired(
  level: Level,
  ids: MechanicId[],
  maxSolutionLength: number,
): boolean {
  const proof = analyzeLevel(stripMechanics(level, ids), { maxSolutionLength });
  return proof.kind !== 'solved' && proof.kind !== 'tooLarge';
}

/** Использование прототипа «ловушка + кнопка» на найденном решении. */
export interface TrapReleaseMetrics {
  /** Сколько раз кубик въехал в ловушку. */
  holds: number;
  /** Сколько раз кубик проехал по кнопке. */
  presses: number;
  /** Сколько раз запертый кубик был освобождён. */
  releases: number;
}

/** Посчитать ловушки-запирания и нажатия кнопки на уже найденном решении. */
export function trapReleaseMetrics(
  level: Level,
  solution: Position[],
): TrapReleaseMetrics {
  let holds = 0;
  let presses = 0;
  let releases = 0;
  let boxes: Box[] = level.boxes.map((box) => ({
    pos: box.pos.clone(),
    color: box.color,
  }));
  let state = createMechanicState(boxes.length);

  for (const dir of solution) {
    const wasTrapped = state.trapped;
    const next = moveBoxes(level, boxes, dir, 0, 0, state);
    if (!next) break;
    for (const path of next.paths ?? []) {
      for (let i = 1; i < path.length; i++) {
        const cell = level.grid.get(path[i].pos);
        if (cell === CellType.TRAP_HOLD) holds++;
        if (cell === CellType.RELEASE) presses++;
      }
    }
    if (wasTrapped !== null && next.mechanicState?.trapped === null) releases++;
    boxes = next.boxes;
    state = next.mechanicState ?? state;
  }

  return { holds, presses, releases };
}
