#!/usr/bin/env python
"""Seed the cafe database (idempotent: truncates every table first).

    python sql/seed.py            # demo data + bulk data (100 dishes / 200 ingredients / 1000 batches / 10000 orders)
    python sql/seed.py --small    # demo data only (38 dishes, ~60 ingredients, 30 days of orders)

Fixed RNG seed (42) -> identical data on every run (dates are relative to "today").
DATABASE_URL env selects the database (default postgresql://localhost/cafe).
"""
from __future__ import annotations

import argparse
import os
import random
import re
import secrets
import sys
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import auth  # noqa: E402
import seed_staff  # noqa: E402  (same folder)
from app.services import orders as osvc  # noqa: E402
from app.services import finance as fsvc  # noqa: E402
from app.services import purchasing as psvc  # noqa: E402
import seed_i18n  # noqa: E402  (sql/ is on sys.path when run as a script)

TZ = ZoneInfo("Asia/Tashkent")
SEED = 42

# =====================================================================================================
#  DEMO DATA  (hand-written, realistic)
# =====================================================================================================
CAFE = dict(
    name="Chinor Cafe", address="Shota Rustaveli ko'chasi 12, Tashkent", phone="+998 71 200 12 34",
    delivery_fee=12000, min_delivery_order=50000, online_ordering_enabled=True,
)
HOURS = {d: {"open": "08:00", "close": "22:00", "closed": False} for d in ("mon", "tue", "wed", "thu", "sun")}
HOURS.update({"fri": {"open": "08:00", "close": "23:00", "closed": False}, "sat": {"open": "09:00", "close": "23:00", "closed": False}})

CATEGORIES = ["Uzbek Cuisine", "Breakfast", "Mains", "Soups", "Salads", "Desserts", "Coffee", "Tea", "Drinks"]
STATIONS = {"Uzbek Cuisine": "hot", "Breakfast": "hot", "Mains": "hot", "Soups": "hot", "Salads": "cold", "Desserts": "cold",
            "Coffee": "bar", "Tea": "bar", "Drinks": "bar"}
PREP_BY_CAT = {"Uzbek Cuisine": 20, "Breakfast": 12, "Mains": 20, "Soups": 12, "Salads": 8, "Desserts": 5, "Coffee": 4, "Tea": 4, "Drinks": 2}
PREP_OVERRIDE = {"Samarkand Plov": 25, "Tandir Go'sht": 15, "Dimlama": 15, "Tandir Non": 2, "Lamb Samsa": 5, "Lamb Shashlik": 20, "Lula Kebab": 18, "Beef Steak": 22, "Margherita Pizza": 18, "Beef Lagman": 22, "Lamb Shurpa": 25, "Mushroom Risotto": 25,
                 "Still Water 0.5 L": 1, "Coca-Cola 0.33 L": 1, "Espresso": 3, "Tiramisu": 3, "New York Cheesecake": 3}
SPICY = {"Shakshuka", "Beef Lagman", "Achichuk"}
CAT_ICON = {"Uzbek Cuisine": "plov"}      # menu chip icon; others follow from the name
# the order history leans on these (relative weight; every other dish gets 0.1-1): an Uzbek cafe sells plov and shashlik first
BEST_SELLERS = {"Samarkand Plov": 12, "Lamb Shashlik": 10, "Beef Lagman": 8, "Lamb Samsa": 7, "Lula Kebab": 6,
                "Beef Manti": 9, "Qozon Kabob": 5, "Beef Steak": 5, "Achichuk": 5, "Green Tea Pot": 5, "Dimlama": 4, "Tandir Go'sht": 4,
                "Mastava": 4, "Lamb Shurpa": 4, "Chuchvara": 3.5, "Naryn": 3, "Black Tea with Lemon": 3.5, "Chicken Kebab Plate": 3}

SUPPLIERS = [
    ("Chorsu Fresh Produce", "+998 90 123 45 01", "orders@chorsu-fresh.example", "Vegetables and fruit. Delivers before 7:00."),
    ("Tashkent Dairy Co.", "+998 71 255 10 20", "sales@tashdairy.example", "Milk, cheese, eggs. Cold chain, min. order 200 000 so'm."),
    ("Samarkand Meat Traders", "+998 93 555 77 01", "info@samarkandmeat.example", "Halal beef, lamb and poultry. Order by 16:00 for next day."),
    ("Bukhara Dry Goods", "+998 91 330 40 50", "bukhara.dry@example.com", "Flour, grains, sugar, spices, canned goods."),
    ("Silk Road Beverages", "+998 97 700 12 12", "b2b@silkroad-bev.example", "Coffee, tea, syrups, soft drinks and water."),
]
# cost in UZS per kg / litre / piece (purchase unit); anything else gets a default by unit
COST_PU = {
    "Beef mince": 95000, "Beef cubes": 110000, "Lamb": 130000, "Chicken breast": 38000, "Mushrooms": 32000, "Coffee beans": 160000,
    "Green tea": 90000, "Black tea": 70000, "Matcha powder": 600000, "Cocoa powder": 85000, "Dark chocolate": 120000, "Honey": 80000,
    "Walnuts": 95000, "Parmesan": 140000, "Mozzarella": 70000, "Feta": 75000, "Cheddar": 80000, "Cream cheese": 65000,
    "Mascarpone": 85000, "Butter": 90000, "Cream": 45000, "Milk": 11000, "Cottage cheese": 28000, "Sour cream": 30000,
    "Flour": 8000, "Sugar": 12000, "Rice": 16000, "Pasta": 18000, "Lagman noodles": 15000, "Rolled oats": 14000, "Lentils": 16000,
    "Sunflower oil": 16000, "Olive oil": 90000, "Tomatoes": 12000, "Cucumbers": 9000, "Potatoes": 6000, "Onions": 4500,
    "Carrots": 5000, "Lettuce": 25000, "Avocado": 12000, "Lemons": 2500, "Oranges": 2500, "Eggs": 1200, "Burger buns": 2500,
    "Sourdough bread": 4000, "Cola 0.33 L": 4500, "Still water 0.5 L": 2000, "Strawberries": 45000, "Vanilla syrup": 60000,
    "Caramel syrup": 60000, "Ladyfingers": 70000, "Salt": 3000, "Black pepper": 120000,
}
PURCHASE_OVERRIDE = {"Eggs": ("tray", 30), "Cola 0.33 L": ("case", 24), "Still water 0.5 L": ("case", 24),
                     "Burger buns": ("pack", 12), "Sourdough bread": ("pack", 10), "Avocado": ("box", 10),
                     "Lemons": ("box", 20), "Oranges": ("box", 20)}
MEAT_RE = re.compile(r"chicken|beef|lamb|veal|pork|duck|turkey|\bham\b|bacon|salami|sausage|kazy|liver|shrimp|salmon|trout|tuna|sea bass|ribs|gelatin", re.I)
DAIRY_RE = re.compile(r"milk|cream|butter|cheese|mozzarella|parmesan|feta|cheddar|mascarpone|brie|gouda|ricotta|halloumi|kefir|ayran|suzma|ice cream", re.I)
PLANT_MILK_RE = re.compile(r"(oat|almond|soy|coconut) milk|coconut", re.I)
ALLERGEN_RES = {
    "gluten": re.compile(r"flour|pasta|noodles|oats|bread|buns|ladyfingers|pastry|tortillas|baguette|pita|croissant|semolina|bulgur|couscous|wrappers|soy sauce", re.I),
    "nuts": re.compile(r"walnut|almond|pistachio|hazelnut|peanut", re.I),
    "egg": re.compile(r"^eggs$|egg yolks|ladyfingers|mayonnaise", re.I),
    "soy": re.compile(r"soy|tofu", re.I),
    "fish": re.compile(r"tuna|salmon|trout|sea bass", re.I),
    "shellfish": re.compile(r"shrimp", re.I),
    "sesame": re.compile(r"sesame|tahini|hummus", re.I),
}

