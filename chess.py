"""A small, dependency-free chess rules engine."""

from dataclasses import dataclass
from typing import Optional

FILES = "abcdefgh"
PROMOTIONS = "qrbn"


class IllegalMoveError(ValueError):
    """Raised when a move is not legal in the current position."""


@dataclass(frozen=True)
class Piece:
    kind: str
    color: str

    def __str__(self) -> str:
        return self.kind.upper() if self.color == "white" else self.kind


class ChessGame:
    """Play chess using algebraic board coordinates (for example, ``e2``)."""

    def __init__(self) -> None:
        self.board: dict[str, Piece] = {}
        self.turn = "white"
        self.castling = {"K", "Q", "k", "q"}
        self.en_passant: Optional[str] = None
        self._setup()

    def _setup(self) -> None:
        order = "rnbqkbnr"
        for i, kind in enumerate(order):
            self.board[FILES[i] + "1"] = Piece(kind, "white")
            self.board[FILES[i] + "2"] = Piece("p", "white")
            self.board[FILES[i] + "7"] = Piece("p", "black")
            self.board[FILES[i] + "8"] = Piece(kind, "black")

    @staticmethod
    def _square(square: str) -> tuple[int, int]:
        if len(square) != 2 or square[0] not in FILES or square[1] not in "12345678":
            raise ValueError(f"invalid square: {square}")
        return FILES.index(square[0]), int(square[1]) - 1

    @staticmethod
    def _name(x: int, y: int) -> str:
        return FILES[x] + str(y + 1)

    @staticmethod
    def _other(color: str) -> str:
        return "black" if color == "white" else "white"

    def piece_at(self, square: str) -> Optional[Piece]:
        self._square(square)
        return self.board.get(square)

    def _attacked(self, square: str, by: str) -> bool:
        x, y = self._square(square)
        for source, piece in self.board.items():
            if piece.color != by:
                continue
            sx, sy = self._square(source)
            dx, dy = x - sx, y - sy
            if piece.kind == "p":
                if abs(dx) == 1 and dy == (1 if by == "white" else -1):
                    return True
            elif piece.kind == "n" and (abs(dx), abs(dy)) in ((1, 2), (2, 1)):
                return True
            elif piece.kind == "k" and max(abs(dx), abs(dy)) == 1:
                return True
            elif piece.kind in "brq":
                diagonal = abs(dx) == abs(dy) and dx != 0
                straight = (dx == 0) != (dy == 0)
                if (piece.kind == "b" and not diagonal) or (piece.kind == "r" and not straight):
                    continue
                if piece.kind == "q" and not (diagonal or straight):
                    continue
                step_x, step_y = (0 if dx == 0 else dx // abs(dx)), (0 if dy == 0 else dy // abs(dy))
                cx, cy = sx + step_x, sy + step_y
                clear = True
                while (cx, cy) != (x, y):
                    if self._name(cx, cy) in self.board:
                        clear = False
                        break
                    cx, cy = cx + step_x, cy + step_y
                if clear:
                    return True
        return False

    def in_check(self, color: Optional[str] = None) -> bool:
        color = color or self.turn
        king = next((s for s, p in self.board.items() if p == Piece("k", color)), None)
        return king is None or self._attacked(king, self._other(color))

    def _pseudo(self, source: str, target: str, promotion: str = "q") -> bool:
        piece = self.board.get(source)
        if piece is None or piece.color != self.turn:
            return False
        if source == target or (target in self.board and self.board[target].color == piece.color):
            return False
        sx, sy = self._square(source)
        tx, ty = self._square(target)
        dx, dy = tx - sx, ty - sy
        if piece.kind == "p":
            direction = 1 if piece.color == "white" else -1
            start = 1 if piece.color == "white" else 6
            if dx == 0 and dy == direction and target not in self.board:
                return True
            if dx == 0 and dy == 2 * direction and sy == start and target not in self.board and self._name(sx, sy + direction) not in self.board:
                return True
            return abs(dx) == 1 and dy == direction and (target in self.board or target == self.en_passant)
        if piece.kind == "n":
            return (abs(dx), abs(dy)) in ((1, 2), (2, 1))
        if piece.kind == "k":
            if max(abs(dx), abs(dy)) == 1:
                return True
            return dy == 0 and abs(dx) == 2 and self._can_castle(source, target)
        diagonal, straight = abs(dx) == abs(dy) and dx != 0, (dx == 0) != (dy == 0)
        if piece.kind == "b" and not diagonal or piece.kind == "r" and not straight or piece.kind == "q" and not (diagonal or straight):
            return False
        step_x, step_y = (0 if dx == 0 else dx // abs(dx)), (0 if dy == 0 else dy // abs(dy))
        x, y = sx + step_x, sy + step_y
        while (x, y) != (tx, ty):
            if self._name(x, y) in self.board:
                return False
            x, y = x + step_x, y + step_y
        return True

    def _can_castle(self, source: str, target: str) -> bool:
        rights = {("e1", "g1"): "K", ("e1", "c1"): "Q", ("e8", "g8"): "k", ("e8", "c8"): "q"}
        right = rights.get((source, target))
        if right not in self.castling or self.in_check():
            return False
        rook = "h" if target[0] == "g" else "a"
        rook_square = rook + source[1]
        if self.board.get(rook_square) != Piece("r", self.turn):
            return False
        sx, sy = self._square(source)
        tx, _ = self._square(target)
        between = range(min(sx, tx), max(sx, tx) + 1)
        if any(self._name(x, sy) in self.board and x not in (sx, self._square(rook_square)[0]) for x in between):
            return False
        enemy = self._other(self.turn)
        return not any(self._attacked(self._name(x, sy), enemy) for x in (sx + (1 if tx > sx else -1), tx))

    def _copy(self) -> "ChessGame":
        game = object.__new__(ChessGame)
        game.board, game.turn = self.board.copy(), self.turn
        game.castling, game.en_passant = self.castling.copy(), self.en_passant
        return game

    def legal_moves(self, source: Optional[str] = None) -> list[tuple[str, str]]:
        sources = [source] if source else [s for s, p in self.board.items() if p.color == self.turn]
        result = []
        for start in sources:
            if start not in self.board:
                continue
            for x in range(8):
                for y in range(8):
                    end = self._name(x, y)
                    if self._pseudo(start, end):
                        trial = self._copy()
                        try:
                            trial._move(start, end)
                        except IllegalMoveError:
                            continue
                        if not trial.in_check(self.turn):
                            result.append((start, end))
        return result

    def _move(self, source: str, target: str, promotion: str = "q") -> None:
        piece = self.board.pop(source)
        sx, sy = self._square(source)
        tx, ty = self._square(target)
        if piece.kind == "p" and target == self.en_passant and target not in self.board:
            self.board.pop(self._name(tx, ty - (1 if piece.color == "white" else -1)))
        if piece.kind == "k" and abs(tx - sx) == 2:
            rook_source = self._name(7 if tx > sx else 0, sy)
            rook_target = self._name(sx + (1 if tx > sx else -1), sy)
            self.board[rook_target] = self.board.pop(rook_source)
        if piece.kind == "p" and ty in (0, 7):
            if promotion not in PROMOTIONS:
                raise IllegalMoveError("promotion must be one of q, r, b, n")
            piece = Piece(promotion, piece.color)
        self.board[target] = piece
        self._update_rights(source, target, piece)
        self.en_passant = self._name(sx, (sy + ty) // 2) if piece.kind == "p" and abs(ty - sy) == 2 else None
        self.turn = self._other(self.turn)

    def _update_rights(self, source: str, target: str, piece: Piece) -> None:
        self.castling -= {"e1": {"K", "Q"}, "a1": {"Q"}, "h1": {"K"}, "e8": {"k", "q"}, "a8": {"q"}, "h8": {"k"}}.get(source, set())
        self.castling -= {"a1": {"Q"}, "h1": {"K"}, "a8": {"q"}, "h8": {"k"}}.get(target, set())

    def move(self, source: str, target: str, promotion: str = "q") -> None:
        self._square(source)
        self._square(target)
        if (source, target) not in self.legal_moves(source):
            raise IllegalMoveError(f"illegal move: {source}-{target}")
        self._move(source, target, promotion.lower())

    @property
    def checkmate(self) -> bool:
        return self.in_check() and not self.legal_moves()

    @property
    def stalemate(self) -> bool:
        return not self.in_check() and not self.legal_moves()
