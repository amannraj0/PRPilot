from pathlib import Path


class UnsafePath(Exception):
    pass


class FileStore:
    """Stores user uploads under one root directory."""

    def __init__(self, root: str):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, name: str) -> Path:
        p = (self.root / name).resolve()
        if self.root not in p.parents:
            raise UnsafePath(name)
        return p

    def write(self, name: str, data: bytes) -> int:
        p = self._path(name)
        p.parent.mkdir(parents=True, exist_ok=True)
        with open(p, "wb") as f:
            return f.write(data)

    def read(self, name: str) -> bytes:
        with open(self._path(name), "rb") as f:
            return f.read()

    def list(self, prefix: str = "") -> list:
        names = (str(p.relative_to(self.root)) for p in self.root.rglob("*") if p.is_file())
        return sorted(n for n in names if n.startswith(prefix))