# name, unit, low_level, shelf_days (typical), typical total stock
INGREDIENTS = [
    ("Flour", "g", 3000, 240, 25000), ("Sugar", "g", 2000, 365, 20000), ("Salt", "g", 500, 720, 5000),
    ("Black pepper", "g", 100, 720, 800), ("Rice", "g", 3000, 365, 30000), ("Pasta", "g", 2000, 365, 15000),
    ("Lagman noodles", "g", 1500, 10, 10000), ("Rolled oats", "g", 1000, 180, 8000),
    ("Lentils", "g", 1000, 365, 8000), ("Coffee beans", "g", 1500, 120, 12000),
    ("Green tea", "g", 200, 365, 1500), ("Black tea", "g", 200, 365, 2000), ("Matcha powder", "g", 100, 180, 500),
    ("Cocoa powder", "g", 300, 365, 2000), ("Dark chocolate", "g", 800, 270, 4000), ("Honey", "g", 800, 540, 6000),
    ("Walnuts", "g", 400, 180, 3000), ("Vanilla syrup", "ml", 500, 300, 3000), ("Caramel syrup", "ml", 500, 300, 3000),
    ("Sunflower oil", "ml", 2000, 365, 15000), ("Olive oil", "ml", 500, 365, 4000), ("Tomato paste", "g", 300, 365, 2000),
    ("Eggs", "piece", 30, 21, 400), ("Milk", "ml", 5000, 7, 40000), ("Cream", "ml", 1500, 10, 8000),
    ("Butter", "g", 800, 60, 6000), ("Cottage cheese", "g", 1000, 7, 6000), ("Sour cream", "g", 800, 10, 5000),
    ("Mozzarella", "g", 1000, 14, 6000), ("Parmesan", "g", 300, 90, 2000), ("Feta", "g", 500, 14, 3000),
    ("Cheddar", "g", 600, 30, 3000), ("Cream cheese", "g", 600, 21, 3000), ("Mascarpone", "g", 500, 14, 2500),
    ("Ladyfingers", "g", 400, 90, 2000), ("Chicken breast", "g", 4000, 4, 30000), ("Beef mince", "g", 3000, 3, 30000),
    ("Beef cubes", "g", 3000, 4, 30000), ("Lamb", "g", 6000, 4, 40000), ("Mushrooms", "g", 1000, 5, 6000),
    ("Lettuce", "g", 800, 4, 4000), ("Tomatoes", "g", 3000, 6, 20000), ("Cucumbers", "g", 2000, 7, 12000),
    ("Bell peppers", "g", 1000, 8, 5000), ("Onions", "g", 3000, 30, 25000), ("Red onions", "g", 500, 30, 3000),
    ("Carrots", "g", 3000, 30, 20000), ("Potatoes", "g", 4000, 60, 30000), ("Garlic", "g", 200, 60, 1500),
    ("Beetroot", "g", 1500, 30, 6000), ("Cabbage", "g", 1500, 20, 8000), ("Avocado", "piece", 10, 5, 40),
    ("Lemons", "piece", 15, 14, 80), ("Oranges", "piece", 30, 10, 200), ("Mint", "g", 100, 5, 500),
    ("Dill", "g", 100, 5, 500), ("Strawberries", "g", 500, 3, 2500), ("Burger buns", "piece", 40, 3, 200),
    ("Sourdough bread", "piece", 40, 3, 200), ("Cola 0.33 L", "piece", 24, 365, 150),
    ("Still water 0.5 L", "piece", 24, 365, 200),
]

