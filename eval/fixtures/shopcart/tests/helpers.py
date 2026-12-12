from shopcart.catalog import Catalog, Product


def sample_catalog() -> Catalog:
    return Catalog([
        Product("TEA", "Assam tea 500g", 45_000, "grocery"),
        Product("MUG", "Steel mug", 25_000, "kitchen"),
        Product("BOOK", "Notebook", 10_000, "stationery", taxable=False),
        Product("KETTLE", "Electric kettle", 150_000, "kitchen"),
    ])
