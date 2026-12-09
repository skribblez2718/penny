"""Run one literal argv in a native Linux PTY. Never write to its keyboard."""

import codecs
import errno
import os
import pty
import re
import selectors
import signal
import sys
import termios
import time
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from pathlib import Path
from types import FrameType


class Cancelled(Exception):
    pass


class Clarification(Exception):
    pass


class Supervisor:
    def __init__(self, idle_seconds: int, parent: int, directory: Path) -> None:
        self.idle = idle_seconds
        self.parent = parent
        self.activity = directory / ".activity"
        self.prompt = directory / ".needs-input"
        self.question = directory / ".clarification"
        self.last_stamp = 0
        self.last_progress = time.monotonic()
        self.cancelled = False

    def cancel(self, signum: int, frame: FrameType | None) -> None:
        self.cancelled = True

    def check(self) -> None:
        if self.cancelled or os.getppid() != self.parent:
            raise Cancelled("Coordinator interrupted")
        if self.prompt.exists():
            raise Cancelled("Pi requested operator input; no input or approval was supplied")
        if self.question.exists():
            raise Clarification
        with suppress(FileNotFoundError):
            stamp = self.activity.lstat().st_mtime_ns
            if stamp != self.last_stamp:
                self.last_stamp = stamp
                self.last_progress = time.monotonic()
        if time.monotonic() - self.last_progress >= self.idle:
            raise TimeoutError(f"No benchmark activity for {self.idle}s; check setup or pending UI")


class TerminalView:
    """Mirror text and drawing controls, not Pi's keyboard negotiation or device queries.

    Passing Pi's Kitty keyboard push through would turn Ctrl+C into input bytes
    instead of SIGINT on supporting terminals. Control strings can span PTY reads.
    """

    drawing = re.compile(r"(?:[0-9;:]*[ABCDEFGHJKSTdfm]|\?(?:25|2026)[hl])")

    def __init__(self) -> None:
        self.decoder = codecs.getincrementaldecoder("utf-8")("replace")
        self.state = "text"
        self.params = ""

    def _csi(self, ch: str, out: list[str]) -> None:
        if "@" <= ch <= "~":
            if self.state == "csi" and self.drawing.fullmatch(self.params + ch):
                out.append("\x1b[" + self.params + ch)
            self.state = "text"
        elif self.state == "csi":
            if len(self.params) < 64 and ch in "0123456789;:?":
                self.params += ch
            else:
                self.state = "discard-csi"

    def render(self, data: bytes) -> bytes:
        out: list[str] = []
        for ch in self.decoder.decode(data):
            if self.state in ("string", "string-escape"):
                if ch in ("\a", "\x9c") or (self.state == "string-escape" and ch == "\\"):
                    self.state = "text"
                else:
                    self.state = "string-escape" if ch == "\x1b" else "string"
            elif ch == "\x1b":
                self.state = "escape"
            elif self.state == "escape":
                self.state = "csi" if ch == "[" else "string" if ch in "]PX^_" else "text"
                self.params = ""
            elif self.state in ("csi", "discard-csi"):
                self._csi(ch, out)
            elif ch in "\b\t\n\r" or (ch >= " " and not "\x7f" <= ch <= "\x9f"):
                out.append(ch)
        return "".join(out).encode("utf-8")


@contextmanager
def display() -> Iterator[bool]:
    """Expose native frames only to a foreground terminal, never a log/pipe.

    Terminal query responses and typed input belong to neither Pi nor the next
    shell command. Keep ISIG for Ctrl+C, suppress echo, flush on restoration.
    """
    foreground = False
    if os.isatty(0) and os.isatty(1):
        with suppress(OSError):  # a scheduler may attach a tty without owning it
            foreground = os.tcgetpgrp(0) == os.getpgrp()
    if not foreground:
        yield False
        return
    saved = termios.tcgetattr(0)
    mode = termios.tcgetattr(0)
    mode[3] = (mode[3] | termios.ISIG) & ~(termios.ECHO | termios.ICANON)
    mode[1] &= ~termios.OPOST  # PTY bytes are already rendered for a terminal.
    termios.tcsetattr(0, termios.TCSAFLUSH, mode)
    try:
        yield True
    finally:
        try:
            # Pi usually restores its terminal; an aborted Pi may not have done so.
            os.write(1, b"\x1b[?2026l\x1b[0m\x1b[?25h")
        finally:
            termios.tcsetattr(0, termios.TCSAFLUSH, saved)


