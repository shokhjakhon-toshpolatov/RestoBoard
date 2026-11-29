# Translation glossary (en / uz / ru)

One term, one translation, everywhere. Uzbek is modern standard Uzbek in Latin script (apostrophe `'` for oʻ/gʻ/sh'), Russian is
neutral professional restaurant-software wording. Keep to this table when adding strings.

| Concept | English | Uzbek (Latin) | Russian |
|---|---|---|---|
| order (customer) | Order | Buyurtma | Заказ |
| ticket (kitchen slip) | Ticket / Order card | Buyurtma cheki (oshxonada: buyurtma) | Тикет / карточка заказа |
| queue | Queue | Navbat | Очередь |
| batch (stock lot) | Batch | Partiya | Партия |
| stock / warehouse | Stock, Inventory | Ombor | Склад |
| stock count | Stock count | Inventarizatsiya | Инвентаризация |
| purchase order | Purchase order (PO) | Xarid buyurtmasi | Заказ поставщику |
| supplier | Supplier | Yetkazib beruvchi | Поставщик |
| ingredient | Ingredient | Masalliq | Ингредиент |
| waste / write-off | Waste | Isrof | Списание |
| margin | Margin | Marja | Маржа |
| food cost | Food cost | Tannarx ulushi | Фудкост |
| cost of goods | Cost of goods | Mahsulot tannarxi | Себестоимость |
| gross profit | Gross profit | Yalpi foyda | Валовая прибыль |
| average ticket / check | Average ticket | O'rtacha chek | Средний чек |
| dine-in | Dine-in | Zalda | В зале |
| pickup | Pickup | Olib ketish | Самовывоз |
| delivery | Delivery | Yetkazib berish | Доставка |
| table bill / tab | Tab, bill | Hisob | Счёт |
| table | Table | Stol | Стол |
| waiter | Waiter | Ofitsiant | Официант |
| kitchen | Kitchen | Oshxona | Кухня |
| station | Station | Bo'lim | Участок / цех |
| sales | Sales | Sotuvlar | Продажи |
| reports | Reports | Hisobotlar | Отчёты |
| dashboard | Dashboard | Boshqaruv paneli | Панель управления |
| menu | Menu | Menyu | Меню |
| dish | Dish | Taom | Блюдо |
| portion | Portion | Porsiya | Порция |
| on hand | On hand | Qoldiq | На складе |
| reserved | Reserved | Band qilingan | В резерве |
| available | Available | Mavjud | Доступно |
| low stock | Low stock | Kam qolgan | Заканчивается / мало |
| expires | Expires | Yaroqlilik muddati | Годен до |
| receive (goods) | Receive | Qabul qilish | Приёмка / принять |
| draft | Draft | Qoralama | Черновик |
| sold out | Sold out | Tugagan | Закончилось |
| settings | Settings | Sozlamalar | Настройки |
| Cafe Assistant | Cafe Assistant | Kafe yordamchisi | Ассистент кафе |
| finance | Finance | Moliya | Финансы |
| revenue | Revenue | Tushum | Выручка |
| expense / running cost | Expense | Xarajat | Расход |
| recurring cost | Recurring cost | Doimiy xarajat | Регулярный расход |
| net profit | Net profit | Sof foyda | Чистая прибыль |
| profit & loss | Profit & loss | Foyda va zarar | Прибыли и убытки |
| budget | Budget | Byudjet | Бюджет |
| cash-up (end of day) | Cash-up | Kassa yopish | Закрытие смены |
| till / cash drawer | Till, cash drawer | Kassa | Касса |
| opening float | Opening float | Boshlang'ich naqd | Размен |
| discount | Discount | Chegirma | Скидка |

## Formats
- Money: `48,200 UZS` (en) / `48 200 so'm` (uz) / `48 200 сум` (ru), thousands separated by a no-break space for uz/ru.
- Dates and times use `Intl` with `en-GB`, `uz-UZ`, `ru-RU`; 24-hour clock. Relative times use `Intl.RelativeTimeFormat`
  ("5 daqiqa oldin", "5 минут назад").
- Plurals: i18next suffixes `_one/_other` (en), `_one/_other` (uz, both identical), `_one/_few/_many/_other` (ru).
- Language switcher labels: `O'z`, `Ру`, `En`.
- Server errors carry a stable `code`; the frontend translates `errors:<code>` and falls back to the English `detail`.
- `npm run i18n:check` enforces key parity, placeholders and the absence of hardcoded JSX text.
