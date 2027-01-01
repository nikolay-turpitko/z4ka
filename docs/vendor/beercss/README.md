# Beer CSS 5.0.3 — откуда и что поменяно

Material 3 на CSS; используется только CSS, без JS Beer. `index.html` подключает `beer.min.css`, затем `../../palette.css` (цвета) и `../../app.css` (свои правила) — порядок важен.

## Источник

Пакет npm `beercss@5.0.3` (лицензия MIT), файлы из `dist/cdn/`:

- `https://cdn.jsdelivr.net/npm/beercss@5.0.3/dist/cdn/beer.min.css` — 87 944 байт, SHA-256 `9415a6ee147efc95a8713e2c1a3c8c387c7f78c6b34ada6dc309ef0d18f34de7`;
- `https://cdn.jsdelivr.net/npm/beercss@5.0.3/dist/cdn/material-symbols-subset.woff2` — 1 908 байт, SHA-256 `0946c928c4c95065ab04b8de7907829784d60b5025baee81348cf10f45c78be3`, лежит здесь без изменений.

Суммы оригинала сверены 2026-12-11 с хешами файлов пакета в API jsDelivr (`https://data.jsdelivr.com/v1/package/npm/beercss@5.0.3/flat`); тарбол пакета — `https://registry.npmjs.org/beercss/-/beercss-5.0.3.tgz`.

## Правка

Правка `beer.min.css` одна — из `@font-face` убраны запасные адреса шрифтов на `cdn.jsdelivr.net`:

```
sed -E 's#,url\(https://cdn\.jsdelivr\.net/[^)]*\) format\("woff2"\)##g' beer.min.css
```

Почему: CSP релиза разрешает только свой источник (`font-src` не задан, действует `default-src 'self'`). Chrome сверяет с CSP каждый адрес из `src` в `@font-face` и на каждой загрузке страницы пишет ошибку о нарушении, даже если шрифт берётся по первому, своему адресу. Ошибка браузера валит проверку страницы. Теперь в `src` остаются только свои относительные адреса.

Результат — 87 530 байт, SHA-256 `4a4b6e4883562436091f2c243f996843092d48c5329f020734cecb5ddf9a672f`. Проверить: скачать оригинал, применить команду выше, сравнить сумму.

Из шрифтов здесь только подмножество Material Symbols (`material-symbols-subset.woff2`) — глифы флажков и переключателей; `app.css` направляет на него `--font-icon`. Остальные шрифты Beer (`material-symbols-outlined`, `-rounded`, `-sharp`) не копируются: их адреса в `beer.min.css` остались, но не используются.

## Лицензии

- `LICENSE` — MIT, Beer CSS.
- `LICENSE-material-symbols` — Apache License 2.0, шрифт Material Symbols (Google).
