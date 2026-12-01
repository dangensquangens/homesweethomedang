"""Convert the released research workbook to the app's public baseline.

Usage: python scripts/import-research.py path/to/budget-moscow-90-days.xlsx
The development-time dependency openpyxl is required. The browser does not use it.
Only the research workbook is accepted. Never run this script on a personal export.
"""

import argparse
from datetime import datetime
from hashlib import blake2s
import json
from pathlib import Path
import unicodedata

from openpyxl import load_workbook


CATEGORIES = {
    'Аренда и ЖКУ': ('rent', 'house', '#a67c7e'),
    'Продукты': ('groceries', 'shopping-basket', '#829679'),
    'Питание вне дома': ('eating', 'coffee', '#c18b66'),
    'Бытовая химия': ('cleaning', 'sparkles', '#7d969c'),
    'Личная гигиена': ('hygiene', 'droplet', '#a8879c'),
    'Косметика и уход': ('beauty', 'heart', '#b9899b'),
    'Мебель и текстиль': ('furniture', 'armchair', '#ae8c76'),
    'Бытовая техника': ('appliances', 'plug', '#8b81a7'),
    'Кухонные принадлежности': ('kitchen', 'utensils', '#c28e72'),
    'Аптечка': ('health', 'cross', '#819b86'),
    'Интернет и связь': ('communications', 'wifi', '#7b8eac'),
    'Транспорт': ('transport', 'train', '#768ea0'),
    'Одежда и домашние принадлежности': ('home', 'shirt', '#a386a9'),
    'Досуг': ('leisure', 'ticket', '#bd8b95'),
    'Доставка и сборка': ('delivery', 'truck', '#bb946f'),
    'Прочие расходы': ('other', 'box', '#979487'),
}
KINDS = {'Постоянные': 'fixed', 'Переменные': 'variable', 'Единовременные': 'oneTime', 'Условные': 'conditional'}
STATUSES = {
    'Обязательная': 'required',
    'Рекомендуемая': 'recommended',
    'Для повышения комфорта': 'comfort',
    'Приобретается только при отсутствии в квартире': 'conditional',
    'Уже имеется, покупка не требуется': 'owned',
}
ROLES = {
    'Аренда и коммунальные платежи': 'rent',
    'Залог за квартиру': 'deposit',
    'Залог за физическую карту Тройка': 'refundable',
    'Комиссия риелтора': 'commission',
    'Единый на 90 дней, центральная зона': 'transit',
}

SUBCATEGORIES = {
    'rent': ('Жильё', ()),
    'groceries': ('Продукты и напитки', (
        ('Мясо, рыба и яйца', ('курин', 'индейк', 'фарш', 'минтай', 'форель', 'кревет', 'яйца')),
        ('Молочные продукты', ('молоко', 'кефир', 'йогурт', 'творог', 'сыр', 'сметана', 'масло сливоч')),
        ('Крупы и выпечка', ('крупа', 'хлопья', 'гречка', 'рис ', 'макарон', 'чечевица', 'нут ', 'хлеб', 'мука', 'тортилья', 'тортильи')),
        ('Овощи и зелень', ('картофель', 'морковь', 'лук ', 'капуста', 'огурцы', 'томаты свеж', 'перец слад', 'зелень', 'овощная', 'шампинь')),
        ('Фрукты, ягоды и орехи', ('яблок', 'бананы', 'мандарин', 'груши', 'ягоды', 'орехи', 'сухофрукты')),
        ('Масло и приправы', ('масло', 'соль', 'паприка', 'сахар', 'соус')),
    )),
    'eating': ('Кафе и готовая еда', (('Доставка', ('доставка',)),)),
    'cleaning': ('Уборка квартиры', (
        ('Стирка', ('стир', 'белья', 'пятновыводитель')),
        ('Мытьё посуды', ('посуд',)),
        ('Уборка санузла', ('унитаз', 'ванной', 'санузла', 'труб')),
    )),
    'hygiene': ('Личная гигиена', (('Уход за зубами', ('зубн',)), ('Душ и волосы', ('шампунь', 'душа', 'для волос')))),
    'beauty': ('Косметика', (('Услуги ухода', ('стрижка', 'педикюр', 'маникюр с', 'процедура')),
                          ('Уход за волосами', ('маска для волос', 'укладки', 'расчёска', 'заколки')))),
    'furniture': ('Мебель', (('Текстиль', ('полотен', 'бельё', 'штора', 'шторы', 'шторка', 'шторки', 'коврик', 'плед', 'одеяло', 'подушка', 'наматрасник')),
                            ('Организация пространства', ('хранен', 'организ', 'кофр', 'корзин', 'стеллаж', 'крючки', 'вакуум', 'коробка')))),
    'appliances': ('Мелкая бытовая техника', (('Электроника', ('батарейк', 'роутер', 'аккумулятор', 'адаптер', 'сетев', 'удлинитель')),
                                             ('Освещение', ('лампа', 'торшер', 'свет')))),
    'kitchen': ('Приготовление пищи', (('Посуда', ('тарелки', 'столовые приборы', 'кружки', 'кастрюля', 'сковорода', 'миска', 'форма для', 'сушилка для посуды')),
                                       ('Хранение продуктов', ('контейнер', 'плёнка', 'пакеты', 'зажимы', 'ланч-бокс', 'фольга', 'пергамент')))),
    'health': ('Аптечка', (('Лекарства', ('безрецептурн',)),)),
    'communications': ('Интернет', (('Подписки', ('музыка', 'кинотеатр', 'приложения', 'облако')),
                                    ('Мобильная связь', ('мобильная связь',)))),
    'transport': ('Городской транспорт', (('Такси', ('такси',)),)),
    'home': ('Домашняя одежда', (('Ванная', ('санузл', 'ванн', 'дозатор', 'мыльница', 'щётки', 'вантуз', 'слив')),
                                  ('Стирка и уход за одеждой', ('стирк', 'белья', 'обув', 'плечик', 'вешалк', 'глаж', 'прищепки', 'швейный', 'катышк', 'сушилка')))),
    'leisure': ('Досуг', (('Спорт', ('спорт', 'фитнес')),)),
    'delivery': ('Доставка', (('Переезд', ('перевозк', 'переезд', 'грузчик', 'входная уборка')),
                             ('Сборка и монтаж', ('сборка', 'монтаж', 'подъём')))),
    'other': ('Прочие расходы', (('Бытовая безопасность', ('ключ', 'пожар', 'огнетуш', 'извещатель', 'фонарик')),
                                  ('Мелкий ремонт', ('нож', 'клей', 'скотч', 'рулетка', 'лампа', 'отвёртка', 'плоскогубцы', 'изолента', 'инструмент')),
                                  ('Жильё', ('залог', 'риелтор')))),
}


