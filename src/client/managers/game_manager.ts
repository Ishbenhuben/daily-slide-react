import { BoardData } from '../models/board_data';

export class Level {
  readonly initialBoardData: BoardData;
  readonly targetBoards: readonly [BoardData, BoardData, BoardData];
  par: number;

  constructor(
    initialBoardData: BoardData,
    par: number
  ) {
    this.initialBoardData = initialBoardData;
    this.par = par;
    this.targetBoards = [
      initialBoardData.shuffledCopy(),
      initialBoardData.shuffledCopy(),
      initialBoardData.shuffledCopy(),
    ];
  }
}