"""Uzbek (Latin) and Russian names/descriptions for the hand-written demo categories, dishes and ingredients.
Bulk-generated dishes/ingredients are not translated (the API falls back to English)."""

CATEGORIES = {
    "Uzbek Cuisine": ("Milliy taomlar", "Узбекская кухня"), "Breakfast": ("Nonushta", "Завтраки"), "Mains": ("Asosiy taomlar", "Основные блюда"), "Soups": ("Sho'rvalar", "Супы"),
    "Salads": ("Salatlar", "Салаты"), "Desserts": ("Shirinliklar", "Десерты"), "Coffee": ("Qahva", "Кофе"),
    "Tea": ("Choy", "Чай"), "Drinks": ("Ichimliklar", "Напитки"),
}

# English name -> ((uz name, uz description), (ru name, ru description))
DISHES = {
    "Scrambled Eggs on Toast": (("Tostdagi skrembl tuxum", "Qovurilgan achitqili non ustida sariyog'li yumshoq skrembl tuxum."),
                                ("Скрэмбл на тосте", "Нежный скрэмбл со сливочным маслом на подсушенном хлебе на закваске.")),
    "Avocado Toast": (("Avokadoli tost", "Ezilgan avokado, poshe tuxum, limon va zaytun moyi achitqili non ustida."),
                      ("Тост с авокадо", "Авокадо, яйцо пашот, лимон и оливковое масло на хлебе на закваске.")),
    "Syrniki": (("Sirniki", "Tvorogli qovurilgan pankeklar, smetana va asal bilan."),
                ("Сырники", "Жареные творожные оладьи со сметаной и мёдом.")),
    "Shakshuka": (("Shakshuka", "Ziravorli pomidor va qalampir sousida pishirilgan ikkita tuxum, ustiga feta sepiladi."),
                  ("Шакшука", "Два яйца, запечённые в пряном соусе из томатов и перца, с фетой.")),
    "Fluffy Pancakes": (("Momiq pankeklar", "Uchta pankek, asalli sariyog' bilan."),
                        ("Пышные панкейки", "Стопка из трёх панкейков с мёдом и сливочным маслом.")),
    "Classic Beef Burger": (("Klassik mol go'shtli burger", "180 g mol go'shti kotleti, cheddar, pomidor, salat bargi, qizil piyoz va fri kartoshka."),
                            ("Классический бургер с говядиной", "Котлета из говядины 180 г, чеддер, томат, салат, красный лук, картофель фри.")),
    "Crispy Chicken Burger": (("Qarsildoq tovuqli burger", "Panirovkadagi tovuq filesi, salat bargi va maxsus sous, fri kartoshka bilan."),
                              ("Бургер с хрустящей курицей", "Куриное филе в панировке, салат и фирменный соус, картофель фри.")),
    "Chicken Alfredo Pasta": (("Tovuqli Alfredo pastasi", "Parmezanli qaymoqli sousdagi penne, panjada pishirilgan tovuq bilan."),
                              ("Паста Альфредо с курицей", "Пенне в сливочном соусе с пармезаном и курицей-гриль.")),
    "Beef Lagman": (("Mol go'shtli lag'mon", "Qo'lda cho'zilgan lag'mon, mol go'shti, qalampir va sabzavotlar, to'yimli pomidorli sho'rvada."),
                    ("Лагман с говядиной", "Лагман ручной вытяжки с говядиной, перцем и овощами в наваристом томатном бульоне.")),
    "Samarkand Plov": (("Samarqand palovi", "Mol go'shti, sariq sabzi va sarimsoq piyoz bilan sekin dimlangan guruch."),
                       ("Самаркандский плов", "Рис, томлёный с говядиной, жёлтой морковью и чесноком.")),
    "Tandir Non": (("Tandir non", "Tandirdan yangi uzilgan dumaloq o'zbek noni."),
                   ("Тандырная лепёшка", "Круглая узбекская лепёшка прямо из тандыра.")),
    "Lamb Samsa": (("Qo'y go'shtli somsa", "Qo'y go'shti va piyoz solingan, tandirda yopilgan qatlama somsa."),
                   ("Самса с бараниной", "Слоёная самса из тандыра с бараниной и луком.")),
    "Beef Manti": (("Mol go'shtli manti", "Mol go'shti va piyozli bug'da pishirilgan katta manti, qaymoq bilan."),
                   ("Манты с говядиной", "Большие манты на пару с говядиной и луком, со сметаной.")),
    "Dimlama": (("Dimlama", "Qo'y go'shti kartoshka, sabzi, karam, qalampir va pomidor bilan o'z sharbatida dimlangan."),
                ("Димлама", "Баранина, томлённая в собственном соку с картофелем, морковью, капустой, перцем и томатами.")),
    "Qozon Kabob": (("Qozon kabob", "Qozonda kartoshka va piyoz bilan qovurilgan qo'y go'shti, ko'katlar bilan."),
                    ("Казан-кабоб", "Баранина с картофелем, обжаренная в казане с луком и зеленью.")),
    "Tandir Go'sht": (("Tandir go'sht", "Tandirda suyagidan ajraguncha sekin pishirilgan qo'y go'shti, piyoz bilan."),
                      ("Тандыр-гушт", "Баранина, томлённая в тандыре до мягкости, с луком.")),
    "Naryn": (("Norin", "Yupqa to'g'ralgan xamir, qaynatilgan mol go'shti va piyoz, bir piyola sho'rva bilan."),
              ("Нарын", "Тонко нарезанное тесто с отварной говядиной и луком, с пиалой бульона.")),
    "Chuchvara": (("Chuchvara", "Tiniq sho'rvadagi mol go'shtli mayda chuchvara, shivit va qaymoq bilan."),
                  ("Чучвара", "Маленькие пельмени с говядиной в прозрачном бульоне с укропом и сметаной.")),
    "Mastava": (("Mastava", "Mol go'shti, sabzi va pomidorli guruchli sho'rva, qaymoq va ko'katlar bilan."),
                ("Мастава", "Рисовый суп с говядиной, морковью и томатами, со сметаной и зеленью.")),
    "Chak-chak": (("Chak-chak", "Asalga belangan qovurilgan xamir bo'laklari, yong'oq bilan."),
                  ("Чак-чак", "Обжаренные кусочки теста в мёде с грецкими орехами.")),
    "Halva": (("Uy holvasi", "Sariyog', shakar va yong'oq bilan tayyorlangan uy holvasi."),
              ("Домашняя халва", "Мучная халва на сливочном масле с сахаром и грецкими орехами.")),
    "Ayran": (("Ayron", "Yalpizli sovutilgan tuzli qatiq ichimligi."),
              ("Айран", "Охлаждённый солёный кисломолочный напиток с мятой.")),
    "Kompot": (("Kompot", "Uyda tayyorlangan qulupnay kompoti, sovuq holda."),
               ("Компот", "Домашний клубничный компот, подаётся холодным.")),
    "Lamb Shashlik": (("Qo'y go'shtli shashlik", "Ko'mirda pishirilgan qo'y go'shti shashligi, xom piyoz va ko'katlar bilan."),
                      ("Шашлык из баранины", "Шашлык из баранины на углях с сырым луком и зеленью.")),
    "Lula Kebab": (("Lula kabob", "Piyozli mol go'shti qiymasidan panjada pishirilgan kabob, pomidor va ko'katlar bilan."),
                   ("Люля-кебаб", "Люля-кебаб из говяжьего фарша с луком, с томатами и зеленью.")),
    "Beef Steak": (("Mol go'shti steyki", "Panjada pishirilgan mol go'shti steyki, fri kartoshka va sarimsoqli sariyog' bilan."),
                   ("Стейк из говядины", "Стейк из говядины на гриле с картофелем фри и чесночным маслом.")),
    "Grilled Chicken with Rice": (("Guruchli panjada tovuq", "Marinadlangan tovuq filesi, bug'da pishirilgan guruch va qovurilgan qalampir."),
                                  ("Курица-гриль с рисом", "Маринованное куриное филе, рис на пару и запечённый перец.")),
    "Margherita Pizza": (("Margarita pitsasi", "Yupqa xamirli pitsa, pomidor sousi va yangi motsarella bilan."),
                         ("Пицца Маргарита", "Тонкое тесто, томатный соус и свежая моцарелла.")),
    "Mushroom Risotto": (("Qo'ziqorinli rizotto", "Shampinyon, parmezan va sariyog' qo'shilgan qaymoqli guruch."),
                         ("Ризотто с грибами", "Сливочный рис с шампиньонами, пармезаном и сливочным маслом.")),
    "Lentil Soup": (("Yasmiqli sho'rva", "Sabzi va kartoshkali qizil yasmiq, ustiga zaytun moyi quyiladi."),
                    ("Чечевичный суп", "Красная чечевица с морковью и картофелем, с оливковым маслом.")),
    "Borscht": (("Borsh", "Lavlagi va mol go'shtli sho'rva, karam bilan; smetana va ukrop qo'shib beriladi."),
                ("Борщ", "Свекольный суп с говядиной и капустой, подаётся со сметаной и укропом.")),
    "Mushroom Cream Soup": (("Qo'ziqorinli krem-sho'rva", "Shampinyondan tayyorlangan mayin sho'rva, ustiga qaymoq tomiziladi."),
                            ("Грибной крем-суп", "Нежный суп-пюре из шампиньонов со сливками.")),
    "Lamb Shurpa": (("Qo'y go'shtli sho'rva", "Yirik to'g'ralgan kartoshka, sabzi va pomidorli to'yimli qo'y go'shti sho'rvasi."),
                    ("Шурпа из баранины", "Наваристый бараний бульон с крупно нарезанными картофелем, морковью и помидорами.")),
    "Chicken Caesar": (("Tovuqli Sezar salati", "Romen salati, panjada pishirilgan tovuq, parmezan va achitqili non krutonlari."),
                       ("Цезарь с курицей", "Салат ромэн, курица-гриль, пармезан и гренки из хлеба на закваске.")),
    "Greek Salad": (("Yunon salati", "Pomidor, bodring, qalampir, qizil piyoz va katta bo'lak feta pishlog'i."),
                    ("Греческий салат", "Томаты, огурцы, перец, красный лук и щедрый кусок феты.")),
    "Achichuk": (("Achchiq-chuchuk", "Yupqa to'g'ralgan pomidor va piyoz, o'zbek dasturxonining klassik salati."),
                 ("Ачичук", "Тонко нарезанные помидоры и лук, классический узбекский салат.")),
    "New York Cheesecake": (("Nyu-York chizkeyki", "Qulupnay sousi bilan beriladigan pishirilgan krem-pishloqli tort."),
                            ("Чизкейк Нью-Йорк", "Запечённый торт на сливочном сыре с клубничным соусом.")),
    "Medovik Honey Cake": (("Medovik asalli torti", "Asalli biskvit qatlamlari va smetana kremi."),
                           ("Медовик", "Медовые коржи, промазанные сметанным кремом.")),
    "Chocolate Brownie": (("Shokoladli brauni", "Yong'oqli zich qora shokoladli brauni."),
                          ("Шоколадный брауни", "Плотный брауни из тёмного шоколада с грецкими орехами.")),
    "Tiramisu": (("Tiramisu", "Maskarpone kremi, espresso shimdirilgan savoyardi pechenyesi va kakao."),
                 ("Тирамису", "Крем маскарпоне, печенье савоярди, пропитанное эспрессо, и какао.")),
    "Espresso": (("Espresso", "Bitta porsiya, 18 g."), ("Эспрессо", "Одна порция, 18 г.")),
    "Americano": (("Amerikano", "Espresso va issiq suv."), ("Американо", "Эспрессо с горячей водой.")),
    "Cappuccino": (("Kapuchino", "Espresso, bug'langan sut va quyuq ko'pik."), ("Капучино", "Эспрессо со вспененным молоком и плотной пенкой.")),
    "Latte": (("Latte", "Espresso va ko'p miqdorda bug'langan sut."), ("Латте", "Эспрессо с большим количеством вспененного молока.")),
    "Flat White": (("Flat uayt", "Ikki porsiya espresso va baxmaldek yumshoq sut."), ("Флэт уайт", "Двойной эспрессо с бархатистым молоком.")),
    "Iced Caramel Latte": (("Muzli karamel latte", "Sovuq sut, espresso va karamel sirop, muz bilan."),
                           ("Айс-латте с карамелью", "Холодное молоко, эспрессо и карамельный сироп со льдом.")),
    "Green Tea Pot": (("Ko'k choy (choynak)", "Bir kishilik barg ko'k choy."), ("Зелёный чай (чайник)", "Листовой зелёный чай на одного.")),
    "Black Tea with Lemon": (("Limonli qora choy", "Quyuq qora choy, limon bo'lagi bilan."), ("Чёрный чай с лимоном", "Крепкий чёрный чай с долькой лимона.")),
    "Matcha Latte": (("Matcha latte", "Bug'langan sutda chayqatilgan seremonial matcha."),
                     ("Матча-латте", "Церемониальная матча, взбитая с горячим молоком.")),
    "Fresh Orange Juice": (("Yangi apelsin sharbati", "Buyurtma bo'yicha siqiladi, shakar qo'shilmaydi."),
                           ("Свежевыжатый апельсиновый сок", "Отжимается при заказе, без добавления сахара.")),
    "Mint Lemonade": (("Yalpizli limonad", "Limon, yalpiz va shakar, muz bilan."), ("Мятный лимонад", "Лимон, мята и сахар со льдом.")),
    "Still Water 0.5 L": (("Gazsiz suv 0,5 l", "Shishadagi gazsiz ichimlik suvi."), ("Вода без газа 0,5 л", "Питьевая вода без газа в бутылке.")),
    "Coca-Cola 0.33 L": (("Coca-Cola 0,33 l", "Shisha."), ("Coca-Cola 0,33 л", "Бутылка.")),
}

