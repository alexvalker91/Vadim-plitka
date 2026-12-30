#!/usr/bin/env node
/**
 * Выгружает товары из src/data/products.json в таблицу catalog/tovary.xlsx.
 *
 *   npm run export-products
 *
 * Нужна один раз для старта и если товары правили прямо в JSON. Перезаписывает файл!
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { paths, COLUMNS, SHEET, STATUS, GRADE } from './lib/catalog.mjs';

const P = paths();
const data = JSON.parse(await fs.readFile(P.json, 'utf8'));
const catName = Object.fromEntries(data.categories.map((c) => [c.id, c.name]));

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet(SHEET, { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
ws.columns = COLUMNS.map(({ key, title, width }) => ({ key, header: title, width }));
ws.getRow(1).font = { bold: true };
ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECEAE6' } };

for (const p of [...data.products, ...(data.seconds ?? [])]) {
  ws.addRow({
    grade: p.second ? GRADE.second : null,
    status: STATUS.on, slug: p.slug, category: catName[p.category], model: p.model, name: p.name,
    thickness: p.thickness ?? null, color: p.color, colorHex: p.colorHex,
    price: p.price, oldPrice: p.oldPrice,
    sqmPerRow: p.sqmPerRow ?? null, rowsPerPallet: p.rowsPerPallet ?? null, pcsPerPallet: p.pcsPerPallet ?? null,
    weight: p.weightPerSqm ?? p.weightPerM ?? null, note: p.note ?? null, photos: null,
    description: [p.description].flat().filter(Boolean).join('\n'),
    specs: p.specs.map((s) => `${s.label}: ${s.value}`).join('\n'),
  });
}

// Выпадающие списки и перенос строк — с запасом под новые товары
const col = (key) => ws.getColumn(key).letter;
const list = (values) => ({ type: 'list', allowBlank: false, showErrorMessage: true, formulae: [`"${values.join(',')}"`] });
for (let r = 2; r <= 500; r++) {
  ws.getCell(`${col('status')}${r}`).dataValidation = list(Object.values(STATUS));
  ws.getCell(`${col('category')}${r}`).dataValidation = list(data.categories.map((c) => c.name));
  ws.getCell(`${col('grade')}${r}`).dataValidation = { ...list(Object.values(GRADE)), allowBlank: true };
  for (const key of ['description', 'specs']) ws.getCell(`${col(key)}${r}`).alignment = { wrapText: true, vertical: 'top' };
}
for (const key of ['price', 'oldPrice']) ws.getColumn(key).numFmt = '0.00';

const help = wb.addWorksheet('Инструкция');
help.getColumn(1).width = 100;
[
  'Как пользоваться (подробно — docs/katalog-excel.md)',
  '',
  'Изменить цену: поправьте «Цена» и «Старая цена» (пусто — без скидки).',
  'Новый товар: скопируйте похожую строку, очистите «Код», поправьте название, цвет и цену, впишите имена файлов в «Фото».',
  'Убрать товар: поставьте «Статус» = удалить. Просто стирать строку не нужно — загрузка остановится с ошибкой.',
  'Фото: файлы положите в catalog/photos, имена перечислите через запятую. Пустая ячейка — фото не меняются.',
  '«Вес, кг»: для плитки — за 1 м², для борта — за 1 шт.',
  'Плитка: заполните «м² в ряду» и «Рядов на поддоне». Борт: «Штук на поддоне».',
  'Описание: каждый абзац с новой строки. Характеристики: по строке «Название: значение».',
  'Некондиция: в колонке «Сорт» выберите «некондиция». Такие товары видны только на вкладке «Некондиция» в каталоге.',
  'Не переименовывайте лист «Товары» и заголовки колонок.',
].forEach((t, i) => { const row = help.addRow([t]); row.alignment = { wrapText: true }; if (i === 0) row.font = { bold: true }; });

await fs.mkdir(path.dirname(P.xlsx), { recursive: true });
await wb.xlsx.writeFile(P.xlsx);
console.log(`Готово: catalog/tovary.xlsx, товаров: ${data.products.length}, некондиция: ${data.seconds?.length ?? 0}`);
