import { CellType } from '../../types/cell';
import { getMechanic } from '../mechanics';
import { createRng, mixSeed } from '../rng';
import { finishCandidate, prepareStage } from './stage';
import type { BuildContext, BuildOutcome } from './types';

/**
 * Строитель прототипа «ловушка + кнопка».
 *
 * Саму пару раскладывает механика (`trapReleaseMechanic.place`): критерии
 * выбора ловушки-ворот и кнопки на маршруте партнёра живут в одном месте,
 * иначе проход «от решения» и случайное блуждание ставили бы пару по разным
 * правилам. Строитель отвечает только за конвейер: поле, старты, блуждание и
 * проверку, что новое блуждание задело обе клетки.
 */
export function buildTrapReleaseCandidate(ctx: BuildContext): BuildOutcome {
  const rng = createRng(mixSeed(ctx.seed, ctx.attempt, 0x4b71));

  const prepared = prepareStage(ctx, rng);
  if (!prepared.ok) return prepared;
  const { stage } = prepared;
  const { draft } = stage;

  // Остальные механики — до пары: они не должны занять её клетки.
  for (const module of ctx.modules) {
    if (module.id === 'trapRelease') continue;
    if (!module.place(draft, rng)) return { ok: false, reason: 'mechanic-space' };
  }

  if (!getMechanic('trapRelease').place(draft, rng)) {
    return { ok: false, reason: 'mechanic-space' };
  }

  const gate = [...draft.cells].find(([, cell]) => cell === CellType.TRAP_HOLD)?.[0];
  const press = [...draft.cells].find(([, cell]) => cell === CellType.RELEASE)?.[0];
  if (gate === undefined || press === undefined) return { ok: false, reason: 'mechanic-space' };

  return finishCandidate({
    ctx,
    rng,
    stage,
    // Блуждание с механиками обязано пройти ворота, а потом нажать кнопку:
    // иначе цели окажутся там, где механику так и не проверили.
    requireRoute: {
      test: (walk) => {
        const gateVisit = walk.route.find((cell) => cell.index === gate);
        const pressVisit = walk.route.find((cell) => cell.index === press);
        return !!gateVisit && !!pressVisit && (pressVisit.step ?? 0) > (gateVisit.step ?? 0);
      },
      reason: 'mechanic-space',
    },
  });
}