# name, category, price (UZS), description, recipe [(ingredient, qty per portion)]
DISHES = [
    ("Scrambled Eggs on Toast", "Breakfast", 38000, "Soft scrambled eggs with butter on toasted sourdough.",
     [("Eggs", 3), ("Butter", 15), ("Sourdough bread", 2), ("Milk", 30), ("Salt", 1)]),
    ("Avocado Toast", "Breakfast", 52000, "Smashed avocado, a poached egg, lemon and olive oil on sourdough.",
     [("Avocado", 1), ("Sourdough bread", 2), ("Eggs", 1), ("Lemons", 0.25), ("Olive oil", 10)]),
    ("Syrniki", "Breakfast", 42000, "Fried cottage cheese pancakes with sour cream and honey.",
     [("Cottage cheese", 200), ("Eggs", 1), ("Flour", 40), ("Sugar", 20), ("Sour cream", 40), ("Sunflower oil", 20)]),
    ("Shakshuka", "Breakfast", 46000, "Two eggs baked in spiced tomato and pepper sauce with feta.",
     [("Eggs", 2), ("Tomatoes", 250), ("Bell peppers", 80), ("Onions", 60), ("Feta", 30), ("Olive oil", 15), ("Garlic", 5)]),
    ("Fluffy Pancakes", "Breakfast", 40000, "Stack of three pancakes with honey butter.",
     [("Flour", 120), ("Milk", 150), ("Eggs", 1), ("Sugar", 20), ("Butter", 20), ("Honey", 25)]),
    ("Classic Beef Burger", "Mains", 62000, "180 g beef patty, cheddar, tomato, lettuce, red onion, with fries.",
     [("Burger buns", 1), ("Beef mince", 180), ("Cheddar", 30), ("Tomatoes", 40), ("Lettuce", 20), ("Red onions", 15),
      ("Potatoes", 200), ("Sunflower oil", 30)]),
    ("Crispy Chicken Burger", "Mains", 58000, "Breaded chicken breast, lettuce and house sauce, with fries.",
     [("Burger buns", 1), ("Chicken breast", 160), ("Flour", 30), ("Eggs", 0.5), ("Lettuce", 20), ("Potatoes", 200),
      ("Sunflower oil", 60)]),
    ("Chicken Alfredo Pasta", "Mains", 68000, "Penne in parmesan cream sauce with grilled chicken.",
     [("Pasta", 120), ("Chicken breast", 120), ("Cream", 120), ("Parmesan", 25), ("Butter", 15), ("Garlic", 4)]),
    ("Beef Lagman", "Uzbek Cuisine", 59000, "Hand-pulled noodles with beef, peppers and vegetables in a rich tomato broth.",
     [("Lagman noodles", 180), ("Beef cubes", 120), ("Carrots", 50), ("Bell peppers", 50), ("Onions", 50),
      ("Tomato paste", 20), ("Garlic", 5), ("Sunflower oil", 20)]),
    ("Samarkand Plov", "Uzbek Cuisine", 55000, "Slow-cooked rice with beef, yellow carrots and garlic.",
     [("Rice", 220), ("Beef cubes", 120), ("Carrots", 150), ("Onions", 60), ("Sunflower oil", 50), ("Garlic", 8)]),
    ("Lamb Shashlik", "Uzbek Cuisine", 78000, "Charcoal-grilled lamb skewers with raw onion and fresh herbs.",
     [("Lamb", 250), ("Onions", 60), ("Dill", 5), ("Black pepper", 2), ("Salt", 3), ("Sunflower oil", 10)]),
    ("Lula Kebab", "Uzbek Cuisine", 62000, "Minced beef and onion kebab off the grill, with tomato and herbs.",
     [("Beef mince", 220), ("Onions", 60), ("Tomatoes", 60), ("Dill", 5), ("Black pepper", 2), ("Salt", 3)]),
    ("Tandir Non", "Uzbek Cuisine", 8000, "Round Uzbek flatbread, fresh from the tandoor.",
     [("Flour", 250), ("Milk", 80), ("Butter", 10), ("Salt", 3)]),
    ("Lamb Samsa", "Uzbek Cuisine", 18000, "Flaky tandoor-baked pastry filled with lamb and onion.",
     [("Flour", 90), ("Lamb", 80), ("Onions", 50), ("Butter", 15), ("Black pepper", 1), ("Salt", 1)]),
    ("Beef Manti", "Uzbek Cuisine", 52000, "Large steamed dumplings with beef and onion, served with sour cream.",
     [("Flour", 130), ("Beef mince", 160), ("Onions", 80), ("Butter", 10), ("Sour cream", 30), ("Black pepper", 1), ("Salt", 2)]),
    ("Dimlama", "Uzbek Cuisine", 68000, "Lamb slow-steamed in its own juices with potato, carrot, cabbage, peppers and tomato.",
     [("Lamb", 180), ("Potatoes", 150), ("Carrots", 80), ("Cabbage", 100), ("Bell peppers", 50), ("Tomatoes", 80), ("Onions", 60),
      ("Garlic", 5), ("Salt", 3)]),
    ("Qozon Kabob", "Uzbek Cuisine", 74000, "Lamb and potatoes fried in the kazan with onion and herbs.",
     [("Lamb", 200), ("Potatoes", 220), ("Onions", 60), ("Sunflower oil", 40), ("Dill", 5), ("Black pepper", 2), ("Salt", 3)]),
    ("Tandir Go'sht", "Uzbek Cuisine", 89000, "Lamb slow-roasted in the tandoor until it falls off the bone, with onion.",
     [("Lamb", 300), ("Onions", 50), ("Black pepper", 2), ("Salt", 4)]),
    ("Naryn", "Uzbek Cuisine", 58000, "Hand-cut thin noodles with sliced boiled beef and onion, with a cup of broth.",
     [("Flour", 120), ("Eggs", 1), ("Beef cubes", 150), ("Onions", 40), ("Black pepper", 1), ("Salt", 2)]),
    ("Chuchvara", "Soups", 45000, "Small beef dumplings in clear broth with dill and sour cream.",
     [("Flour", 100), ("Eggs", 1), ("Beef mince", 120), ("Onions", 40), ("Dill", 5), ("Sour cream", 30), ("Salt", 2)]),
    ("Mastava", "Soups", 38000, "Rice soup with beef, carrot and tomato, finished with sour cream and herbs.",
     [("Rice", 50), ("Beef cubes", 80), ("Carrots", 40), ("Potatoes", 60), ("Tomatoes", 50), ("Onions", 30), ("Sour cream", 20), ("Dill", 3)]),
    ("Chak-chak", "Desserts", 30000, "Fried dough pieces glazed in honey, with walnuts.",
     [("Flour", 80), ("Eggs", 1), ("Honey", 50), ("Walnuts", 15), ("Sunflower oil", 30), ("Sugar", 10)]),
    ("Halva", "Desserts", 22000, "Homemade flour halva with butter, sugar and walnuts.",
     [("Flour", 60), ("Butter", 40), ("Sugar", 40), ("Walnuts", 20), ("Milk", 50)]),
    ("Ayran", "Drinks", 12000, "Chilled salted yogurt drink with mint.",
     [("Milk", 200), ("Sour cream", 50), ("Mint", 2), ("Salt", 1)]),
    ("Kompot", "Drinks", 14000, "Homemade strawberry compote, served chilled.",
     [("Strawberries", 80), ("Sugar", 25)]),
    ("Beef Steak", "Mains", 125000, "Grilled beef steak with fries and garlic butter.",
     [("Beef cubes", 300), ("Potatoes", 200), ("Butter", 20), ("Garlic", 5), ("Black pepper", 2), ("Salt", 3), ("Sunflower oil", 30)]),
    ("Grilled Chicken with Rice", "Mains", 64000, "Marinated chicken breast, steamed rice and roasted peppers.",
     [("Chicken breast", 220), ("Rice", 150), ("Bell peppers", 60), ("Olive oil", 15), ("Lemons", 0.25)]),
    ("Margherita Pizza", "Mains", 72000, "Wood-style crust, tomato sauce and fresh mozzarella.",
     [("Flour", 200), ("Mozzarella", 150), ("Tomatoes", 100), ("Olive oil", 15), ("Salt", 2)]),
    ("Mushroom Risotto", "Mains", 66000, "Creamy rice with champignons, parmesan and butter.",
     [("Rice", 120), ("Mushrooms", 150), ("Parmesan", 25), ("Butter", 20), ("Onions", 40), ("Cream", 40)]),
    ("Lentil Soup", "Soups", 36000, "Red lentils with carrot and potato, finished with olive oil.",
     [("Lentils", 80), ("Carrots", 50), ("Onions", 40), ("Potatoes", 60), ("Olive oil", 10)]),
    ("Borscht", "Soups", 40000, "Beetroot and beef soup with cabbage, served with sour cream and dill.",
     [("Beetroot", 100), ("Cabbage", 80), ("Potatoes", 80), ("Carrots", 40), ("Beef cubes", 70), ("Sour cream", 30), ("Dill", 3)]),
    ("Mushroom Cream Soup", "Soups", 42000, "Velvety champignon soup with a swirl of cream.",
     [("Mushrooms", 150), ("Cream", 100), ("Onions", 40), ("Butter", 15), ("Potatoes", 60)]),
    ("Lamb Shurpa", "Soups", 52000, "Hearty lamb broth with large-cut potato, carrot and tomato.",
     [("Lamb", 250), ("Potatoes", 120), ("Carrots", 60), ("Onions", 50), ("Tomatoes", 60), ("Bell peppers", 40)]),
    ("Chicken Caesar", "Salads", 54000, "Romaine, grilled chicken, parmesan and sourdough croutons.",
     [("Lettuce", 100), ("Chicken breast", 110), ("Parmesan", 20), ("Sourdough bread", 1), ("Olive oil", 20), ("Eggs", 0.5)]),
    ("Greek Salad", "Salads", 46000, "Tomato, cucumber, pepper, red onion and a thick slab of feta.",
     [("Tomatoes", 120), ("Cucumbers", 100), ("Bell peppers", 50), ("Red onions", 20), ("Feta", 60), ("Olive oil", 20)]),
    ("Achichuk", "Salads", 28000, "Thinly sliced tomato and onion, the classic Uzbek side salad.",
     [("Tomatoes", 200), ("Red onions", 40), ("Salt", 2), ("Black pepper", 1)]),
    ("New York Cheesecake", "Desserts", 38000, "Baked cream cheese cake with strawberry sauce.",
     [("Cream cheese", 100), ("Sugar", 30), ("Eggs", 0.5), ("Butter", 20), ("Cream", 30), ("Strawberries", 30)]),
    ("Medovik Honey Cake", "Desserts", 34000, "Layers of honey sponge and sour cream.",
     [("Flour", 60), ("Honey", 40), ("Sour cream", 80), ("Sugar", 25), ("Butter", 20), ("Eggs", 0.5)]),
    ("Chocolate Brownie", "Desserts", 32000, "Dense dark chocolate brownie with walnuts.",
     [("Dark chocolate", 60), ("Butter", 40), ("Sugar", 40), ("Flour", 30), ("Eggs", 1), ("Walnuts", 10)]),
    ("Tiramisu", "Desserts", 40000, "Mascarpone cream, espresso-soaked ladyfingers, cocoa.",
     [("Mascarpone", 100), ("Ladyfingers", 40), ("Eggs", 1), ("Sugar", 20), ("Coffee beans", 10), ("Cocoa powder", 3)]),
    ("Espresso", "Coffee", 18000, "Single shot, 18 g.", [("Coffee beans", 18)]),
    ("Americano", "Coffee", 22000, "Espresso with hot water.", [("Coffee beans", 18)]),
    ("Cappuccino", "Coffee", 28000, "Espresso with steamed milk and thick foam.", [("Coffee beans", 18), ("Milk", 120)]),
    ("Latte", "Coffee", 30000, "Espresso with a lot of steamed milk.", [("Coffee beans", 18), ("Milk", 220)]),
    ("Flat White", "Coffee", 30000, "Double espresso with velvety milk.", [("Coffee beans", 36), ("Milk", 120)]),
    ("Iced Caramel Latte", "Coffee", 32000, "Cold milk, espresso, caramel syrup over ice.",
     [("Coffee beans", 18), ("Milk", 200), ("Caramel syrup", 20)]),
    ("Green Tea Pot", "Tea", 16000, "Loose-leaf green tea for one.", [("Green tea", 4)]),
    ("Black Tea with Lemon", "Tea", 16000, "Strong black tea with a slice of lemon.",
     [("Black tea", 4), ("Lemons", 0.25), ("Sugar", 10)]),
    ("Matcha Latte", "Tea", 34000, "Ceremonial matcha whisked with steamed milk.", [("Matcha powder", 4), ("Milk", 220)]),
    ("Fresh Orange Juice", "Drinks", 30000, "Squeezed to order, no sugar added.", [("Oranges", 3)]),
    ("Mint Lemonade", "Drinks", 26000, "Lemon, mint and sugar over ice.", [("Lemons", 1.5), ("Mint", 5), ("Sugar", 30)]),
    ("Still Water 0.5 L", "Drinks", 8000, "Bottled still water.", [("Still water 0.5 L", 1)]),
    ("Coca-Cola 0.33 L", "Drinks", 12000, "Bottle.", [("Cola 0.33 L", 1)]),
]

