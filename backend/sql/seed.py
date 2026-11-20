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
from app.services import orders as osvc  # noqa: E402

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

CATEGORIES = ["Breakfast", "Mains", "Soups", "Salads", "Desserts", "Coffee", "Tea", "Drinks"]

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
    ("Ladyfingers", "g", 400, 90, 2000), ("Chicken breast", "g", 4000, 4, 30000), ("Beef mince", "g", 3000, 3, 20000),
    ("Beef cubes", "g", 3000, 4, 20000), ("Lamb", "g", 2500, 4, 12000), ("Mushrooms", "g", 1000, 5, 6000),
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
    ("Oatmeal with Honey and Walnuts", "Breakfast", 32000, "Oats simmered in milk, topped with honey and toasted walnuts.",
     [("Rolled oats", 70), ("Milk", 200), ("Honey", 20), ("Walnuts", 20)]),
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
    ("Beef Lagman", "Mains", 59000, "Hand-pulled noodles with beef, peppers and vegetables in a rich tomato broth.",
     [("Lagman noodles", 180), ("Beef cubes", 120), ("Carrots", 50), ("Bell peppers", 50), ("Onions", 50),
      ("Tomato paste", 20), ("Garlic", 5), ("Sunflower oil", 20)]),
    ("Samarkand Plov", "Mains", 55000, "Slow-cooked rice with beef, yellow carrots and garlic.",
     [("Rice", 220), ("Beef cubes", 120), ("Carrots", 150), ("Onions", 60), ("Sunflower oil", 50), ("Garlic", 8)]),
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
    "Lamb": [(220, 2, 2)],                                                # low stock; Shurpa needs 250 g -> sold out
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
    "Breakfast": ["Omelette with Cheese", "Granola with Yogurt", "Croissant with Jam", "Cheese Blintzes", "Eggs Benedict",
                  "French Toast", "Fruit Bowl", "Ham and Cheese Toastie", "Egg Muffin", "Buckwheat Porridge"],
    "Mains": ["Chicken Wrap", "Beef Shawarma", "Falafel Bowl", "Quinoa Veggie Bowl", "Club Sandwich", "Spaghetti Carbonara",
              "Lasagna", "Beef Manti", "Lamb Samsa", "Chicken Kebab Plate", "Fish and Chips", "Salmon with Rice", "Dumplings Pelmeni",
              "Beef Stroganoff", "Chicken Cutlet with Mash", "Vegetable Stir-fry", "Pesto Penne", "Pork Ribs", "Teriyaki Chicken Bowl"],
    "Soups": ["Chicken Noodle Soup", "Pumpkin Soup", "Pea Soup", "Mastava", "Tomato Basil Soup", "Solyanka", "Chickpea Soup"],
    "Salads": ["Olivier Salad", "Caprese Salad", "Waldorf Salad", "Cobb Salad", "Beetroot and Feta Salad", "Tuna Nicoise", "Quinoa Salad",
               "Coleslaw", "Fruit Salad"],
    "Desserts": ["Panna Cotta", "Eclair", "Napoleon Cake", "Carrot Cake", "Apple Pie", "Cinnamon Roll", "Baklava", "Ice Cream Sundae",
                 "Lemon Tart", "Chak-chak"],
    "Coffee": ["Mocha", "Macchiato", "Cortado", "Affogato", "Hazelnut Latte", "Vanilla Latte", "Double Espresso", "Irish Coffee"],
    "Tea": ["Earl Grey", "Jasmine Tea", "Chamomile Tea", "Hibiscus Tea", "Chai Latte", "Ginger Honey Tea"],
    "Drinks": ["Strawberry Smoothie", "Banana Smoothie", "Iced Tea", "Ginger Lemonade", "Sparkling Water 0.5 L", "Apple Juice",
               "Pomegranate Juice", "Hot Chocolate", "Milkshake Vanilla", "Ayran"],
}
EXTRA_PRICE = {"Breakfast": (28, 55), "Mains": (45, 95), "Soups": (28, 55), "Salads": (30, 60), "Desserts": (24, 48),
               "Coffee": (16, 36), "Tea": (12, 34), "Drinks": (8, 36)}
CAT_QTY = {"Breakfast": (30, 250), "Mains": (40, 250), "Soups": (20, 150), "Salads": (15, 120), "Desserts": (10, 100),
           "Coffee": (10, 200), "Tea": (3, 200), "Drinks": (5, 250)}

