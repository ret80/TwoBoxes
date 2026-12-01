import { episodeProfiles, progressAt } from './curve';
import {
  generateLevel,
  type GeneratedLevel,
  type GenerateLevelOptions,
} from './generate-level';
import type { MechanicId } from './mechanics';
import { EPISODE_ATTEMPTS, FALLBACK_ATTEMPT, decodeAttempt, levelSeedAt } from './recipe';

/* ------------------------------------------------------------------------- */
/* Эпизод: рецепт и кривая                                                    */
/* ------------------------------------------------------------------------- */

/**
 * Прототип «ловушка + кнопка» занимает последние уровни эпизода с ловушками:
 * к этому моменту игрок уже освоил обычную ловушку и таймер.
 *
 * Это единственное место, где тема уровня меняется по номеру: сюда же
 * приходят воркер, повторная сборка по сиду и тесты, поэтому карта остаётся
 * воспроизводимой. Число уровней — часть рецепта и входит в `RECIPE_VERSION`.
 */
export const TRAP_RELEASE_PROTOTYPE_LEVELS = 3;

export function levelMechanicsAt(
  index: number,
  count: number,
  mechanics: MechanicId[],
): MechanicId[] {
  if (!mechanics.includes('trap')) return mechanics;
  return index >= count - TRAP_RELEASE_PROTOTYPE_LEVELS ? ['trapRelease'] : mechanics;
}

/**
 * Параметры генерации уровня эпизода. Сид попытки плюс профиль — весь рецепт:
 * повторный `generateLevel` с этими же опциями даёт ту же карту.
 */
function episodeLevelOptions(
  seed: number,
  index: number,
  count: number,
  mechanics: MechanicId[],
  attempt: number,
): GenerateLevelOptions {
  const profile = episodeProfiles(count)[index];
  if (!profile) throw new Error(`Профиль уровня ${index + 1} не найден`);
  // Последняя попытка собирает карту без темы уровня — см. `FALLBACK_ATTEMPT`;
  // окно длины и квоту тупиков ей задаёт `fallbackLevelOptions`.
  const fallback = attempt === FALLBACK_ATTEMPT;
  return {
    seed: levelSeedAt(seed, index, attempt),
    moves: profile.moves,
    maxMoves: profile.moves + (profile.moves <= 5 ? 1 : 3),
    size: profile.size,
    budget: profile.budget,
    patterns: profile.patterns,
    deadEnds: profile.deadEnds,
    score: profile.score,
    candidates: 4,
    mechanics: fallback ? [] : mechanics,
    // Прототипу «ловушка + кнопка» нужно больше попыток: две клетки должны
    // сложиться в один проход, и строгая приёмка отсекает гораздо больше
    // кандидатов, чем ловушке-таймеру.
    buildAttempts: !fallback && mechanics.includes('trapRelease') ? 320 : undefined,
    progress: progressAt(index, count),
  };
}

/**
 * Послабления последней попытки, по порядку — пока карта не соберётся.
 *
 * Один набор не годится: без механик ходы неоткуда добрать, и на поздних
 * профилях (13×13, 11 ходов) приёмка отсекает всё. Наборы пробуются подряд,
 * порядок фиксирован, поэтому по сиду карта воспроизводится.
 */
const FALLBACK_RELAXATIONS = [
  { dropMoves: 1, extraMoves: 2, deadEnds: 0 },
  { dropMoves: 3, extraMoves: 1, deadEnds: 0.5 },
  { dropMoves: 99, extraMoves: 0, deadEnds: 1 },
] as const;

/** Опции карты без механик для одного шага лесенки послаблений. */
function fallbackLevelOptions(
  seed: number,
  index: number,
  count: number,
  relaxation: number,
): GenerateLevelOptions {
  const relax = FALLBACK_RELAXATIONS[relaxation];
  const options = episodeLevelOptions(seed, index, count, [], FALLBACK_ATTEMPT);
  const profile = episodeProfiles(count)[index];
  const moves = Math.max(2, profile.moves - relax.dropMoves);
  return {
    ...options,
    moves,
    // Верхняя граница — не только допуск в приёмке, но и длина блуждания: на
    // 13×13 длинный проход не влезает в бюджет, и строитель отказывает
    // (`walk-failed`) ещё до проверки. Поэтому окно не раздвигаем, а сужаем.
    maxMoves: Math.max(moves + 1, profile.moves + relax.extraMoves),
    deadEnds: Math.max(profile.deadEnds, relax.deadEnds),
  };
}

