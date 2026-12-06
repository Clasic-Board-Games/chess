import unittest

from chess import ChessGame, IllegalMoveError, Piece


class ChessGameTests(unittest.TestCase):
    def test_initial_position_and_turn(self):
        game = ChessGame()
        self.assertEqual(game.piece_at("e1"), Piece("k", "white"))
        self.assertEqual(game.turn, "white")
        self.assertEqual(len(game.legal_moves("e2")), 2)

    def test_pieces_cannot_jump_and_captures_are_legal(self):
        game = ChessGame()
        with self.assertRaises(IllegalMoveError):
            game.move("e1", "e3")
        game.move("e2", "e4")
        game.move("d7", "d5")
        game.move("e4", "d5")
        self.assertEqual(game.piece_at("d5"), Piece("p", "white"))

    def test_castling_and_promotion(self):
        game = ChessGame()
        for source, target in (("e2", "e4"), ("e7", "e5"), ("g1", "f3"), ("b8", "c6"), ("f1", "e2"), ("g8", "f6")):
            game.move(source, target)
        game.move("e1", "g1")
        self.assertEqual(game.piece_at("f1"), Piece("r", "white"))

        game.board = {"a7": Piece("p", "white"), "e1": Piece("k", "white"), "e8": Piece("k", "black")}
        game.turn = "white"
        game.move("a7", "a8", "n")
        self.assertEqual(game.piece_at("a8"), Piece("n", "white"))


if __name__ == "__main__":
    unittest.main()