# photo per dish (files in frontend/public/img/dishes); bulk dishes reuse photos by category
DISH_IMG = {
    "Scrambled Eggs on Toast": "scrambled-eggs", "Avocado Toast": "avocado-toast", "Oatmeal with Honey and Walnuts": "oatmeal",
    "Syrniki": "syrniki", "Shakshuka": "shakshuka", "Fluffy Pancakes": "pancakes", "Classic Beef Burger": "beef-burger",
    "Crispy Chicken Burger": "chicken-burger", "Chicken Alfredo Pasta": "alfredo", "Beef Lagman": "lagman", "Samarkand Plov": "plov",
    "Grilled Chicken with Rice": "grilled-chicken", "Margherita Pizza": "margherita", "Mushroom Risotto": "risotto",
    "Lentil Soup": "lentil-soup", "Borscht": "borscht", "Mushroom Cream Soup": "mushroom-soup", "Lamb Shurpa": "shurpa",
    "Chicken Caesar": "caesar", "Greek Salad": "greek-salad", "Achichuk": "achichuk", "New York Cheesecake": "cheesecake",
    "Medovik Honey Cake": "medovik", "Chocolate Brownie": "brownie", "Tiramisu": "tiramisu", "Espresso": "espresso",
    "Americano": "americano", "Cappuccino": "cappuccino", "Latte": "latte", "Flat White": "cappuccino",
    "Iced Caramel Latte": "iced-latte", "Green Tea Pot": "green-tea", "Black Tea with Lemon": "black-tea",
    "Matcha Latte": "latte", "Fresh Orange Juice": "iced-tea", "Mint Lemonade": "lemonade", "Still Water 0.5 L": "green-tea",
    "Coca-Cola 0.33 L": "iced-tea",
    "Spaghetti Carbonara": "lagman", "Lasagna": "pasta-penne", "Pesto Penne": "pasta-penne", "Beef Manti": "dumplings",
    "Dumplings Pelmeni": "dumplings", "Pork Ribs": "ribs", "Fish and Chips": "steak-fries", "Salmon with Rice": "salmon",
    "French Toast": "french-toast", "Eggs Benedict": "eggs-benedict", "Ice Cream Sundae": "sundae", "Cinnamon Roll": "cookies",
    "Mocha": "latte", "Hot Chocolate": "latte",
}
CAT_IMG = {
    "Breakfast": ["breakfast-spread", "pancakes", "french-toast", "oatmeal"], "Mains": ["pizza2", "steak-fries", "burger3", "burger4", "sandwich", "mixed-plates", "dumplings"],
    "Soups": ["borscht", "lentil-soup", "shurpa"], "Salads": ["salad-bowl", "greek-salad", "salad-bar", "caesar"],
    "Desserts": ["parfait", "cake-slice", "cookies", "cupcakes", "cheesecake"], "Coffee": ["espresso", "cappuccino", "latte", "americano"],
    "Tea": ["black-tea", "green-tea"], "Drinks": ["lemonade", "iced-tea", "cocktail", "orange-juice"],
}


def image_for(name: str, cat: str, n: int) -> str:
    pool = CAT_IMG[cat]
    return f"/img/dishes/{DISH_IMG.get(name) or pool[n % len(pool)]}.jpg"


NOW = datetime.now(TZ)
TODAY = NOW.date()


def at(day: date, hour: float) -> datetime:
    h = int(hour)
    return datetime(day.year, day.month, day.day, h, int((hour - h) * 60), tzinfo=TZ)


