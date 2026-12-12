import unittest

from shopcart.inventory import Inventory, OutOfStock


class InventoryTest(unittest.TestCase):
    def test_reserve_release(self):
        inv = Inventory({"TEA": 5})
        inv.reserve("TEA", 3)
        self.assertEqual(inv.available("TEA"), 2)
        inv.release("TEA", 3)
        self.assertEqual(inv.available("TEA"), 5)

    def test_out_of_stock(self):
        inv = Inventory({"TEA": 1})
        with self.assertRaises(OutOfStock):
            inv.reserve("TEA", 2)

    def test_commit(self):
        inv = Inventory({"TEA": 5})
        inv.reserve("TEA", 2)
        inv.commit("TEA", 2)
        self.assertEqual(inv.available("TEA"), 3)


if __name__ == "__main__":
    unittest.main()