/** Запасная карта без механик: первый собравшийся шаг лесенки. */
function generateFallbackLevel(
  seed: number,
  index: number,
  count: number,
): GeneratedLevel | null {
  for (let relaxation = 0; relaxation < FALLBACK_RELAXATIONS.length; relaxation++) {
    const generated = generateLevel(fallbackLevelOptions(seed, index, count, relaxation));
    if (generated) return generated;
  }
  return null;
}

/**
 * Сид уровня вместе с рецептом: `seed` — тот самый сид, с которым карта
 * получилась, по нему уровень собирается заново (`rebuildEpisodeLevel`).
 */
export interface EpisodeLevelRecipe {
  rows: string[];
  seed: number;
}

/**
 * Сгенерировать уровень эпизода и вернуть его настоящий сид — для показа
 * игроку и повторной сборки карты.
 */
export function generateEpisodeLevelRecipe(
  seed: number,
  index: number,
  count: number,
  mechanics: MechanicId[] = [],
): EpisodeLevelRecipe {
  const theme = levelMechanicsAt(index, count, mechanics);
  let generated: GeneratedLevel | null = null;
  let options: GenerateLevelOptions | null = null;
  for (let attempt = 0; attempt < EPISODE_ATTEMPTS && !generated; attempt++) {
    options = episodeLevelOptions(seed, index, count, theme, attempt);
    generated = generateLevel(options);
  }
  // Последняя попытка: карта без механик. Строгая приёмка не нашла честную
  // раскладку ни на одном сиде — лучше уровень без порталов, чем несобранный
  // эпизод. Расслабленную приёмку вместо неё не включаем: декоративная
  // механика выглядит хуже, чем её отсутствие. Номер попытки входит в сид,
  // поэтому такая карта тоже воспроизводится из своего сида.
  if (!generated) {
    options = episodeLevelOptions(seed, index, count, [], FALLBACK_ATTEMPT);
    generated = generateFallbackLevel(seed, index, count);
  }
  if (!generated) {
    const profile = episodeProfiles(count)[index];
    throw new Error(
      `Не удалось сгенерировать уровень ${index + 1} ` +
        `(${profile.moves} ходов, ${profile.size}×${profile.size}, ` +
        `тупики ≤ ${profile.deadEnds}, оценка ≈ ${profile.score}` +
        (theme.length > 0 ? `, механики: ${theme.join(', ')}` : '') +
        ', последняя попытка без механик тоже не собралась)',
    );
  }
  return { rows: generated.rows, seed: options?.seed ?? seed };
}

/**
 * Сгенерировать один уровень эпизода по его профилю. Воркер вызывает эту
 * функцию поштучно, поэтому приоритетный уровень можно посчитать первым, а
 * очередь остальных продолжить после него.
 */
export function generateEpisodeLevel(
  seed: number,
  index: number,
  count: number,
  mechanics: MechanicId[] = [],
): string[] {
  return generateEpisodeLevelRecipe(seed, index, count, mechanics).rows;
}

/**
 * Собрать уровень эпизода заново по его сиду: рецепт (профиль уровня, номер
 * попытки, механики) восстанавливается из сида, поэтому генератор выдаёт ту же
 * самую карту. `null` — сид не из этого эпизода.
 */
export function rebuildEpisodeLevel(
  seed: number,
  index: number,
  count: number,
  mechanics: MechanicId[],
  levelSeed: number,
): string[] | null {
  const attempt = decodeAttempt(seed, index, levelSeed);
  if (attempt === null) return null;
  if (attempt === FALLBACK_ATTEMPT) return generateFallbackLevel(seed, index, count)?.rows ?? null;
  const theme = levelMechanicsAt(index, count, mechanics);
  return generateLevel(episodeLevelOptions(seed, index, count, theme, attempt))?.rows ?? null;
}

/**
 * Сгенерировать эпизод по кривой сложности. Сид фиксирован, поэтому эпизод
 * детерминирован.
 */
export function generateEpisode(
  seed: number,
  count: number,
  mechanics: MechanicId[] = [],
): string[][] {
  const levels: string[][] = [];
  for (let i = 0; i < count; i++) levels.push(generateEpisodeLevel(seed, i, count, mechanics));
  return levels;
}

