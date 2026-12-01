import { createRng, mixSeed } from '../rng';
import { chooseGate } from '../mechanics/gate';
import type { BuildContext, BuildOutcome } from './types';
import { finishCandidate, prepareStage } from './stage';

/**
 * Строитель «ловушка как ворота».
 *
 * Отличие от обычной раскладки: ловушка ставится не на случайную клетку
 * маршрута, а в точку, где задержка может изменить порядок кубиков. Кандидат
 * всё равно проходит общую приёмку, включая `stripMechanics`: если без
 * ловушки уровень решается не длиннее, он будет отброшен.
 */
export function buildTrapGateCandidate(ctx: BuildContext): BuildOutcome {
  const rng = createRng(mixSeed(ctx.seed, ctx.attempt, 0x7a9e));

  const prepared = prepareStage(ctx, rng);
  if (!prepared.ok) return prepared;
  const { stage } = prepared;

  // Сначала остальные механики: они не должны занять выбранные ворота.
  for (const module of ctx.modules) {
    if (module.id === 'trap') continue;
    if (!module.place(stage.draft, rng)) return { ok: false, reason: 'mechanic-space' };
  }

  const free = stage.draft.route?.filter(
    (cell) =>
      stage.floor[cell.index] === 1 &&
      !stage.draft.cells.has(cell.index) &&
      !stage.draft.reserved?.has(cell.index),
  );
  const gate = chooseGate(free ?? [], stage.floor, ctx.progress, rng);
  if (!gate) return { ok: false, reason: 'mechanic-space' };
  stage.draft.cells.set(gate.index, gate.cell);

  return finishCandidate({
    ctx,
    rng,
    stage,
    // Ворота бесполезны, если новое блуждание их не задело.
    requireRoute: {
      test: (walk) => walk.route.some((cell) => cell.index === gate.index),
      reason: 'mechanic-space',
    },
  });
}
