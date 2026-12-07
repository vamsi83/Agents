"""Snake game built with the Python standard library (tkinter).

Controls:
  Arrow keys or WASD — move
  Space or Enter    — restart after game over
  Escape            — quit
"""

import random
import tkinter as tk

CELL = 24
COLS = 24
ROWS = 20
WIDTH = COLS * CELL
HEIGHT = ROWS * CELL
TICK_MS = 110

BG = "#1b1f2a"
GRID = "#242938"
SNAKE = "#3ddc97"
HEAD = "#7dffc3"
FOOD = "#ff5d73"
TEXT = "#e8eef7"
MUTED = "#8b95a8"


class SnakeGame:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("Snake")
        self.root.resizable(False, False)
        self.root.configure(bg=BG)

        header = tk.Frame(root, bg=BG)
        header.pack(fill="x", padx=16, pady=(12, 4))

        self.score_var = tk.StringVar(value="Score: 0")
        self.best_var = tk.StringVar(value="Best: 0")
        tk.Label(
            header,
            textvariable=self.score_var,
            font=("Segoe UI", 16, "bold"),
            fg=TEXT,
            bg=BG,
        ).pack(side="left")
        tk.Label(
            header,
            textvariable=self.best_var,
            font=("Segoe UI", 16),
            fg=MUTED,
            bg=BG,
        ).pack(side="right")

        self.canvas = tk.Canvas(
            root,
            width=WIDTH,
            height=HEIGHT,
            bg=BG,
            highlightthickness=0,
        )
        self.canvas.pack(padx=16, pady=(4, 8))

        self.hint = tk.Label(
            root,
            text="Arrow keys or WASD to move",
            font=("Segoe UI", 10),
            fg=MUTED,
            bg=BG,
        )
        self.hint.pack(pady=(0, 12))

        self.best = 0
        self.after_id = None
        self.direction = (1, 0)
        self.pending = (1, 0)
        self.snake = []
        self.food = (0, 0)
        self.score = 0
        self.alive = True

        root.bind("<Key>", self.on_key)
        self.reset()

    def reset(self) -> None:
        if self.after_id is not None:
            self.root.after_cancel(self.after_id)
            self.after_id = None

        mid_y = ROWS // 2
        self.snake = [(4, mid_y), (3, mid_y), (2, mid_y)]
        self.direction = (1, 0)
        self.pending = (1, 0)
        self.score = 0
        self.alive = True
        self.score_var.set("Score: 0")
        self.hint.config(text="Arrow keys or WASD to move")
        self.place_food()
        self.draw()
        self.schedule()

    def place_food(self) -> None:
        occupied = set(self.snake)
        free = [
            (x, y)
            for x in range(COLS)
            for y in range(ROWS)
            if (x, y) not in occupied
        ]
        self.food = random.choice(free) if free else self.snake[0]

    def on_key(self, event: tk.Event) -> None:
        key = event.keysym.lower()
        if key in ("escape",):
            self.root.destroy()
            return
        if not self.alive and key in ("space", "return"):
            self.reset()
            return

        moves = {
            "up": (0, -1),
            "w": (0, -1),
            "down": (0, 1),
            "s": (0, 1),
            "left": (-1, 0),
            "a": (-1, 0),
            "right": (1, 0),
            "d": (1, 0),
        }
        if key not in moves or not self.alive:
            return

        next_dir = moves[key]
        # Ignore a 180-degree turn into the current travel direction.
        if (next_dir[0] + self.direction[0], next_dir[1] + self.direction[1]) == (0, 0):
            return
        self.pending = next_dir

    def schedule(self) -> None:
        self.after_id = self.root.after(TICK_MS, self.tick)

    def tick(self) -> None:
        if not self.alive:
            return

        self.direction = self.pending
        head_x, head_y = self.snake[0]
        dx, dy = self.direction
        new_head = (head_x + dx, head_y + dy)

        hit_wall = not (0 <= new_head[0] < COLS and 0 <= new_head[1] < ROWS)
        # The tail cell is vacated unless the snake is about to grow.
        body = self.snake[:-1] if new_head != self.food else self.snake
        if hit_wall or new_head in body:
            self.game_over()
            return

        self.snake.insert(0, new_head)
        if new_head == self.food:
            self.score += 1
            if self.score > self.best:
                self.best = self.score
            self.score_var.set(f"Score: {self.score}")
            self.best_var.set(f"Best: {self.best}")
            self.place_food()
        else:
            self.snake.pop()

        self.draw()
        self.schedule()

    def game_over(self) -> None:
        self.alive = False
        self.draw()
        self.canvas.create_rectangle(
            WIDTH * 0.15,
            HEIGHT * 0.32,
            WIDTH * 0.85,
            HEIGHT * 0.68,
            fill="#12151d",
            outline="#3a4256",
            width=2,
        )
        self.canvas.create_text(
            WIDTH / 2,
            HEIGHT * 0.44,
            text="Game over",
            fill=TEXT,
            font=("Segoe UI", 28, "bold"),
        )
        self.canvas.create_text(
            WIDTH / 2,
            HEIGHT * 0.56,
            text=f"Score {self.score}    ·    Space to restart",
            fill=MUTED,
            font=("Segoe UI", 12),
        )
        self.hint.config(text="Press Space or Enter to play again")

    def draw(self) -> None:
        self.canvas.delete("all")
        for x in range(COLS):
            for y in range(ROWS):
                if (x + y) % 2 == 0:
                    self.canvas.create_rectangle(
                        x * CELL,
                        y * CELL,
                        (x + 1) * CELL,
                        (y + 1) * CELL,
                        fill=GRID,
                        outline="",
                    )

        fx, fy = self.food
        pad = 4
        self.canvas.create_oval(
            fx * CELL + pad,
            fy * CELL + pad,
            (fx + 1) * CELL - pad,
            (fy + 1) * CELL - pad,
            fill=FOOD,
            outline="",
        )

        for index, (x, y) in enumerate(self.snake):
            inset = 2 if index else 1
            color = HEAD if index == 0 else SNAKE
            self.canvas.create_rectangle(
                x * CELL + inset,
                y * CELL + inset,
                (x + 1) * CELL - inset,
                (y + 1) * CELL - inset,
                fill=color,
                outline="",
            )


def main() -> None:
    root = tk.Tk()
    SnakeGame(root)
    root.mainloop()


if __name__ == "__main__":
    main()
