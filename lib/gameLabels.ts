import type { T } from "@/lib/i18n/core";
import type { GameLabels } from "@/components/GameBoard";

/** Computer opponents, named after chess pieces (easy → hard). */
export const AI_NAMES: Record<number, string> = { 1: "Pawn", 2: "Knight", 3: "Bishop", 4: "Rook", 5: "Queen" };
export const AI_ICONS: Record<number, string> = { 1: "♟", 2: "♞", 3: "♝", 4: "♜", 5: "♛" };
export const aiName = (t: T, level: number | null | undefined) => t("Computer: {name}", { name: t(AI_NAMES[level ?? 1] ?? "Pawn") });

export function gameLabels(t: T): GameLabels {
  return {
    yourMove: t("Your move!"), theirMove: t("Opponent's move…"), thinking: t("The computer is thinking…"), check: t("check!"),
    waitingAccept: t("Waiting for your classmate to accept the challenge…"), youWon: t("You won! 🏆"), youLost: t("You lost. Try again!"),
    draw: t("Draw"), whiteWon: t("White won"), blackWon: t("Black won"),
    resign: t("Resign"), resignConfirm: t("Give up this game?"), cancel: t("Cancel"), offerDraw: t("Offer a draw"),
    drawOffered: t("Draw offered — waiting for an answer"), drawOfferedToYou: t("Your opponent offers a draw."),
    acceptDraw: t("Accept draw"), declineDraw: t("Keep playing"), moves: t("Moves"), noMoves: t("No moves yet."),
    promote: t("Promote to:"), error: t("Something went wrong. Try again."), outOfSync: t("The board was updated. Try your move again."),
    spectating: t("Live game"), declined: t("Challenge declined"), cancelled: t("Challenge cancelled"),
    r_checkmate: t("checkmate"), r_resign: t("resignation"), r_stalemate: t("stalemate"), r_repetition: t("threefold repetition"),
    r_fifty: t("50-move rule"), r_material: t("not enough pieces to mate"), r_agreement: t("agreed"),
  };
}