# Hand-tuned batches for the demo situations: ingredient -> [(qty, expires_in_days (neg = expired), received_days_ago)]
BATCH_OVERRIDES = {
    "Milk": [(3000, -2, 9), (6000, 1, 6), (28000, 6, 1)],                 # one expired, one expiring tomorrow
    "Lettuce": [(600, -1, 6), (3000, 4, 1)],
    "Strawberries": [(1000, -1, 4), (1200, 2, 2)],
    "Matcha powder": [(300, -3, 60)],                                     # all expired -> Matcha Latte sold out
    "Chicken breast": [(6000, 2, 3), (24000, 4, 1)],                      # first lot expires in 2 days
    "Lamb": [(8000, 2, 3), (32000, 4, 1)],                                # Uzbek mains run on lamb; first lot expires in 2 days
    "Avocado": [(6, 2, 3)],                                               # low stock (level 10)
    "Feta": [(150, 5, 4)],                                                # low stock
    "Mushrooms": [(1500, 3, 2), (4500, 5, 1)],
    "Cream cheese": [(800, 3, 15), (2200, 12, 3)],
    "Cottage cheese": [(1500, 2, 4), (4500, 6, 1)],
    "Burger buns": [(60, 2, 1), (140, 3, 1)],
    "Mint": [(150, 1, 3), (350, 4, 1)],
}

FIRST = ["Aziz", "Dilnoza", "Jasur", "Madina", "Sardor", "Nilufar", "Bobur", "Zarina", "Timur", "Malika", "Otabek",
         "Kamola", "Rustam", "Sevara", "Shohruh", "Gulnora", "Davron", "Laylo", "Jamshid", "Aziza", "Akmal", "Feruza"]
LAST = ["Karimov", "Yusupova", "Rakhimov", "Tursunova", "Abdullaev", "Nazarova", "Ismoilov", "Saidova", "Usmanov", "Qodirova"]
STREETS = ["Amir Temur ko'chasi", "Mustaqillik ko'chasi", "Navoiy ko'chasi", "Bunyodkor shoh ko'chasi", "Shota Rustaveli ko'chasi",
           "Yunusobod 4-kvartal", "Chilonzor 9-kvartal", "Mirzo Ulugbek ko'chasi", "Furqat ko'chasi"]
NOTES = ["", "", "", "", "", "No onions please", "Extra napkins", "Less sugar", "Allergic to nuts", "Hot, please", "Ring the bell twice"]

# ---- bulk generation vocabulary -------------------------------------------------------------------
EXTRA_ING = (
    "Basil,Parsley,Cilantro,Thyme,Rosemary,Oregano,Cumin,Coriander seeds,Paprika,Turmeric,Cinnamon,Cardamom,Chili flakes,Ginger,"
    "Nutmeg,Bay leaves,Zucchini,Eggplant,Pumpkin,Broccoli,Cauliflower,Sweet corn,Green peas,Green beans,Celery,Radish,Arugula,"
    "Kale,Leek,Spring onions,Sweet potato,Turnips,Apples,Pears,Grapes,Pomegranate,Blueberries,Raspberries,Peaches,Apricots,"
    "Dried apricots,Prunes,Raisins,Almonds,Pistachios,Hazelnuts,Sesame seeds,Sunflower seeds,Pumpkin seeds,Chia seeds,"
    "Peanut butter,Strawberry jam,Condensed milk,Whipped cream,Vanilla ice cream,Kefir,Ayran,Suzma,Gouda,Ricotta,Brie,Halloumi,"
    "Salami,Ham,Bacon,Sausages,Canned tuna,Shrimp,Sea bass,Salmon fillet,Trout,Turkey breast,Chicken thighs,Chicken wings,"
    "Beef ribeye,Veal,Chicken liver,Lamb ribs,Pita bread|p,Tortillas|p,Baguette|p,Croissants|p,Puff pastry,Fresh yeast,"
    "Baking powder,Cornstarch,Semolina,Buckwheat,Bulgur,Couscous,Quinoa,Chickpeas,Kidney beans,Mung beans,Rice noodles,"
    "Soy sauce|ml,Rice vinegar|ml,Balsamic vinegar|ml,Dijon mustard,Ketchup,Mayonnaise,Tahini,Hummus,Basil pesto,Pickled cucumbers,"
    "Olives,Capers,Sun-dried tomatoes,Maple syrup|ml,Hazelnut syrup|ml,Coconut milk|ml,Oat milk|ml,Almond milk|ml,Soy milk|ml,"
    "Decaf coffee beans,Earl Grey tea,Jasmine tea,Hibiscus tea,Chamomile,Sparkling water 0.5 L|p,Apple juice|ml,Cherry juice|ml,"
    "Tomato juice|ml,Pineapple|p,Mango|p,Kiwi|p,Limes|p,Grapefruit|p,Coconut flakes,Brown sugar,Powdered sugar,Gelatin,"
    "Pickled ginger,Wasabi,Nori sheets|p,Sushi rice,Dumpling wrappers|p,Tofu,Mixed greens,Cherry tomatoes,Baby spinach,Red cabbage,"
    "Fennel,Asparagus,Artichoke hearts,Jalapenos,Horseradish,Pomegranate molasses|ml,Sumac,Saffron,Barberries,Cumin seeds,"
    "Smoked paprika,White pepper,Vanilla pods|p,Egg yolks|p,Duck breast,Pork ribs,Pork tenderloin,Beef tenderloin,Minced lamb,Kazy sausage"
)
EXTRA_DISHES = {
    "Breakfast": ["Omelette with Cheese", "Croissant with Jam", "Cheese Blintzes", "Eggs Benedict",
                  "French Toast", "Buckwheat Porridge"],
    "Mains": ["Chicken Wrap", "Beef Shawarma", "Spaghetti Carbonara",
              "Lasagna", "Chicken Kebab Plate", "Fish and Chips", "Salmon with Rice", "Dumplings Pelmeni",
              "Beef Stroganoff", "Chicken Cutlet with Mash", "Pesto Penne"],
    "Soups": ["Chicken Noodle Soup", "Pumpkin Soup", "Pea Soup", "Tomato Basil Soup", "Solyanka", "Chickpea Soup"],
    "Salads": ["Olivier Salad", "Caprese Salad", "Beetroot and Feta Salad", "Tuna Nicoise", "Fruit Salad"],
    "Desserts": ["Panna Cotta", "Eclair", "Napoleon Cake", "Carrot Cake", "Apple Pie", "Cinnamon Roll", "Baklava", "Ice Cream Sundae",
                 "Lemon Tart"],
    "Coffee": ["Mocha", "Macchiato", "Cortado", "Affogato", "Hazelnut Latte", "Vanilla Latte", "Double Espresso", "Irish Coffee"],
    "Tea": ["Earl Grey", "Jasmine Tea", "Chamomile Tea", "Hibiscus Tea", "Chai Latte", "Ginger Honey Tea"],
    "Drinks": ["Strawberry Smoothie", "Banana Smoothie", "Iced Tea", "Ginger Lemonade", "Sparkling Water 0.5 L", "Apple Juice",
               "Pomegranate Juice", "Hot Chocolate", "Milkshake Vanilla"],
}
EXTRA_PRICE = {"Uzbek Cuisine": (40, 90), "Breakfast": (28, 55), "Mains": (45, 95), "Soups": (28, 55), "Salads": (30, 60), "Desserts": (24, 48),
               "Coffee": (16, 36), "Tea": (12, 34), "Drinks": (8, 36)}