# =====================================================================================================
def seed(conn, small: bool) -> dict:
    rng = random.Random(SEED)
    cur = conn.cursor()
    cur.execute("TRUNCATE stock_movements, stock_batches, order_items, orders, recipe_ingredients, ingredients, "
                "menu_items, categories, dining_tables, cafe_settings, users RESTART IDENTITY CASCADE")

    # users -------------------------------------------------------------------------------------
    users = [("Cafe Manager", "manager@cafe.local", "manager123", "manager"),
             ("Kitchen Staff", "kitchen@cafe.local", "kitchen123", "kitchen"),
             ("Demo Customer", "customer@cafe.local", "customer123", "customer")]
    for n, e, p, r in users:
        cur.execute("INSERT INTO users (name, email, password_hash, role) VALUES (%s,%s,%s,%s)", (n, e, auth.hash_password(p), r))
    customer_id = conn.execute("SELECT user_id FROM users WHERE role='customer'").fetchone()["user_id"]

    # settings, tables, categories ------------------------------------------------------------
    cur.execute("INSERT INTO cafe_settings (id, name, address, phone, opening_hours, delivery_fee, min_delivery_order, "
                "online_ordering_enabled) VALUES (1,%s,%s,%s,%s,%s,%s,%s)",
                (CAFE["name"], CAFE["address"], CAFE["phone"], Jsonb(HOURS), CAFE["delivery_fee"],
                 CAFE["min_delivery_order"], CAFE["online_ordering_enabled"]))
    for n in range(1, 13):
        cur.execute("INSERT INTO dining_tables (table_no, label, qr_token) VALUES (%s,%s,%s)",
                    (n, f"Table {n}", "t%02d-%012x" % (n, rng.getrandbits(48))))
    cat_id = {}
    for i, c in enumerate(CATEGORIES):
        cat_id[c] = cur.execute("INSERT INTO categories (name, sort_order) VALUES (%s,%s) RETURNING category_id", (c, i)).fetchone()["category_id"]

    # ingredients -------------------------------------------------------------------------------
    ing: dict[str, dict] = {}
    for name, unit, low, shelf, stock in INGREDIENTS:
        iid = cur.execute("INSERT INTO ingredients (name, unit, low_level) VALUES (%s,%s,%s) RETURNING ingredient_id",
                          (name, unit, low)).fetchone()["ingredient_id"]
        ing[name] = dict(id=iid, unit=unit, low=low, shelf=shelf, stock=stock)

    # dishes + recipes ----------------------------------------------------------------------------
    dish_ids: list[int] = []
    for name, cat, price, desc, recipe in DISHES:
        mid = cur.execute("INSERT INTO menu_items (name, description, price, category_id, image_url) VALUES (%s,%s,%s,%s,%s) RETURNING menu_id",
                          (name, desc, price, cat_id[cat], image_for(name, cat, len(dish_ids)))).fetchone()["menu_id"]
        dish_ids.append(mid)
        for iname, q in recipe:
            cur.execute("INSERT INTO recipe_ingredients (menu_id, ingredient_id, qty) VALUES (%s,%s,%s)", (mid, ing[iname]["id"], q))

    # batches (demo) ----------------------------------------------------------------------------
    def add_batch(iid: int, qty, expires_in: int, received_ago: int) -> None:
        received_ago = max(received_ago, -expires_in + 1)     # cannot be received after it expired
        recv = NOW - timedelta(days=received_ago, hours=rng.randint(0, 6))
        cur.execute("INSERT INTO stock_batches (ingredient_id, received_qty, received_at, expires_on) VALUES (%s,%s,%s,%s)",
                    (iid, qty, recv, TODAY + timedelta(days=expires_in)))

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
        assert len(ing) == 200, f"need 200 ingredients, got {len(ing)}"
        pool_by_unit = {u: [n for n, d in ing.items() if d["unit"] == u] for u in ("g", "ml", "piece")}
        for cat, names in EXTRA_DISHES.items():
            lo, hi = EXTRA_PRICE[cat]
            for dn in names:
                if len(dish_ids) >= 100:
                    break
                price = rng.randint(lo, hi) * 1000
                mid = cur.execute("INSERT INTO menu_items (name, description, price, category_id, image_url) VALUES (%s,%s,%s,%s,%s) RETURNING menu_id",
                                  (dn, f"{dn}, prepared to order.", price, cat_id[cat], image_for(dn, cat, len(dish_ids)))).fetchone()["menu_id"]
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
    conn.commit()

    # historical orders ---------------------------------------------------------------------------
    if small:
        n_orders, days = 0, 30
    else:
        n_orders, days = 10000, 365
    next_id = gen_history(conn, rng, live_menu, customer_id, days, n_orders if n_orders else None)
    cur.execute("SELECT setval(pg_get_serial_sequence('orders','order_id'), %s)", (next_id,))
    conn.commit()

    live = seed_live_orders(conn, rng)
    conn.commit()
    counts = {t: conn.execute(f"SELECT COUNT(*) AS n FROM {t}").fetchone()["n"]
              for t in ("menu_items", "ingredients", "stock_batches", "orders", "order_items", "stock_movements", "dining_tables")}
    counts["live_orders"] = live
    return counts


# -----------------------------------------------------------------------------------------------------
def gen_history(conn, rng: random.Random, menu: list[tuple[int, int]], customer_id: int, days: int, total: int | None) -> int:
    """Served/paid (and a few cancelled) orders over the last `days` days. Returns the last order_id used."""
    prices = dict(menu)
    ids = [m for m, _ in menu]
    weights = [1.0 / (1 + i % 17) ** 0.8 for i in range(len(ids))]
    rng.shuffle(weights)
    table_nos = list(range(1, 13))
    day_list = [TODAY - timedelta(days=d) for d in range(days, 0, -1)]
    if total is None:      # demo: 18-35 orders/day, busier on weekends
        per_day = [rng.randint(18, 35) + (8 if d.weekday() >= 4 else 0) for d in day_list]
    else:
        wts = [1.4 if d.weekday() >= 4 else 1.0 for d in day_list]
        s = sum(wts)
        per_day = [round(total * w / s) for w in wts]
        per_day[-1] += total - sum(per_day)
    # today (before 'now'): a handful of already-finished orders so today's summary is not empty
    day_list.append(TODAY)
    per_day.append(6 if NOW.hour >= 11 else 0)

    oc = conn.cursor()
    order_rows, item_rows = [], []
    oid = 0
    for d, n in zip(day_list, per_day):
        for _ in range(n):
            oid += 1
            hour = rng.choices([9, 10, 13, 14, 15, 19, 20, 21], [3, 2, 5, 4, 2, 4, 4, 1])[0] + rng.random()
            if d == TODAY:
                hour = rng.uniform(8.2, max(8.3, NOW.hour + NOW.minute / 60 - 1.2))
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


def seed_live_orders(conn, rng: random.Random) -> int:
    """Create current orders via the real service layer so stock reservations/consumption are genuine."""
    def mk(channel, items, minutes_ago, **kw):
        data = dict(channel=channel, items=[{"menu_id": m, "qty": q} for m, q in items], note=kw.pop("note", ""), **kw)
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
