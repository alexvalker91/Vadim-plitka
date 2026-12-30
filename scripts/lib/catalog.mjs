// Общее для export-products / import-products: колонки таблицы catalog/tovary.xlsx.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const paths = (root = ROOT) => ({
  xlsx: path.join(root, 'catalog/tovary.xlsx'),
  photos: path.join(root, 'catalog/photos'),
  json: path.join(root, 'src/data/products.json'),
  images: path.join(root, 'public/images/products'),
});

export const SHEET = 'Товары';
export const STATUS = { on: 'в продаже', off: 'удалить' };
/** Некондиция хранится отдельно от обычных товаров (products.json → seconds) и видна только на своей вкладке каталога */
export const GRADE = { regular: 'обычный', second: 'некондиция' };

/** key — внутреннее имя, title — заголовок в Excel (по нему ищется колонка). */
export const COLUMNS = [
  { key: 'status', title: 'Статус', width: 12 },
  { key: 'slug', title: 'Код (не менять)', width: 30 },
  { key: 'category', title: 'Категория', width: 34 },
  { key: 'model', title: 'Модель', width: 20 },
  { key: 'name', title: 'Название', width: 52 },
  { key: 'thickness', title: 'Толщина, мм', width: 13 },
  { key: 'color', title: 'Цвет', width: 16 },
  { key: 'colorHex', title: 'Цвет #RRGGBB', width: 14 },
  { key: 'price', title: 'Цена', width: 10 },
  { key: 'oldPrice', title: 'Старая цена', width: 13 },
  { key: 'sqmPerRow', title: 'м² в ряду', width: 11 },
  { key: 'rowsPerPallet', title: 'Рядов на поддоне', width: 17 },
  { key: 'pcsPerPallet', title: 'Штук на поддоне', width: 16 },
  { key: 'weight', title: 'Вес, кг', width: 10 },
  { key: 'note', title: 'Пометка', width: 24 },
  { key: 'photos', title: 'Фото (имена файлов)', width: 34 },
  { key: 'description', title: 'Описание', width: 70 },
  { key: 'specs', title: 'Характеристики', width: 50 },
  { key: 'grade', title: 'Сорт', width: 14, optional: true },
];

const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'j', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export const translit = (s) => String(s).toLowerCase().replace(/[а-яё]/g, (c) => TR[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
