import { describe, expect, it } from 'vitest';
import { GENERATED_EPISODES } from '../data/generated-episodes';
import { createLevelFromData } from '../rules/create';
import { isMechanicRequired, trapMetrics } from './accept/mechanic-proof';
import { analyzeLevel } from './check/analyzer';
import { generateEpisodeLevelRecipe } from './episode';

/**
 * Ловушка — не украшение: если убрать её клетки, уровень обязан решаться
 * дольше или не решаться вовсе. Иначе механика только накручивает счётчик
 * ходов пустыми пропусками (уровень 3-7 с сидом 0x00f9a400 до правки: 10
 * ходов с ловушками против 5 без них).
 *
 * Тест дублирует проверку приёмки на готовом эпизоде: он ловит и регресс
 * генератора, и случай, когда строгая раскладка перестала находиться и
 * эпизод молча уехал в расслабленный проход.
 */
describe('эпизод с ловушками', () => {
  const config = GENERATED_EPISODES.find((episode) => episode.mechanics.includes('trap'));
  if (!config) throw new Error('В списке эпизодов нет эпизода с ловушками');

  it('на каждом уровне ловушка сокращает решение или делает его возможным', () => {
    for (let index = 0; index < config.levelCount; index++) {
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

      // Ловушка должна быть на траектории кратчайшего решения, а не рядом с ней.
      expect(trapMetrics(level, full.solution).hits, `${label}: ловушка вне решения`).toBeGreaterThan(0);

      // Без ловушек карта обязана стать длиннее (или нерешаемой): только тогда
      // задержка что-то решает, а не просто съедает ходы. Проверка — та же
      // функция, что и в приёмке: тест не переписывает критерий по-своему.
      expect(
        isMechanicRequired(level, ['trap'], full.solution.length),
        `${label}: без ловушек решение не длиннее`,
      ).toBe(true);
    }
  }, 300_000);
});
