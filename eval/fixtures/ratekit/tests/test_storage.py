import tempfile
import unittest

from ratekit.storage import FileStore, UnsafePath


class StorageTest(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            s = FileStore(d)
            s.write("a/b.txt", b"hi")
            self.assertEqual(s.read("a/b.txt"), b"hi")
            self.assertEqual(s.list(), ["a/b.txt"])

    def test_rejects_parent_dir(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(UnsafePath):
                FileStore(d).write("../escape.txt", b"x")


if __name__ == "__main__":
    unittest.main()
