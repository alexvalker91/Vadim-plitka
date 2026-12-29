# Grait-Bet — сайт завода тротуарной плитки (grait-bet.by)

Статический сайт ООО «Грайт-Бет» на **Astro 5 + Tailwind CSS 4 + Alpine.js**.

## Быстрый старт
```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # сборка в dist/ для хостинга
```

## Где что менять
| Что | Файл |
|---|---|
| Цены, товары, характеристики | `catalog/tovary.xlsx` — [инструкция](docs/katalog-excel.md) |
| Телефон, адрес, реквизиты, режим работы | `src/data/company.json` |
| Отзывы | `src/data/reviews.json` |
| Направления доставки | `src/data/delivery-areas.json` |
| Токен Telegram-бота для заявок | `public/api/send-lead.php` или `api/config.php` на хостинге |

## Публикация
- **Боевой сайт** — белорусский хостинг с PHP: загрузить содержимое `dist/` (включая `.htaccess`) в корень сайта.
- **Тестовая витрина** — Netlify / Cloudflare Pages: подключить этот репозиторий,
  команда сборки `npm run build`, папка публикации `dist`. Каждый `git push` обновляет сайт автоматически.

## Служебные команды
- `npm run fetch-assets` — заново скачать фото и описания со старого сайта на Deal.by.
- `npm run check-links` — проверить `dist/` на битые ссылки и картинки.

Правила разработки — в [CLAUDE.md](CLAUDE.md).