def checked(value):
    return value.date().isoformat() if isinstance(value, datetime) else str(value or '')


def ident(category, name):
    normalized = unicodedata.normalize('NFC', name.strip()).casefold()
    digest = blake2s(f'{category}:{normalized}'.encode('utf-8'), digest_size=8).hexdigest()
    return f'research-{digest}'


def subcategory(category, name):
    default, groups = SUBCATEGORIES[category]
    name = name.casefold()
    return next((label for label, fragments in groups if any(fragment in name for fragment in fragments)), default)


def source_url(cell):
    target = cell.hyperlink.target if cell.hyperlink else None
    if target and target.startswith(('https://', 'http://')):
        return target
    return None


def convert(path):
    workbook = load_workbook(path, data_only=True)
    stocks = workbook['Полный чек-лист']
    quote_sources = workbook['Источники цен']
    inputs = workbook['Исходные данные']
    if stocks['A4'].value != '№' or stocks['AD4'].value != 'Коды источников':
        raise ValueError('Ожидается выпущенная книга исследования, а не персональный экспорт.')
    sources = [dict(id=row[0].value, store=row[1].value or '', checkedAt=checked(row[2].value),
                    url=source_url(row[3]), note=row[4].value or '')
               for row in quote_sources.iter_rows(min_row=5) if row[0].value]
    source_ids = {row['id'] for row in sources}
    categories = [dict(id=value[0], name=name, icon=value[1], color=value[2]) for name, value in CATEGORIES.items()]
    items = []
    for row in stocks.iter_rows(min_row=5):
        if not isinstance(row[0].value, int):
            continue
        values = [cell.value for cell in row]
        _, cat, kind, name, status, priority, unit = values[:7]
        category = CATEGORIES[cat][0]
        codes = [x.strip() for x in (values[29] or '').split(',') if x.strip()]
        if set(codes) - source_ids:
            raise ValueError(f'Цена без соответствующей записи источника: {name}')
        item = dict(id=ident(category, name), name=name, categoryId=category, subcategory=subcategory(category, name),
                    type=KINDS[kind], status=STATUSES[status], priority=int(priority[1:]), unit=unit or '',
                    lifetime=values[23] or '', note=values[28] or '', sourceIds=codes, store=values[25] or '',
                    url=source_url(row[26]), checkedAt=checked(values[27]),
                    prices={'a': values[7], 'b': values[15]},
                    quantities={'a': [v or 0 for v in values[8:11]], 'b': [v or 0 for v in values[16:19]]},
                    firstDay={'a': values[30] or 0, 'b': values[32] or 0},
                    firstWeek={'a': values[31] or 0, 'b': values[33] or 0})
        if name in ROLES:
            item['role'] = ROLES[name]
        if any(price is None or (price == 0 and not any(item['quantities'][case]) and status != 'Уже имеется, покупка не требуется')
               for case, price in item['prices'].items()):
            item['priceNeedsClarification'] = [case for case, price in item['prices'].items()
                                               if price is None or (price == 0 and not any(item['quantities'][case]) and item['status'] != 'owned')]
        items.append(item)
    if len({item['id'] for item in items}) != len(items) or not any(item.get('role') == 'rent' for item in items):
        raise ValueError('Исходные позиции должны иметь уникальные ID и строку аренды.')
    return dict(version=1, checkedAt=checked(inputs['B5'].value), categories=categories, sources=sources,
                transportTariff=dict(until=checked(inputs['B15'].value), before=inputs['B13'].value,
                                     after=inputs['B14'].value), items=items)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('research', type=Path)
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] / 'src' / 'data' / 'research.json')
    args = parser.parse_args()
    data = convert(args.research)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(data["items"])} items, {len(data["sources"])} sources.')


if __name__ == '__main__':
    main()