CAT_QTY = {"Uzbek Cuisine": (40, 250), "Breakfast": (30, 250), "Mains": (40, 250), "Soups": (20, 150), "Salads": (15, 120), "Desserts": (10, 100),
           "Coffee": (10, 200), "Tea": (3, 200), "Drinks": (5, 250)}

# one photo per dish: frontend/public/img/dishes/<dish-slug>.jpg (credits in CREDITS.md there). A dish without its own
# photo gets none (the menu shows the category icon), never another dish's photo.
DISH_PHOTO_DIR = Path(__file__).resolve().parents[2] / "frontend" / "public" / "img" / "dishes"


def dish_slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def image_for(name: str) -> str | None:
    slug = dish_slug(name)
    return f"/img/dishes/{slug}.jpg" if (DISH_PHOTO_DIR / f"{slug}.jpg").is_file() else None


NOW = datetime.now(TZ)
TODAY = NOW.date()


def at(day: date, hour: float) -> datetime:
    h = int(hour)
    return datetime(day.year, day.month, day.day, h, int((hour - h) * 60), tzinfo=TZ)



def cost_per_base_unit(name: str, unit: str, rng: random.Random) -> Decimal:
    """UZS per g / ml / piece (+-8% jitter so batches of one ingredient differ slightly)."""
    pu = COST_PU.get(name)
    if pu is None:
        pu = 1500 if unit == "piece" else (12000 if unit == "ml" else (90000 if MEAT_RE.search(name) else 18000))
        pu = int(pu * rng.uniform(0.6, 1.8))
    factor = PURCHASE_OVERRIDE.get(name, ("kg" if unit == "g" else "l" if unit == "ml" else "pack", 1000 if unit != "piece" else 12))[1]
    return Decimal(str(round(pu / factor * rng.uniform(0.92, 1.08), 4)))


def supplier_for(name: str, shelf: int) -> str:
    if MEAT_RE.search(name) and "gelatin" not in name.lower():
        return SUPPLIERS[2][0]
    if (DAIRY_RE.search(name) and not PLANT_MILK_RE.search(name)) or name.lower().startswith("egg"):
        return SUPPLIERS[1][0]
    if re.search(r"cola|water|juice|coffee|tea\b|matcha|syrup|cocoa|chamomile|kefir", name, re.I):
        return SUPPLIERS[4][0]
    return SUPPLIERS[0][0] if shelf <= 30 else SUPPLIERS[3][0]


def dish_info(cat: str, name: str, ingredient_names: list[str]) -> tuple[list[str], list[str], int]:
    allergens = sorted({a for a, rx in ALLERGEN_RES.items() if any(rx.search(i) for i in ingredient_names)}
                       | ({"dairy"} if any(DAIRY_RE.search(i) and not PLANT_MILK_RE.search(i) for i in ingredient_names) else set()))
    meat = any(MEAT_RE.search(i) for i in ingredient_names)
    dietary = []
    if not meat:
        dietary.append("vegetarian")
        if not ({"dairy", "egg"} & set(allergens)) and not any("honey" in i.lower() for i in ingredient_names):
            dietary.append("vegan")
    if name in SPICY:
        dietary.append("spicy")
    if not any(re.search(r"pork|bacon|\bham\b", i, re.I) for i in ingredient_names):
        dietary.append("halal")
    return allergens, dietary, PREP_OVERRIDE.get(name, PREP_BY_CAT.get(cat, 10))


# hourly demand profile (relative weights for orders created in that clock hour): lunch + evening peaks
HOUR_W = {8: 2, 9: 4, 10: 5, 11: 6, 12: 12, 13: 14, 14: 9, 15: 5, 16: 4, 17: 6, 18: 10, 19: 13, 20: 11, 21: 6}


def sample_hour(rng: random.Random, until: float | None = None) -> float:
    """Clock hour (e.g. 13.4) from the demand profile; if `until` is given only times <= until are possible."""
    hours = [h for h in HOUR_W if until is None or h <= until]
    h = rng.choices(hours, [HOUR_W[x] for x in hours])[0]
    t = h + rng.random()
    return min(t, until) if until is not None else t


def profile_fraction(until: float) -> float:
    """Share of a day's orders created before clock hour `until`."""
    tot = sum(HOUR_W.values())
    got = sum(w * min(max(until - h, 0), 1) for h, w in HOUR_W.items())
    return got / tot


