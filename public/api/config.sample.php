<?php
// Скопируйте этот файл в config.php (рядом, в папке /api/) и впишите свои значения.
// config.php имеет приоритет над константами в send-lead.php.
return [
    'token' => '123456789:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', // TELEGRAM_BOT_TOKEN от @BotFather
    'chat'  => '123456789',                                     // TELEGRAM_CHAT_ID (у группы — с минусом)
    'email' => '8525151@mail.ru',                               // куда дублировать заявки
];