INGREDIENTS = {
    "Flour": ("Un", "Мука"), "Sugar": ("Shakar", "Сахар"), "Salt": ("Tuz", "Соль"), "Black pepper": ("Qora murch", "Чёрный перец"),
    "Rice": ("Guruch", "Рис"), "Pasta": ("Pasta", "Паста"), "Lagman noodles": ("Lag'mon lapshasi", "Лапша для лагмана"),
    "Rolled oats": ("Suli yormasi", "Овсяные хлопья"), "Lentils": ("Yasmiq", "Чечевица"), "Coffee beans": ("Qahva donalari", "Кофейные зёрна"),
    "Green tea": ("Ko'k choy", "Зелёный чай"), "Black tea": ("Qora choy", "Чёрный чай"), "Matcha powder": ("Matcha kukuni", "Порошок матча"),
    "Cocoa powder": ("Kakao kukuni", "Какао-порошок"), "Dark chocolate": ("Qora shokolad", "Тёмный шоколад"), "Honey": ("Asal", "Мёд"),
    "Walnuts": ("Yong'oq", "Грецкие орехи"), "Vanilla syrup": ("Vanilli sirop", "Ванильный сироп"),
    "Caramel syrup": ("Karamel sirop", "Карамельный сироп"), "Sunflower oil": ("Kungaboqar moyi", "Подсолнечное масло"),
    "Olive oil": ("Zaytun moyi", "Оливковое масло"), "Tomato paste": ("Tomat pastasi", "Томатная паста"), "Eggs": ("Tuxum", "Яйца"),
    "Milk": ("Sut", "Молоко"), "Cream": ("Qaymoq", "Сливки"), "Butter": ("Sariyog'", "Сливочное масло"), "Cottage cheese": ("Tvorog", "Творог"),
    "Sour cream": ("Smetana", "Сметана"), "Mozzarella": ("Motsarella", "Моцарелла"), "Parmesan": ("Parmezan", "Пармезан"),
    "Feta": ("Feta", "Фета"), "Cheddar": ("Cheddar", "Чеддер"), "Cream cheese": ("Krem-pishloq", "Сливочный сыр"),
    "Mascarpone": ("Maskarpone", "Маскарпоне"), "Ladyfingers": ("Savoyardi pechenyesi", "Печенье савоярди"),
    "Chicken breast": ("Tovuq filesi", "Куриное филе"), "Beef mince": ("Mol go'shti qiymasi", "Говяжий фарш"),
    "Beef cubes": ("Mol go'shti (kubiklar)", "Говядина кубиками"), "Lamb": ("Qo'y go'shti", "Баранина"), "Mushrooms": ("Qo'ziqorin", "Грибы"),
    "Lettuce": ("Salat bargi", "Салат листовой"), "Tomatoes": ("Pomidor", "Томаты"), "Cucumbers": ("Bodring", "Огурцы"),
    "Bell peppers": ("Bolgar qalampiri", "Болгарский перец"), "Onions": ("Piyoz", "Лук репчатый"), "Red onions": ("Qizil piyoz", "Красный лук"),
    "Carrots": ("Sabzi", "Морковь"), "Potatoes": ("Kartoshka", "Картофель"), "Garlic": ("Sarimsoq", "Чеснок"), "Beetroot": ("Lavlagi", "Свёкла"),
    "Cabbage": ("Karam", "Капуста"), "Avocado": ("Avokado", "Авокадо"), "Lemons": ("Limon", "Лимоны"), "Oranges": ("Apelsin", "Апельсины"),
    "Mint": ("Yalpiz", "Мята"), "Dill": ("Ukrop", "Укроп"), "Strawberries": ("Qulupnay", "Клубника"),
    "Burger buns": ("Burger bulochkasi", "Булочки для бургеров"), "Sourdough bread": ("Achitqili non", "Хлеб на закваске"),
    "Cola 0.33 L": ("Cola 0,33 l", "Кола 0,33 л"), "Still water 0.5 L": ("Gazsiz suv 0,5 l", "Вода без газа 0,5 л"),
}


def apply(conn, cat_id: dict, ing: dict, dish_id: dict) -> int:
    """Insert translation rows. cat_id/ing/dish_id map English name -> id (ing values are dicts with "id")."""
    rows = []
    for name, (uz, ru) in CATEGORIES.items():
        if name in cat_id:
            rows += [("category", cat_id[name], "uz", "name", uz), ("category", cat_id[name], "ru", "name", ru)]
    for name, (uz, ru) in INGREDIENTS.items():
        if name in ing:
            rows += [("ingredient", ing[name]["id"], "uz", "name", uz), ("ingredient", ing[name]["id"], "ru", "name", ru)]
    for name, (uz, ru) in DISHES.items():
        if name in dish_id:
            mid = dish_id[name]
            rows += [("menu_item", mid, "uz", "name", uz[0]), ("menu_item", mid, "uz", "description", uz[1]),
                     ("menu_item", mid, "ru", "name", ru[0]), ("menu_item", mid, "ru", "description", ru[1])]
    with conn.cursor() as cur:
        cur.executemany("INSERT INTO translations (entity, entity_id, lang, field, value) VALUES (%s,%s,%s,%s,%s)", rows)
    return len(rows)