def terminal_size(visible: bool) -> tuple[int, int]:
    if visible:
        rows, cols = termios.tcgetwinsize(1)
        if rows and cols:
            return rows, cols
    return 32, 100


def drain(
    selector: selectors.BaseSelector, master: int, view: TerminalView | None, timeout: float = 0.2
) -> None:
    for _ in selector.select(timeout):
        try:
            frame = os.read(master, 65536)
        except OSError as exc:
            if exc.errno != errno.EIO:  # Linux PTY slave closed
                raise
            frame = b""
        if not frame:
            selector.unregister(master)
        elif view is not None:
            frame = view.render(frame)
            while frame:
                frame = frame[os.write(1, frame) :]


def terminate(pid: int) -> None:
    # The unreaped forkpty child owns this session/process group. Signal the pid too
    # in case cancellation arrived before the child's setsid completed.
    for sig in (signal.SIGTERM, signal.SIGKILL):
        with suppress(ProcessLookupError):
            os.killpg(pid, sig)
        with suppress(ProcessLookupError):
            os.kill(pid, sig)
        if sig == signal.SIGTERM:
            time.sleep(0.5)
    os.waitpid(pid, 0)


def run(supervisor: Supervisor, argv: list[str], visible: bool) -> int:
    view = TerminalView() if visible else None
    supervisor.check()
    size = terminal_size(visible)
    pid, master = pty.fork()
    if pid == 0:
        try:
            for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
                signal.signal(sig, signal.SIG_DFL)
            termios.tcsetwinsize(0, size)
            if not visible or not os.environ.get("TERM"):
                os.environ["TERM"] = "xterm-256color"
            os.execvp(argv[0], argv)
        finally:
            os._exit(127)
    reaped = False
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(master, selectors.EVENT_READ)
            while True:
                supervisor.check()
                done, status = os.waitpid(pid, os.WNOHANG)
                if done:
                    reaped = True
                    supervisor.check()
                    # Display any last frame already buffered when Pi exited.
                    while view and selector.select(0):
                        supervisor.check()
                        drain(selector, master, view, 0)
                    code = os.waitstatus_to_exitcode(status)
                    return code if code >= 0 else 128 - code
                if visible and (current := terminal_size(True)) != size:
                    size = current
                    termios.tcsetwinsize(master, size)
                drain(selector, master, view)
    finally:
        if not reaped:
            terminate(pid)
        os.close(master)


def main() -> int:
    idle, parent, *argv = sys.argv[1:]
    if not argv or int(idle) <= 0 or os.geteuid() == 0:
        raise ValueError(
            "Expected an ordinary account, positive idle interval and a session command"
        )
    # Keep the coordinator's directory lock until orphan-PTY cleanup finishes,
    # but never give the benchmarked process the lock descriptor.
    if os.environ.pop("EFFORT_RUN_LOCK", "0") == "1":
        os.set_inheritable(3, False)
    owner = Supervisor(int(idle), int(parent), Path(os.environ["PI_CODING_AGENT_SESSION_DIR"]))
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, owner.cancel)
    with display() as visible:
        return run(owner, argv, visible)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Clarification:
        sys.exit(123)  # Coordinator verifies the transcript and marker before advancing.
    except (Cancelled, TimeoutError) as exc:
        sys.stderr.write(f"effort: {exc}\n")
        sys.exit(124 if isinstance(exc, TimeoutError) else 125)
