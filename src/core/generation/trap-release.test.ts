import { describe, expect, it } from 'vitest';
import { GENERATED_EPISODES } from '../data/generated-episodes';
import { createLevelFromData } from '../rules/create';
import { CellType } from '../types/cell';
import {
  isMechanicRequired,
  stripCells,
  trapReleaseMetrics,
} from './accept/mechanic-proof';
import { analyzeLevel } from './check/analyzer';
import { TRAP_RELEASE_PROTOTYPE_LEVELS, generateEpisodeLevelRecipe, levelMechanicsAt } from './episode';

/**
 * Метрики прототипа «ловушка + кнопка» на живом эпизоде (§6 документа
 * `docs/trap_mechanic_experiment_2026-12-01.md`):
 *
 * - без ловушки решение обязано стать **дольше или невозможным**;
 * - кнопка обязана встречаться в **каждом** решении: с выключенным
 *   освобождением победы нет.
 *
 * Проверка идёт тем же кодом, что и приёмка генератора, поэтому тест ловит и
 * регресс правил, и откат эпизода в расслабленный проход.
 */
describe('прототип «ловушка + кнопка» в эпизоде 3', () => {
  const config = GENERATED_EPISODES.find((episode) => episode.mechanics.includes('trap'));
  if (!config) throw new Error('В списке эпизодов нет эпизода с ловушками');

  const first = config.levelCount - TRAP_RELEASE_PROTOTYPE_LEVELS;

  it('прототип занимает последние уровни эпизода, остальные остаются на таймере', () => {
    for (let index = 0; index < config.levelCount; index++) {
      const theme = levelMechanicsAt(index, config.levelCount, config.mechanics);
      expect(theme, `уровень ${index + 1}`).toEqual(
        index >= first ? ['trapRelease'] : ['trap'],
      );
    }
  });

  it('на каждом уровне прототипа обе клетки обязательны', () => {
    const table: string[] = [];
    for (let index = first; index < config.levelCount; index++) {
      const label = `уровень ${index + 1}`;
      const { rows } = generateEpisodeLevelRecipe(
        config.seed,
        index,
        config.levelCount,
        config.mechanics,
      );
      const level = createLevelFromData(config.episodeId, index, rows);

      const full = analyzeLevel(level);
      expect(full.kind, label).toBe('solved');
      if (full.kind !== 'solved') continue;
      const moves = full.solution.length;

      const usage = trapReleaseMetrics(level, full.solution);
      expect(usage.holds, `${label}: ловушка не сработала`).toBeGreaterThan(0);
      expect(usage.presses, `${label}: кнопку не нажимали`).toBeGreaterThan(0);
      expect(usage.releases, `${label}: кнопка никого не освободила`).toBeGreaterThan(0);

      // §6: «без ловушки решение дольше или невозможно» — ловушка убирается,
      // кнопка остаётся и становится бесполезной.
      const withoutTrap = analyzeLevel(
        stripCells(level, (cell) => cell === CellType.TRAP_HOLD),
        { maxSolutionLength: moves },
      );
      // `tooLarge` — не доказательство: граф не дошёл до победы, но и
      // «нельзя» утверждать нельзя.
      expect(
        ['tooLong', 'unsolvable'],
        `${label}: без ловушки решение не длиннее`,
      ).toContain(withoutTrap.kind);
      const bareMoves = withoutTrap.kind === 'tooLong' ? `>${moves}` : 'нерешаем';

      // Без пары целиком: ловушка + кнопка.
      expect(
        isMechanicRequired(level, ['trapRelease'], moves),
        `${label}: без пары решение не длиннее`,
      ).toBe(true);

      // Кнопка обязательна в каждом решении.
      const withoutRelease = analyzeLevel(level, { forbidRelease: true });
      expect(withoutRelease.kind, `${label}: проходится без кнопки`).toBe('unsolvable');

      table.push(
        `3-${index + 1}: ${moves} ходов, без ловушки ${bareMoves}, ` +
          `вход ${usage.holds}, нажатий ${usage.presses}, освобождений ${usage.releases}, ` +
          `тупики ${(full.deadEnds / full.states).toFixed(2)}, состояний ${full.states}`,
      );
    }

    // Таблица метрик попадает в отчёт теста: числа из §6 документа.
    console.log(table.join('\n'));
    expect(table).toHaveLength(TRAP_RELEASE_PROTOTYPE_LEVELS);
  }, 300_000);
});
