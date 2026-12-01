/**
 * Изменяемое состояние механик, которое переживает отдельный ход.
 *
 * Кубики и стены статичны, но ловушки и переключатели меняют состояние поля:
 * - `locks[i]` — сколько ходов кубик i ещё пропустит (ловушка-таймер);
 * - `rotorFlip` — переключатель перевернул все ротаторы;
 * - `trapped` — индекс кубика, запертого ловушкой с кнопкой, пока партнёр не
 *   проедет по клетке-кнопке (`null` — никто не заперт).
 *
 * Состояние входит в ключ поиска решателя, иначе BFS считал бы разные позиции
 * кубиков на одинаковых клетках одним и тем же состоянием.
 */
export interface MechanicState {
  locks: number[];
  rotorFlip: boolean;
  trapped: number | null;
}

export function createMechanicState(boxCount: number, rotorFlip = false): MechanicState {
  return { locks: Array.from({ length: boxCount }, () => 0), rotorFlip, trapped: null };
}

export function cloneMechanicState(state: MechanicState): MechanicState {
  return { locks: [...state.locks], rotorFlip: state.rotorFlip, trapped: state.trapped };
}
