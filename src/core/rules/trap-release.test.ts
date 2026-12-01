import { describe, expect, it } from 'vitest';
import { CellType } from '../types/cell';
import { Position } from '../types/position';
import { analyzeLevel } from '../generation/check/analyzer';
import { stripCells } from '../generation/accept/mechanic-proof';
import { createLevelFromData } from './create';
import { moveBoxes, stepBoxes } from './move';

/**
 * Прототип «ловушка + кнопка»: ловушка запирает кубик, пока второй не проедет
 * по кнопке. Уровень специально маленький: проверяем именно правило, а не
 * качество генерации (для этого — `generation/trap-release.test.ts`).
 *
 * ```
 * #######
 * #R.h.r#   красный едет вправо и встаёт в ловушку
 * #.....#
 * #Y.o.y#   жёлтый проезжает кнопку и освобождает красного
 * #######
 * ```
 */
const ROWS = ['#######', '#R.h.r#', '#.....#', '#Y.o.y#', '#######'];

function level() {
  return createLevelFromData(0, 0, ROWS);
}

describe('ловушка с кнопкой', () => {
  it('запирает кубик и держит его, пока партнёр не нажмёт кнопку', () => {
    const game = level();
    const first = stepBoxes(game, game.boxes, new Position(1, 0))!;

    // Красный остановился в ловушке, жёлтый доехал до своей цели.
    expect(`${first.boxes[0].pos.x},${first.boxes[0].pos.y}`).toBe('3,1');
    expect(first.mechanicState.trapped).toBe(0);
    expect(`${first.boxes[1].pos.x},${first.boxes[1].pos.y}`).toBe('5,3');

    // Запертый кубик не двигается даже своим ходом.
    const held = stepBoxes(game, first.boxes, new Position(1, 0), first.mechanicState);
    expect(held).toBeNull();

    // Жёлтый едет обратно и проезжает кнопку — красный освобождён.
    const pressed = stepBoxes(game, first.boxes, new Position(-1, 0), first.mechanicState)!;
    expect(pressed.mechanicState.trapped).toBeNull();
    expect(`${pressed.boxes[0].pos.x},${pressed.boxes[0].pos.y}`).toBe('3,1');
  });

  it('кнопка в том же ходе не освобождает — сначала освобождение, потом запор', () => {
    const game = level();
    const first = stepBoxes(game, game.boxes, new Position(1, 0))!;
    // В первом ходе жёлтый как раз проехал кнопку, но красный всё равно заперт:
    // кнопка обрабатывается раньше ловушки.
    expect(first.mechanicState.trapped).toBe(0);
  });

  it('без кнопки уровень не решается, а с ней проходится за три хода', () => {
    const game = level();
    const first = moveBoxes(game, game.boxes, new Position(1, 0), 0, 0)!;
    const second = moveBoxes(game, first.boxes, new Position(-1, 0), 1, 0, first.mechanicState)!;
    const third = moveBoxes(game, second.boxes, new Position(1, 0), 2, 0, second.mechanicState)!;
    expect(third.boxes.map((box) => `${box.pos.x},${box.pos.y}`)).toEqual(['5,1', '5,3']);

    // Выключенное освобождение: запертый красный не доедет до цели.
    const noRelease = analyzeLevel(game, { forbidRelease: true });
    expect(noRelease.kind).toBe('unsolvable');

    // Без ловушки (кнопка остаётся, но никого не запирает) — один ход.
    const noTrap = stripCells(game, (cell) => cell === CellType.TRAP_HOLD);
    const bare = analyzeLevel(noTrap);
    expect(bare.kind).toBe('solved');
    if (bare.kind === 'solved') expect(bare.solution.length).toBe(1);
  });
});