# =====================================================================================================
def seed(conn, small: bool) -> dict:
    rng = random.Random(SEED)
    cur = conn.cursor()
    cur.execute("TRUNCATE cash_counts, budgets, expenses, expense_templates, translations, stock_count_lines, stock_counts, purchase_order_lines, purchase_orders, table_sessions, suppliers, "
                "stock_movements, stock_batches, order_items, orders, recipe_ingredients, ingredients, "
                "menu_items, categories, dining_tables, cafe_settings, users RESTART IDENTITY CASCADE")

    # users -------------------------------------------------------------------------------------
    # demo sign-ins: username + the one shared demo password (seed_staff.PASSWORD); the customer also has an e-mail for the shop
    users = [("Cafe Owner", "owner", None, "manager"),
             ("Kitchen Staff", "cook1", None, "kitchen"),
             ("Demo Customer", "customer", "customer@cafe.local", "customer")]
    demo_hash = auth.hash_password(seed_staff.demo_password(seed_staff.PASSWORD))
    for n, un, e, r in users:
        cur.execute("INSERT INTO users (name, username, email, password_hash, role) VALUES (%s,%s,%s,%s,%s)",
                    (n, un, e, demo_hash, r))
    customer_id = conn.execute("SELECT user_id FROM users WHERE role='customer'").fetchone()["user_id"]
    seed_staff.add_staff(conn)                       # chefs, couriers (active / pending / blocked), a second manager

    # settings, tables, categories ------------------------------------------------------------
    cur.execute("INSERT INTO cafe_settings (id, name, address, phone, opening_hours, delivery_fee, min_delivery_order, "
                "online_ordering_enabled) VALUES (1,%s,%s,%s,%s,%s,%s,%s)",
                (CAFE["name"], CAFE["address"], CAFE["phone"], Jsonb(HOURS), CAFE["delivery_fee"],
                 CAFE["min_delivery_order"], CAFE["online_ordering_enabled"]))
    for n in range(1, 13):
        cur.execute("INSERT INTO dining_tables (table_no, label, qr_token) VALUES (%s,%s,%s)",
                    (n, f"Table {n}", secrets.token_urlsafe(18)))      # unguessable, unlike the seeded random numbers
    cat_id = {}
    for i, c in enumerate(CATEGORIES):
        cat_id[c] = cur.execute("INSERT INTO categories (name, sort_order, station, icon) VALUES (%s,%s,%s,%s) RETURNING category_id",
                                (c, i, STATIONS[c], CAT_ICON.get(c))).fetchone()["category_id"]
    sup_id = {}
    for n, ph, em, notes in SUPPLIERS:
        sup_id[n] = cur.execute("INSERT INTO suppliers (name, phone, email, notes) VALUES (%s,%s,%s,%s) RETURNING supplier_id",
                                (n, ph, em, notes)).fetchone()["supplier_id"]
    cost_of: dict[int, Decimal] = {}

    # ingredients -------------------------------------------------------------------------------
    ing: dict[str, dict] = {}
    for name, unit, low, shelf, stock in INGREDIENTS:
        iid = cur.execute("INSERT INTO ingredients (name, unit, low_level) VALUES (%s,%s,%s) RETURNING ingredient_id",
                          (name, unit, low)).fetchone()["ingredient_id"]
        ing[name] = dict(id=iid, unit=unit, low=low, shelf=shelf, stock=stock)
        cost_of[iid] = cost_per_base_unit(name, unit, rng)

    # dishes + recipes ----------------------------------------------------------------------------
    dish_ids: list[int] = []
    for name, cat, price, desc, recipe in DISHES:
        mid = cur.execute("INSERT INTO menu_items (name, description, price, category_id, image_url) VALUES (%s,%s,%s,%s,%s) RETURNING menu_id",
                          (name, desc, price, cat_id[cat], image_for(name))).fetchone()["menu_id"]
        dish_ids.append(mid)
        for iname, q in recipe:
            cur.execute("INSERT INTO recipe_ingredients (menu_id, ingredient_id, qty) VALUES (%s,%s,%s)", (mid, ing[iname]["id"], q))
    # uz / ru names + descriptions for the hand-written demo data (bulk-generated rows fall back to English)
    seed_i18n.apply(conn, cat_id, ing, {d[0]: dish_ids[n] for n, d in enumerate(DISHES)})

    # batches (demo) ----------------------------------------------------------------------------
    def add_batch(iid: int, qty, expires_in: int, received_ago: int) -> None:
        received_ago = max(received_ago, -expires_in + 1)     # cannot be received after it expired
        recv = NOW - timedelta(days=received_ago, hours=rng.randint(0, 6))
        cost = (cost_of[iid] * Decimal(str(round(rng.uniform(0.93, 1.07), 3)))).quantize(Decimal("0.0001"))
        cur.execute("INSERT INTO stock_batches (ingredient_id, received_qty, received_at, expires_on, unit_cost) VALUES (%s,%s,%s,%s,%s)",
                    (iid, qty, recv, TODAY + timedelta(days=expires_in), cost))

    n_batches = 0
    for name, d in ing.items():
        if name in BATCH_OVERRIDES:
            for qty, exp, ago in BATCH_OVERRIDES[name]:
                add_batch(d["id"], qty, exp, ago); n_batches += 1
            continue
        parts = rng.choice([2, 2, 3])
        weights = [rng.uniform(0.5, 1.5) for _ in range(parts)]
        for w in weights:
            qty = round(d["stock"] * w / sum(weights), -1 if d["unit"] != "piece" else 0) or 1
            if d["shelf"] <= 10:
                exp, ago = rng.randint(2, d["shelf"]), rng.randint(0, 2)
            else:
                exp, ago = rng.randint(min(20, d["shelf"] // 2), d["shelf"]), rng.randint(1, 20)
            add_batch(d["id"], qty, exp, ago); n_batches += 1

    live_menu = [(mid, DISHES[i][2]) for i, mid in enumerate(dish_ids)]

    # bulk catalogue --------------------------------------------------------------------------------
    if not small:
        ing_names = list(ing)
        for tok in EXTRA_ING.split(","):
            if len(ing) >= 200:
                break
            name, _, u = tok.partition("|")
            unit = {"ml": "ml", "p": "piece"}.get(u, "g")
            if name in ing:
                continue
            low = {"g": rng.choice([100, 200, 300, 500]), "ml": rng.choice([300, 500, 1000]), "piece": rng.choice([5, 10, 20])}[unit]
            shelf = rng.choice([4, 7, 14, 30, 90, 180, 365])
            stock = low * rng.randint(4, 12)
            iid = cur.execute("INSERT INTO ingredients (name, unit, low_level) VALUES (%s,%s,%s) RETURNING ingredient_id",
                              (name, unit, low)).fetchone()["ingredient_id"]
            ing[name] = dict(id=iid, unit=unit, low=low, shelf=shelf, stock=stock)
            cost_of[iid] = cost_per_base_unit(name, unit, rng)
        assert len(ing) == 200, f"need 200 ingredients, got {len(ing)}"
        pool_by_unit = {u: [n for n, d in ing.items() if d["unit"] == u] for u in ("g", "ml", "piece")}
        for cat, names in EXTRA_DISHES.items():
            lo, hi = EXTRA_PRICE[cat]
            for dn in names:
                if len(dish_ids) >= 100:
                    break
                price = rng.randint(lo, hi) * 1000
                mid = cur.execute("INSERT INTO menu_items (name, description, price, category_id, image_url) VALUES (%s,%s,%s,%s,%s) RETURNING menu_id",
                                  (dn, f"{dn}, prepared to order.", price, cat_id[cat], image_for(dn))).fetchone()["menu_id"]
                dish_ids.append(mid)
                live_menu.append((mid, price))
                chosen = rng.sample(pool_by_unit["g"], rng.randint(2, 4))
                if rng.random() < 0.4:
                    chosen += rng.sample(pool_by_unit["ml"], 1)
                if rng.random() < 0.25:
                    chosen += rng.sample(pool_by_unit["piece"], 1)
                qlo, qhi = CAT_QTY[cat]
                for iname in chosen:
                    q = rng.randint(1, 3) if ing[iname]["unit"] == "piece" else rng.randrange(qlo, qhi, 5)
                    cur.execute("INSERT INTO recipe_ingredients (menu_id, ingredient_id, qty) VALUES (%s,%s,%s)", (mid, ing[iname]["id"], q))
        assert len(dish_ids) == 100, f"need 100 dishes, got {len(dish_ids)}"
        # batches: every new ingredient gets >= 2; random extras up to 1000 total
        for name, d in ing.items():
            if name in {i[0] for i in INGREDIENTS}:
                continue
            for _ in range(2):
                exp = rng.choice([-3, -1, 1, 2, 3, 5, 10, 20, 60]) if rng.random() < 0.9 else rng.randint(100, 300)
                add_batch(d["id"], d["stock"] // 2 or 1, exp, rng.randint(1, 30)); n_batches += 1
        demo_names = {i[0] for i in INGREDIENTS}
        allnames = [n for n in ing if n not in demo_names]   # keep the hand-tuned demo stock levels intact
        while n_batches < 1000:
            d = ing[rng.choice(allnames)]
            exp = rng.choice([-4, -2, -1, 0, 1, 2, 3, 4, 7, 14, 30, 90, 200])
            add_batch(d["id"], max(1, d["stock"] // rng.randint(3, 8)), exp, rng.randint(1, 45)); n_batches += 1
    # purchase units, default suppliers, dish allergens / dietary / prep time --------------------------------
    for name, d in ing.items():
        pu, factor = PURCHASE_OVERRIDE.get(name, ("kg" if d["unit"] == "g" else "l" if d["unit"] == "ml" else "pack",
                                                   1000 if d["unit"] != "piece" else 12))
        cur.execute("UPDATE ingredients SET purchase_unit=%s, purchase_unit_factor=%s, default_supplier_id=%s WHERE ingredient_id=%s",
                    (pu, factor, sup_id[supplier_for(name, d["shelf"])], d["id"]))
    recipes: dict[int, list[str]] = {}
    for r in conn.execute("SELECT ri.menu_id, i.name FROM recipe_ingredients ri JOIN ingredients i USING (ingredient_id)").fetchall():
        recipes.setdefault(r["menu_id"], []).append(r["name"])
    for r in conn.execute("SELECT m.menu_id, m.name, c.name AS cat FROM menu_items m JOIN categories c USING (category_id)").fetchall():
        al, di, prep = dish_info(r["cat"], r["name"], recipes.get(r["menu_id"], []))
        cur.execute("UPDATE menu_items SET prep_minutes=%s WHERE menu_id=%s", (prep, r["menu_id"]))
        cur.execute("DELETE FROM menu_allergens WHERE menu_id=%s", (r["menu_id"],))
        cur.execute("DELETE FROM menu_dietary WHERE menu_id=%s", (r["menu_id"],))
        for a in dict.fromkeys(al):
            cur.execute("INSERT INTO menu_allergens (menu_id, allergen) VALUES (%s, %s)", (r["menu_id"], a))
        for d in dict.fromkeys(di):
            cur.execute("INSERT INTO menu_dietary (menu_id, tag) VALUES (%s, %s)", (r["menu_id"], d))
    conn.commit()

    # historical orders ---------------------------------------------------------------------------
    if small:
        n_orders, days = 0, 30
    else:
        n_orders, days = 10000, 365
    next_id = gen_history(conn, rng, live_menu, customer_id, days, n_orders if n_orders else None)
    cur.execute("SELECT setval(pg_get_serial_sequence('orders','order_id'), %s)", (next_id,))
    conn.commit()

    seed_purchasing(conn, sup_id)
    conn.commit()
    seed_finance(conn, rng, days)
    conn.commit()
    live = seed_live_orders(conn, rng)
    conn.commit()
    seed_staff.assign_couriers(conn)                 # past deliveries get a courier
    conn.commit()
    counts = {t: conn.execute(f"SELECT COUNT(*) AS n FROM {t}").fetchone()["n"]
              for t in ("menu_items", "ingredients", "stock_batches", "orders", "order_items", "stock_movements", "dining_tables")}
    counts["live_orders"] = live
    for t in ("suppliers", "purchase_orders", "stock_counts", "table_sessions", "expenses", "cash_counts"):
        counts[t] = conn.execute(f"SELECT COUNT(*) AS n FROM {t}").fetchone()["n"]
    return counts


# -----------------------------------------------------------------------------------------------------
def gen_history(conn, rng: random.Random, menu: list[tuple[int, int]], customer_id: int, days: int, total: int | None) -> int:
    """Served/paid (and a few cancelled) orders over the last `days` days. Returns the last order_id used."""
    prices = dict(menu)
    ids = [m for m, _ in menu]
    weights = [1.0 / (1 + i % 17) ** 0.8 for i in range(len(ids))]
    rng.shuffle(weights)
    names = {r["menu_id"]: r["name"] for r in conn.execute("SELECT menu_id, name FROM menu_items").fetchall()}
    weights = [BEST_SELLERS.get(names.get(m, ""), w) for m, w in zip(ids, weights)]
    table_nos = list(range(1, 13))
    day_list = [TODAY - timedelta(days=d) for d in range(days, 0, -1)]
    if total is None:      # demo: 18-35 orders/day, busier on weekends
        per_day = [rng.randint(18, 35) + (8 if d.weekday() >= 4 else 0) for d in day_list]
    else:
        wts = [1.4 if d.weekday() >= 4 else 1.0 for d in day_list]
        s = sum(wts)
        per_day = [round(total * w / s) for w in wts]
        rem = total - sum(per_day)           # spread the rounding remainder over many days (no spike on the last day)
        for k in range(abs(rem)):
            per_day[(k * 7) % len(per_day)] += 1 if rem > 0 else -1
    # today: orders created from opening up to (now - 35 min) so that they are already served and paid. Volume = a normal
    # day's average x the share of the demand profile elapsed, i.e. comparable to the same time on previous days.
    cutoff = NOW.hour + NOW.minute / 60 - 35 / 60
    avg_day = sum(per_day[-14:]) / max(1, len(per_day[-14:]))
    if NOW.weekday() >= 4:
        avg_day *= 1.15
    day_list.append(TODAY)
    per_day.append(round(avg_day * profile_fraction(cutoff)) if cutoff >= 8 else 0)

    oc = conn.cursor()
    order_rows, item_rows = [], []
    oid = 0
    for d, n in zip(day_list, per_day):
        for _ in range(n):
            oid += 1
            hour = sample_hour(rng, cutoff if d == TODAY else None)
            created = at(d, hour)
            channel = rng.choices(["dine_in", "pickup", "delivery"], [66, 18, 16])[0]
            lines: dict[int, int] = {}
            for _ in range(rng.choices([1, 2, 3, 4], [30, 40, 20, 10])[0]):
                lines[rng.choices(ids, weights)[0]] = rng.choices([1, 2, 3], [70, 25, 5])[0]
            subtotal = sum(prices[m] * q for m, q in lines.items())
            while channel == "delivery" and subtotal < CAFE["min_delivery_order"]:
                m = rng.choices(ids, weights)[0]
                lines[m] = lines.get(m, 0) + 1
                subtotal = sum(prices[mm] * q for mm, q in lines.items())
            fee = CAFE["delivery_fee"] if channel == "delivery" else 0
            name = phone = addr = pickup = table = None
            user_id = None
            if channel == "dine_in":
                table = rng.choice(table_nos)
            else:
                name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
                phone = "+998 %d %03d %02d %02d" % (rng.choice([90, 91, 93, 94, 97, 98, 99, 33, 88]), rng.randint(0, 999), rng.randint(0, 99), rng.randint(0, 99))
                if rng.random() < 0.08:
                    user_id, name, phone = customer_id, "Demo Customer", "+998 90 111 22 33"
                if channel == "delivery":
                    addr = f"{rng.choice(STREETS)} {rng.randint(1, 120)}, kv. {rng.randint(1, 90)}"
                if rng.random() < 0.35:
                    pickup = created + timedelta(minutes=rng.choice([30, 45, 60, 90]))
            cancelled = rng.random() < 0.05
            accepted = created + timedelta(minutes=rng.randint(1, 4))
            ready = accepted + timedelta(minutes=rng.randint(8, 25))
            served = ready + timedelta(minutes=rng.randint(2, 6) if channel != "delivery" else rng.randint(15, 35))
            if cancelled:
                status, paid, pm, paid_at, acc, rdy, srv = "cancelled", False, None, None, None, None, None
            else:
                status, paid, acc, rdy, srv = "served", True, accepted, ready, served
                pm = rng.choice(["cash", "card"]) if channel == "dine_in" else rng.choices(["online_mock", "cash", "card"], [45, 30, 25])[0]
                paid_at = served
            order_rows.append((oid, user_id, "%032x" % rng.getrandbits(128), channel, table, status, rng.choice(NOTES),
                               name, phone, addr, pickup, fee, paid, paid_at, pm, created, acc, rdy, srv))
            for ln, (m, q) in enumerate(lines.items(), 1):
                item_rows.append((oid, ln, m, q, prices[m]))
    with oc.copy("COPY orders (order_id, user_id, guest_token, channel, table_no, status, note, customer_name, customer_phone, "
                 "delivery_address, pickup_at, delivery_fee, paid, paid_at, payment_method, created_at, accepted_at, ready_at, "
                 "served_at) FROM STDIN") as cp:
        for r in order_rows:
            cp.write_row(r)
    with oc.copy("COPY order_items (order_id, line_no, menu_id, qty, unit_price) FROM STDIN") as cp:
        for r in item_rows:
            cp.write_row(r)
    return oid


def seed_purchasing(conn, sup_id: dict[str, int]) -> None:
    """Four purchase orders (draft / sent / partially_received / received) and one applied stock count."""
    ing = {r["name"]: r for r in conn.execute(
        "SELECT i.ingredient_id, i.name, i.purchase_unit_factor AS factor, ic.unit_cost FROM ingredients i "
        "JOIN ingredient_cost ic USING (ingredient_id)").fetchall()}

    def make(supplier: str, lines: list[tuple[str, float]], status: str, days_ago: int, receive: float = 0.0) -> None:
        po = conn.execute("INSERT INTO purchase_orders (supplier_id, expected_on, note, created_at) VALUES (%s,%s,%s, now() - make_interval(days => %s)) "
                          "RETURNING po_id", (sup_id[supplier], TODAY + timedelta(days=3 - days_ago), "", days_ago)).fetchone()["po_id"]
        psvc.set_lines(conn, po, [{"ingredient_id": ing[n]["ingredient_id"], "qty_purchase_units": q,
                                   "unit_cost_per_purchase_unit": round((ing[n]["unit_cost"] or 0) * ing[n]["factor"], 2)} for n, q in lines])
        if status != "draft":
            psvc.send(conn, po)
        if receive:
            psvc.receive(conn, po, [{"line_no": n, "qty_received": round(q * receive, 3), "expires_on": TODAY + timedelta(days=45)}
                                    for n, (_, q) in enumerate(lines, 1)])

    make("Tashkent Dairy Co.", [("Milk", 20), ("Cream", 5), ("Butter", 3)], "received", 5, 1.0)
    make("Bukhara Dry Goods", [("Flour", 25), ("Sugar", 20), ("Rice", 30)], "partially_received", 2, 0.6)
    make("Silk Road Beverages", [("Coffee beans", 10), ("Green tea", 1)], "sent", 1)
    make("Samarkand Meat Traders", [("Lamb", 10), ("Beef cubes", 15)], "draft", 0)
    mgr = conn.execute("SELECT user_id FROM users WHERE role = 'manager'").fetchone()["user_id"]
    names = ["Flour", "Sugar", "Salt", "Rice", "Pasta", "Black pepper"]
    cid = psvc.create_count(conn, mgr, [ing[n]["ingredient_id"] for n in names])
    exp = {r["ingredient_id"]: r["expected_qty"] for r in conn.execute("SELECT * FROM stock_count_lines WHERE count_id=%s", (cid,)).fetchall()}
    factors = dict(zip(names, (0.97, 1.0, 0.92, 1.02, 0.95, 1.0)))
    psvc.set_count_lines(conn, cid, [{"ingredient_id": ing[n]["ingredient_id"],
                                      "counted_qty": (exp[ing[n]["ingredient_id"]] * Decimal(str(factors[n]))).quantize(Decimal("1"))} for n in names])
    psvc.apply_count(conn, cid)
    conn.execute("UPDATE stock_counts SET created_at = now() - interval '1 day', applied_at = now() - interval '1 day' + interval '40 minutes' "
                 "WHERE count_id = %s", (cid,))


def seed_finance(conn, rng: random.Random, days: int) -> None:
    """Running costs for the history window: recurring rent / salaries / utilities, one-off supplies, marketing,
    repairs and monthly tax, standing budgets, and closed cash-ups for the last two weeks."""
    start = (TODAY - timedelta(days=days)).replace(day=1)
    for name, cat, amount, dom, src in (("Rent", "rent", 12_000_000, 1, "bank"), ("Salaries", "salaries", 28_000_000, 5, "bank"),
                                        ("Electricity, gas, water", "utilities", 3_800_000, 10, "bank"),
                                        ("Internet and phone", "utilities", 450_000, 15, "bank")):
        conn.execute("INSERT INTO expense_templates (name, category, amount, day_of_month, paid_from, starts_on) VALUES (%s,%s,%s,%s,%s,%s)",
                     (name, cat, amount, dom, src, start))
    fsvc.materialize_recurring(conn, TODAY)
    rows = []
    d = TODAY - timedelta(days=days)
    while d <= TODAY:
        if d.weekday() == 0:
            rows.append((d, "supplies", rng.randrange(250_000, 900_000, 10_000), rng.choice(["Cleaning supplies", "Takeaway boxes and cups", "Napkins and paper"]),
                         rng.choice(["till", "till", "bank"])))
        if d.day == 12:
            rows.append((d, "marketing", rng.randrange(1_000_000, 3_000_000, 50_000), rng.choice(["Instagram ads", "Flyers", "Delivery app promotion"]), "bank"))
        if rng.random() < 0.025:
            rows.append((d, "maintenance", rng.randrange(400_000, 4_000_000, 50_000), rng.choice(["Coffee machine service", "Fridge repair", "Plumber"]), "bank"))
        if d.day == 20:
            prev_end = d.replace(day=1) - timedelta(days=1)
            rev = conn.execute("SELECT COALESCE(SUM(revenue), 0) AS v FROM daily_sales WHERE day BETWEEN %s AND %s",
                               (prev_end.replace(day=1), prev_end)).fetchone()["v"]
            if rev:
                rows.append((d, "taxes", (Decimal(rev) * Decimal("0.04")).quantize(Decimal(1)), "Turnover tax (4%)", "bank"))
        d += timedelta(days=1)
    with conn.cursor() as c:
        c.executemany("INSERT INTO expenses (spent_on, category, amount, description, paid_from) VALUES (%s,%s,%s,%s,%s)", rows)
    for cat, amount in (("rent", 12_000_000), ("salaries", 28_000_000), ("utilities", 4_500_000), ("supplies", 3_000_000),
                        ("marketing", 2_500_000), ("maintenance", 2_000_000), ("taxes", 5_000_000), ("stock", 35_000_000), ("revenue", 110_000_000)):
        conn.execute("INSERT INTO budgets (category, monthly_amount) VALUES (%s,%s)", (cat, amount))
    for k in range(14, 0, -1):
        day = TODAY - timedelta(days=k)
        c = fsvc.cashup(conn, day)
        if not c["orders"]:
            continue
        expected = Decimal(500_000) + c["methods"][0]["amount"] - c["till_total"]
        drift = Decimal(rng.choice([0, 0, 0, 0, -5_000, -10_000, 2_000, -20_000]))
        conn.execute("INSERT INTO cash_counts (day, opening_float, counted_cash, note, counted_at) VALUES (%s, 500000, %s, %s, %s)",
                     (day, max(Decimal(0), expected + drift), "" if not drift else "Small difference", datetime.combine(day, datetime.min.time(), TZ) + timedelta(hours=23)))


def seed_live_orders(conn, rng: random.Random) -> int:
    """Create current orders via the real service layer so stock reservations/consumption are genuine."""
    def mk(channel, items, minutes_ago, **kw):
        data = dict(channel=channel, items=[{"menu_id": m, "qty": q} for m, q in items], note=kw.pop("note", ""), _staff=True, **kw)
        with conn.transaction():
            res = osvc.create_order(conn, data, None)
            conn.execute("UPDATE orders SET created_at = now() - make_interval(mins => %s) WHERE order_id = %s",
                         (minutes_ago, res["order_id"]))
        return res["order_id"]

    def step(oid, *fns):
        for fn in fns:
            with conn.transaction():
                fn(conn, oid)

    mid = {r["name"]: r["menu_id"] for r in conn.execute("SELECT menu_id, name FROM menu_items").fetchall()}
    o1 = mk("dine_in", [(mid["Classic Beef Burger"], 2), (mid["Latte"], 2)], 26, table_no=4)
    o2 = mk("dine_in", [(mid["Samarkand Plov"], 1), (mid["Greek Salad"], 1), (mid["Black Tea with Lemon"], 1)], 21, table_no=7)
    o3 = mk("delivery", [(mid["Chicken Alfredo Pasta"], 1), (mid["Margherita Pizza"], 1), (mid["Mint Lemonade"], 2)], 34,
            customer_name="Dilnoza Yusupova", customer_phone="+998 90 555 01 02",
            delivery_address="Amir Temur ko'chasi 54, kv. 12", note="Ring the bell twice")
    o4 = mk("pickup", [(mid["Shakshuka"], 1), (mid["Cappuccino"], 1)], 12, customer_name="Jasur Rakhimov", customer_phone="+998 93 700 11 22")
    o5 = mk("dine_in", [(mid["Beef Lagman"], 2), (mid["Fresh Orange Juice"], 1)], 9, table_no=2)
    o6 = mk("dine_in", [(mid["Tiramisu"], 1), (mid["Flat White"], 1), (mid["Espresso"], 1)], 4, table_no=9, note="No cocoa on top")
    o7 = mk("pickup", [(mid["Avocado Toast"], 2), (mid["Americano"], 2)], 2, customer_name="Madina Karimova",
            customer_phone="+998 97 321 45 67", pickup_at=datetime.now(timezone.utc) + timedelta(minutes=40))
    step(o1, osvc.accept, osvc.start)
    step(o2, osvc.accept, osvc.start, osvc.ready)
    step(o3, osvc.accept, osvc.start, osvc.ready, osvc.dispatch)
    step(o4, osvc.accept)
    step(o5, osvc.accept)
    # table tabs: table 7 asked for the bill, table 2 is calling the waiter
    conn.execute("UPDATE table_sessions SET status='bill_requested', bill_requested_at = now() - interval '2 minutes' WHERE table_no = 7 AND status <> 'closed'")
    conn.execute("UPDATE table_sessions SET waiter_called_at = now() - interval '1 minute' WHERE table_no = 2 AND status <> 'closed'")
    return 7


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--small", action="store_true", help="demo data only (no bulk generation)")
    ap.add_argument("--url", default=os.environ.get("DATABASE_URL", "postgresql://localhost/cafe"))
    a = ap.parse_args()
    with psycopg.connect(a.url, row_factory=dict_row, options="-c timezone=Asia/Tashkent") as conn:
        counts = seed(conn, a.small)
    print("seeded:", ", ".join(f"{k}={v}" for k, v in counts.items()))


if __name__ == "__main__":
    main()
